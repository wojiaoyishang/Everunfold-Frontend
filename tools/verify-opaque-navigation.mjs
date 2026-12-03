/** Run after a production build. Both browser hosts and the replica are local fixtures. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as reservePort } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { FileContentStore } from "../src/server/content/store.ts";
import { snapshot } from "../tests/fixtures.ts";
import { launchChromium } from "./fixtures/chromium.mjs";

const temporary = await mkdtemp(
  join(tmpdir(), "everunfold-opaque-navigation-"),
);
const portProbe = reservePort().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const { port } = portProbe.address();
await new Promise((resolve) => portProbe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const parent = createServer((_request, response) => {
  response
    .setHeader("Content-Type", "text/html; charset=utf-8")
    .end(
      `<!doctype html><iframe title="blog" sandbox="allow-scripts allow-forms" src="${origin}/" style="width:100%;height:850px"></iframe>`,
    );
}).listen(0, "127.0.0.1");
await once(parent, "listening");

let service;
let browser;
let serviceLog = "";
const isFlight = (request) =>
  request.url().startsWith(origin + "/") &&
  new URL(request.url()).searchParams.has("_rsc");

try {
  const epoch = randomUUID();
  const node = "browser-fixture";
  const cache = join(temporary, "snapshots");
  const config = join(temporary, "config.toml");
  const data = snapshot();
  data.source_epoch = epoch;
  await new FileContentStore(cache, node, epoch).apply({
    protocol: "content-1",
    resource: "public-content",
    node_id: node,
    source_epoch: epoch,
    revision: data.generation,
    value: data,
  });
  await writeFile(
    config,
    `
BACKEND_BASE_URL = "http://127.0.0.1:1"
FRONTEND_NODE_ID = "${node}"
PUBLIC_SITE_URL = "${origin}"
[cache]
directory = "${cache.replaceAll("\\", "/")}"
[settings]
directory = "${join(temporary, "settings").replaceAll("\\", "/")}"
source_epoch = "${epoch}"
`,
  );
  service = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      env: { ...process.env, CONFIG_FILE: config },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  service.stdout.on("data", (chunk) => (serviceLog += chunk));
  service.stderr.on("data", (chunk) => (serviceLog += chunk));
  let status;
  for (let attempts = 0; attempts < 100 && !status; attempts++) {
    status = await fetch(origin)
      .then((response) => response.status)
      .catch(() => null);
    if (!status) await wait(100);
  }
  assert.equal(status, 200, serviceLog);

  browser = await launchChromium();
  const openArticle = 'a[href="/hello.html"]:visible';
  const regular = await browser.newPage();
  const prefetch = regular.waitForRequest(isFlight);
  await regular.goto(origin);
  await regular.locator(openArticle).first().hover();
  await prefetch;
  await regular.close();

  const sandboxed = await browser.newPage();
  const inFrame = sandboxed.frameLocator('iframe[title="blog"]');
  const sandboxRequests = [];
  sandboxed.on("request", (request) => {
    if (isFlight(request))
      sandboxRequests.push(new URL(request.url()).pathname);
  });
  await sandboxed.goto(`http://127.0.0.1:${parent.address().port}/`);
  const article = inFrame.locator(openArticle).first();
  await article.hover();
  assert.equal(await article.evaluate(() => window.origin), "null");
  // Prefetch is asynchronous, including hover and route observation.
  await wait(600);
  assert.deepEqual(sandboxRequests, []);
  await article.focus();
  const navigation = sandboxed.waitForRequest(
    (request) =>
      request.isNavigationRequest() && request.url() === origin + "/hello.html",
  );
  await sandboxed.keyboard.press("Enter");
  await navigation;
  await inFrame
    .getByRole("heading", { name: "一篇文章", exact: true })
    .waitFor();
  assert.deepEqual(sandboxRequests, []);
  await sandboxed.close();
  console.log(
    "Passed production prefetch at the site origin and document navigation from an opaque iframe.",
  );
} catch (error) {
  console.error(serviceLog);
  throw error;
} finally {
  await browser?.close();
  if (service && service.exitCode === null && service.signalCode === null) {
    service.kill();
    await once(service, "exit");
  }
  parent.closeAllConnections();
  await new Promise((resolve) => parent.close(resolve));
  await rm(temporary, { recursive: true, force: true });
}

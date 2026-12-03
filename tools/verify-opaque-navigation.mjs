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
import { FileSettingsStore } from "../src/server/settings/store.ts";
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
const parent = createServer((request, response) => {
  if (!["/", "/account", "/admin"].includes(request.url))
    return response.writeHead(404).end();
  response
    .setHeader("Content-Type", "text/html; charset=utf-8")
    .end(
      `<!doctype html><iframe title="blog" sandbox="allow-scripts allow-forms" src="${origin}${request.url}" style="width:100%;height:850px"></iframe>`,
    );
}).listen(0, "127.0.0.1");
await once(parent, "listening");
const fixtureOrigin = `http://127.0.0.1:${parent.address().port}`;

let service;
let browser;
let serviceLog = "";
const isFlight = (request) =>
  request.url().startsWith(origin + "/") &&
  (new URL(request.url()).searchParams.has("_rsc") ||
    request.headers().rsc === "1");

async function checkLoginRedirect(browser, path, signOut = false) {
  const page = await browser.newPage();
  const requests = [];
  const loginDocuments = [];
  page.on("request", (request) => {
    if (isFlight(request)) requests.push(new URL(request.url()).pathname);
  });
  page.on("response", (response) => {
    if (!response.request().isNavigationRequest()) return;
    const url = new URL(response.url());
    if (url.origin === origin && url.pathname === "/login")
      loginDocuments.push(response.status());
  });
  // Only the session API is simulated. Navigation, CORS and Next's fallback
  // requests to the production frontend stay under the browser's control.
  let authenticated = signOut;
  await page.route(fixtureOrigin + "/v1/**", async (route) => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname;
    const headers = {
      "access-control-allow-origin": "null",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers":
        "content-type, x-csrf-token, x-site-ui-locale, x-site-locale",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (endpoint === "/v1/auth/logout" && request.method() === "POST")
      authenticated = false;
    else if (endpoint === "/v1/admin/session" && !authenticated)
      return route.fulfill({
        status: 401,
        headers,
        json: { success: false, code: 401, msg: "Unauthorized", data: null },
      });
    else if (
      endpoint !== "/v1/auth/session" &&
      endpoint !== "/v1/admin/session"
    )
      return route.fulfill({ status: 404, headers });
    const user = authenticated
      ? {
          id: "00000000-0000-0000-0000-000000000001",
          username: "tester",
          display_name: "测试管理员",
          role: "admin",
        }
      : null;
    return route.fulfill({
      headers,
      json: {
        success: true,
        code: 200,
        msg: "ok",
        data: {
          authenticated,
          user,
          csrf_token: "fixture",
          expires_at: "2032-01-01T00:00:00Z",
        },
      },
    });
  });
  try {
    const frame = page.frameLocator("iframe");
    await page.goto(fixtureOrigin + path);
    if (signOut) await frame.getByRole("button", { name: "退出登录" }).click();
    const login = frame.getByRole("heading", { name: "登录你的账号" });
    await login.waitFor();
    assert.equal(authenticated, false, "the API must confirm sign-out");
    assert.deepEqual(loginDocuments, [200], "expected one login document");
    assert.equal(
      await login.evaluate(() =>
        new URL(location.href).searchParams.get("next"),
      ),
      signOut ? null : path,
    );
    assert.equal(await login.evaluate(() => window.origin), "null");
    return requests;
  } finally {
    await page.close();
  }
}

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
BACKEND_BASE_URL = "${fixtureOrigin}"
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

  const adminTitle = async (path) => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return (await response.text()).match(/<title>([^<]*)<\/title>/)?.[1];
  };
  assert.equal(await adminTitle("/admin"), "工作台 · Everunfold");
  const settings = new FileSettingsStore(
    join(temporary, "settings"),
    node,
    epoch,
  );
  for (const [index, name] of ["山间来信", "雨后书房"].entries()) {
    await settings.apply({
      protocol: "settings-1",
      node_id: node,
      source_epoch: epoch,
      resource: "public-settings",
      revision: index + 1,
      value: { site: { name, description: "", author: "Editor" }, theme: {} },
    });
    assert.equal(await adminTitle("/admin"), "工作台 · " + name);
    assert.equal(await adminTitle("/admin/media"), "媒体库 · " + name);
  }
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
  await sandboxed.goto(fixtureOrigin);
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
  const redirects = {
    account: await checkLoginRedirect(browser, "/account"),
    admin: await checkLoginRedirect(browser, "/admin"),
    signOut: await checkLoginRedirect(browser, "/admin", true),
  };
  assert.deepEqual(redirects, { account: [], admin: [], signOut: [] });
  console.log(
    "Passed site-origin prefetch and sandboxed article navigation, guest login redirects and admin sign-out.",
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

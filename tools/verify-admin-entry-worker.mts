import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { launchChromium } from "./fixtures/chromium.mjs";
import {
  adminEntryBootstrap,
  retiredAdminEntryBootstrap,
  retiredAdminEntryWorker,
} from "../src/server/admin-entry-bootstrap";

const worker = await readFile(
  new URL("../public/admin-entry-worker.js", import.meta.url),
);
const observed: Array<{ path: string; node: string | null; cookie?: string }> =
  [];
const brand = { name: "树下 & Café", icon_url: "/uploads/brand-icon.svg" };
let workerResponse: Promise<number> | undefined;
let enabled = true;
let next = 0;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url!, "http://fixture.invalid");
  const node = url.searchParams.get("__ew_node");
  observed.push({ path: url.pathname, node, cookie: req.headers.cookie });
  res.setHeader("cache-control", "private, no-store");
  if (url.pathname === "/admin-entry-worker.js") {
    res
      .writeHead((await workerResponse) ?? 200, {
        "Content-Type": "text/javascript",
      })
      .end(enabled ? worker : retiredAdminEntryWorker);
  } else if (
    url.pathname.startsWith("/admin/") &&
    req.headers.accept?.includes("text/html")
  ) {
    const ingress = ["main", "remote"][next++ % 2];
    if (!enabled) {
      res
        .writeHead(200, { "Content-Type": "text/html" })
        .end(
          node
            ? retiredAdminEntryBootstrap()
            : "<html><p>single-node</p></html>",
        );
      return;
    }
    if (!node || url.searchParams.get("__ew_bound") !== "1") {
      res
        .writeHead(200, { "Content-Type": "text/html" })
        .end(
          adminEntryBootstrap(
            ingress,
            ["main", "remote"],
            url.pathname === "/admin/branded" ? brand : undefined,
          ),
        );
      return;
    }
    res
      .writeHead(200, { "Content-Type": "text/html" })
      .end(
        `<!doctype html><html data-node="${node}"><link rel="stylesheet" href="/__plugins/admin/assets/fixture/style.css"><script type="module" src="/_next/static/chunks/app.js"></script><p id="result"></p></html>`,
      );
  } else if (url.pathname.endsWith("/app.js")) {
    res
      .writeHead(200, { "content-type": "text/javascript" })
      .end(
        `const plugin=await import("/__plugins/admin/assets/fixture/code.mjs");const result=await fetch("/__plugins/admin/catalog").then(r=>r.text());document.querySelector("#result").textContent=[${JSON.stringify(node)},plugin.node,result].join(" ");`,
      );
  } else if (url.pathname.endsWith("/code.mjs")) {
    res
      .writeHead(200, { "content-type": "text/javascript" })
      .end("export const node=" + JSON.stringify(node));
  } else if (url.pathname.endsWith("/style.css")) {
    res
      .writeHead(200, { "content-type": "text/css" })
      .end(
        "body {background-image: url('/plugin-assets/feature.sample/icon.svg')}",
      );
  } else if (url.pathname.endsWith("icon.svg")) {
    res
      .writeHead(200, { "content-type": "image/svg+xml" })
      .end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg>',
      );
  } else if (url.pathname === "/__plugins/node-catalog" && node) {
    res.setHeader("x-everunfold-admin-node", node);
    res.end(node);
  } else {
    if (req.method === "POST") {
      const bytes = [];
      for await (const chunk of req) bytes.push(chunk);
      res.end(node + ":" + Buffer.concat(bytes).toString());
    } else res.end(node ?? "unmarked");
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
const browser = await launchChromium({ headless: true });
try {
  // Hold the real worker download so that the loading card remains observable;
  // an HTTP failure then exercises the browser's registration error path.
  for (const width of [1200, 320]) {
    const small = width === 320;
    const display = await browser.newContext({
      viewport: { width, height: small ? 640 : 800 },
      reducedMotion: small ? "reduce" : "no-preference",
    });
    const page = await display.newPage();
    const response = Promise.withResolvers<number>();
    workerResponse = response.promise;
    try {
      await page.goto(
        origin +
          (small ? "/admin/unbranded" : "/admin/branded") +
          "?__ew_node=remote&draft=1#title",
        { waitUntil: "domcontentloaded" },
      );
      const card = page.locator(".admin-access-card");
      await card.getByRole("heading", { name: "工作空间" }).waitFor();
      await card
        .getByText(small ? "Everunfold" : brand.name, { exact: true })
        .waitFor();
      await card.locator("#message").filter({ hasText: "remote" }).waitFor();
      assert.ok((await card.locator(".admin-access-hint").innerText()).trim());
      const mark = card.locator(".admin-brand-mark");
      if (small) assert.ok(await mark.locator("svg").isVisible());
      else
        assert.equal(
          await mark.locator("img").getAttribute("src"),
          brand.icon_url,
        );
      const bounds = (await card.boundingBox())!;
      assert.ok(
        bounds.x > 0 && bounds.width <= 420 && bounds.x + bounds.width < width,
      );
      assert.ok(Math.abs(bounds.x * 2 + bounds.width - width) < 2);
      const indicator = card.locator(".admin-status-indicator");
      await indicator.waitFor();
      const markBounds = (await indicator.boundingBox())!;
      const statusBounds = (await card.locator("#message").boundingBox())!;
      assert.ok(
        Math.abs(
          markBounds.x + markBounds.width / 2 - bounds.x - bounds.width / 2,
        ) < 1 && markBounds.y + markBounds.height < statusBounds.y,
        "the spinner is centered above the connection status",
      );
      if (small) {
        assert.equal(
          await card
            .locator(".admin-access-spinner")
            .evaluate(
              (element) => element.getAnimations({ subtree: true }).length,
            ),
          0,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
      }
      const leave = card.getByRole("link", { name: "返回站点" });
      await page.keyboard.press("Tab");
      assert.ok(
        await leave.evaluate((element) => element.matches(":focus-visible")),
      );
      response.resolve(503);
      await card.locator("#retry").waitFor();
      assert.ok(!(await indicator.isVisible()));
      await card.getByRole("alert").filter({ hasText: "remote" }).waitFor();
      const recovery = new URL(
        (await card.locator("#reset").getAttribute("href"))!,
        origin,
      );
      assert.equal(recovery.searchParams.get("__ew_node"), null);
      assert.equal(recovery.searchParams.get("draft"), "1");
      assert.equal(recovery.hash, "#title");
      await card.locator("#retry").focus();
      await page.keyboard.press("Tab");
      assert.ok(
        await card
          .locator("#reset")
          .evaluate((element) => element.matches(":focus-visible")),
      );
    } finally {
      response.resolve(503);
      workerResponse = undefined;
      await display.close();
    }
  }
  console.log(
    "PASS: branded and default workspace connection cards show the chosen node and centered spinner, with failure actions, keyboard focus and reduced motion at desktop and mobile widths.",
  );
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  const instructions = await noScript.newPage();
  await instructions.goto(origin + "/admin/branded");
  await instructions.getByText(/请启用 JavaScript/).waitFor();
  assert.ok(
    !(await instructions.locator(".admin-status-indicator").isVisible()),
  );
  assert.equal(
    await instructions
      .getByRole("link", { name: "返回站点" })
      .getAttribute("href"),
    "/",
  );
  await noScript.close();
  // A cold marked deep link with a fragment must fetch a real document even
  // when no URL component changes as a result of bootstrap selection.
  const cold = await browser.newContext();
  const marked = await cold.newPage();
  await marked.goto(origin + "/admin/posts?keep=one&__ew_node=remote#editor");
  await marked.waitForFunction(
    () =>
      document.querySelector("#result")?.textContent === "remote remote remote",
  );
  assert.equal(new URL(marked.url()).hash, "#editor");
  await cold.close();
  next = 0;
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const main = await context.newPage();
  await main.goto(origin + "/admin/posts?draft=1&term=two%20words#title");
  await main.waitForFunction(
    () => document.querySelector("#result")?.textContent === "main main main",
  );
  assert.equal(new URL(main.url()).searchParams.get("draft"), "1");
  assert.equal(new URL(main.url()).hash, "#title");
  assert.ok(main.url().includes("&term=two%20words"));
  assert.equal(new URL(main.url()).searchParams.get("__ew_node"), "main");
  assert.equal(new URL(main.url()).searchParams.get("__ew_bound"), null);
  assert.ok(
    observed.some((i) => i.path.endsWith("icon.svg") && i.node === "main"),
  );
  const remote = await context.newPage();
  await remote.goto(origin + "/admin/posts?__ew_node=remote");
  await remote.waitForFunction(
    () =>
      document.querySelector("#result")?.textContent === "remote remote remote",
  );
  // Model the user's explicit switch: last browser preference changes, existing tab doesn't.
  await remote.evaluate(() => {
    sessionStorage.setItem("everunfold.admin-entry-node", "remote");
    document.cookie =
      "everunfold_admin_entry_node=remote; Path=/admin; SameSite=Lax";
  });
  const other = await context.newPage();
  await other.goto(origin + "/admin/posts");
  await other.waitForFunction(
    () =>
      document.querySelector("#result")?.textContent === "remote remote remote",
  );
  assert.ok(
    observed.some(
      (i) =>
        i.path === "/admin/posts" &&
        i.node === null &&
        i.cookie?.includes("everunfold_admin_entry_node=remote"),
    ),
  );
  await main.goto(origin + "/admin/posts?draft=1");
  await main.waitForFunction(
    () => document.querySelector("#result")?.textContent === "main main main",
  );
  assert.ok(
    (await context.cookies(origin + "/admin")).some(
      (c) => c.name === "everunfold_admin_entry_node" && c.value === "remote",
    ),
  );
  const cdp = await context.newCDPSession(main);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  assert.equal(
    await main.evaluate(() =>
      fetch("/__plugins/node-identity").then((r) => r.text()),
    ),
    "main",
  );
  assert.equal(
    await remote.evaluate(() =>
      fetch("/__plugins/node-identity").then((r) => r.text()),
    ),
    "remote",
  );
  for (const [tab, local, peer] of [
    [main, "main", "remote"],
    [remote, "remote", "main"],
  ] as const) {
    assert.deepEqual(
      await tab.evaluate(async (target) => {
        const query = "?__ew_node=" + target;
        const probe = await fetch("/__plugins/node-catalog" + query);
        const catalog = await fetch("/__plugins/catalog" + query);
        return [
          await probe.text(),
          probe.headers.get("x-everunfold-admin-node"),
          await catalog.text(),
        ];
      }, peer),
      [peer, peer, local],
      "a cross-node probe must keep its explicit target while runtime catalog stays on this tab's node",
    );
  }
  assert.equal(
    await main.evaluate(() =>
      fetch("/admin/posts?_rsc=1", { headers: { RSC: "1" } }).then((r) =>
        r.text(),
      ),
    ),
    "main",
  );
  assert.equal(
    await main.evaluate(() =>
      fetch("/admin/posts", {
        method: "POST",
        headers: { "next-action": "fixture" },
        body: "keep this body",
      }).then((r) => r.text()),
    ),
    "main:keep this body",
  );
  for (const path of [
    "/v1/admin/media/upload",
    "/__workspace/request/v1/auth/session",
    "/internal/fixture",
    "/admin/settings/real-ip/diagnostics",
    "/health/live",
    "/public-file",
    "/admin/_nodes/local",
  ]) {
    assert.equal(
      await main.evaluate((url) => fetch(url).then((r) => r.text()), path),
      "unmarked",
      path,
    );
  }
  enabled = false;
  await main.reload();
  await main.getByText("single-node").waitFor();
  assert.equal(new URL(main.url()).searchParams.has("__ew_node"), false);
  assert.equal(
    await main.evaluate(() =>
      navigator.serviceWorker.getRegistration(location.href).then((r) => !!r),
    ),
    false,
  );
  console.log(
    "PASS: independent tab targets survive worker restart, parser loads, imports, RSC/POST and cookie fallback at the bare entry.",
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

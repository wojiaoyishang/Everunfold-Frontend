/** Browser fixture: A and B have different scripts. Only the entry can reach the relay. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { json } from "node:stream/consumers";
import { randomBytes } from "node:crypto";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { launchChromium } from "./fixtures/chromium.mjs";
import type { AddressInfo } from "node:net";
import type {
  DraftCreate,
  DraftDetail,
} from "../src/core/contracts/content-admin.ts";
import { workspaceRelay } from "../src/server/workspace-relay.ts";
import { renderWorkspace } from "../src/server/settings/workspace-render.ts";

const require = createRequire(import.meta.url);
const session = "s".repeat(43),
  assets = "a".repeat(43);
const bootstrap = await readFile(
  new URL("../public/workspace-frame.js", import.meta.url),
);
const paths: string[] = [];
const menuPath = "/admin/plugins/fixture.remote/remote-panel";
let pluginEnabled = true;
let fixtureReadOnly = false;
let directoryFails = false;
let releaseDirectory!: () => void;
const directoryGate = new Promise<void>((resolve) => {
  releaseDirectory = resolve;
});
const menuPlugin = {
  id: "fixture.remote",
  version: "1.0.0",
  protocol: "plugin-package-3",
  sdk: 2,
  directory: "diag",
  surface: "admin",
  title: "Remote menu fixture",
  entries: { shared: "shared.mjs", browser: "browser.mjs" },
  components: ["fixture.remote.panel"],
  build: "fixture-build",
};
const draftId = "00000000-0000-4000-8000-000000000002";
let createdDraft: DraftDetail | null = null;
const production = process.argv.includes("--production");
const secret = randomBytes(32).toString("hex");
let nextApp;
const temp = await mkdtemp(join(tmpdir(), "ew-relay-test-"));
if (production) {
  process.env.CONFIG_FILE = join(temp, "config.toml");
  const config = await readFile(
    new URL("../config.example.toml", import.meta.url),
    "utf8",
  );
  await writeFile(
    process.env.CONFIG_FILE,
    config.replaceAll('"./var/', '"' + temp.replaceAll("\\", "/") + "/var/"),
  );
  process.env.FASTAPI_TO_NEXTJS_WEB_MAIN_TOKEN = secret;
  nextApp = require("next")({ dev: false, dir: process.cwd() });
  await nextApp.prepare();
}
const nextRender = nextApp?.getRequestHandler();
const brokerScript = (
  await require("esbuild").build({
    stdin: {
      contents: `
        export { workspaceDraftBroker } from "./src/core/admin/workspace-drafts";
        export { readFrontendIdentity } from "./src/core/admin/frontend-identity";
        export { frontendAssetForDisplay } from "./src/core/plugins/asset-urls";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "WorkspaceFixtures",
    logLevel: "silent",
  })
).outputFiles[0].contents;
function ok(res: http.ServerResponse, data: unknown) {
  return res
    .setHeader("content-type", "application/json")
    .end(JSON.stringify({ success: true, code: 200, msg: "ok", data }));
}
const backend = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/private-backend/"))
    return res.writeHead(404).end();
  req.url = req.url.slice("/private-backend".length);
  paths.push(req.url!);
  const assetPrefix = `/__workspace/assets/${assets}`;
  const renderPrefix = "/__workspace/request";
  if (
    production &&
    (req.url!.startsWith(assetPrefix + "/") ||
      req.url!.startsWith(renderPrefix + "/"))
  ) {
    const path = req.url!.slice(
      req.url!.startsWith(assetPrefix)
        ? assetPrefix.length
        : renderPrefix.length,
    );
    if (
      req.url!.startsWith(renderPrefix + "/") &&
      req.headers["x-workspace-session"] !== session
    )
      return res.writeHead(401).end();
    if (path === "/__plugins/admin/catalog") {
      return res.setHeader("content-type", "application/json").end(
        JSON.stringify({
          protocol: "plugin-catalog-2",
          revision: pluginEnabled ? "enabled" : "disabled",
          development: false,
          plugins: [menuPlugin],
          disabled: pluginEnabled ? [] : [menuPlugin.id],
          errors: [],
        }),
      );
    }
    if (path === "/__plugins/admin/assets/diag/shared.mjs")
      return res.setHeader("content-type", "text/javascript").end(`
        export default {id:"fixture.remote", version:"1.0.0",surface:"admin",
          setup({components, adminPages}) {
            components.register("fixture.remote.panel");
            adminPages.register({id:"remote-panel",label:"远端专属菜单",component:"fixture.remote.panel",permission:"settings:read"});
          }
        };`);
    if (path === "/__plugins/admin/assets/diag/browser.mjs")
      return res
        .setHeader("content-type", "text/javascript")
        .end(
          'export default {"fixture.remote.panel": () => "远端专属页面内容"};',
        );
    if (path === "/v1/admin/frontend-nodes/web-main/general-settings") {
      await directoryGate;
      if (directoryFails) return res.writeHead(503).end();
      return ok(res, {
        node_id: "web-main",
        source_epoch: draftId,
        pages: [],
        sources: {},
      });
    }
    if (path === "/v1/admin/session")
      return ok(res, {
        authenticated: true,
        mfa_required: false,
        user: {
          id: "00000000-0000-0000-0000-000000000001",
          username: "tester",
          display_name: "Relay Fixture",
          role: fixtureReadOnly ? "user" : "admin",
          permissions: fixtureReadOnly ? { "content:read": "all" } : {},
          must_change_password: false,
          preferred_locale: "zh-CN",
          avatar_url: "",
        },
        csrf_token: "fixture",
        expires_at: "2032-01-01T00:00:00Z",
      });
    if (
      path === "/v1/admin/content/components/create" &&
      req.method === "POST"
    ) {
      if (req.headers["x-csrf-token"] !== "fixture")
        return res.writeHead(403).end();
      const { fields, type_id, language } = (await json(req)) as DraftCreate;
      createdDraft = {
        id: draftId,
        type_id,
        language,
        title: fields.title ?? "",
        excerpt: "",
        preview: "",
        author: "tester",
        revision: 1,
        status: "draft",
        is_demo: false,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        edit_mode: "components",
        component_document: fields.component_document,
        body: fields.body,
      };
      return ok(res, createdDraft);
    }
    if (path === "/v1/admin/content/detail" && createdDraft)
      return ok(res, createdDraft);
    if (path.startsWith("/v1/")) return res.writeHead(503).end();
    const identity = { node_id: "web-main", source_epoch: "fixture" };
    Object.assign(req.headers, {
      "x-everunfold-workspace-path": path,
      "x-everunfold-node-id": identity.node_id,
      "x-everunfold-source-epoch": identity.source_epoch,
      "x-everunfold-workspace-origin": base,
      "x-everunfold-workspace-parent": base,
    });
    void renderWorkspace(req, res, identity, secret, nextRender).catch(() =>
      res.writeHead(502).end(),
    );
    return;
  }
  if (req.url === "/__workspace/renew") return res.writeHead(204).end();
  if (
    req.url === "/__workspace/open" &&
    req.headers["x-workspace-ticket"] === "test"
  )
    res
      .setHeader("content-type", "application/json")
      .end(JSON.stringify({ session, assets }));
  else if (req.url === `/__workspace/assets/${assets}/_next/static/b.js`)
    res
      .setHeader("content-type", "text/javascript")
      .end(
        `(async()=>{const r=await fetch('/v1/admin/current',{headers:{'x-site-ui-locale':'zh-CN','x-csrf-token':'fixture'}});const data=await r.json();let isolated=false;try{window.parent.document.title}catch{isolated=true}document.body.dataset.result=data.node+":"+isolated;})()`,
      );
  else if (req.url === `/__workspace/assets/${assets}/_next/static/sdk.js`)
    res.setHeader("content-type", "text/javascript").end(brokerScript);
  else if (
    req.url ===
    `/__workspace/assets/${assets}/plugin-assets/fixture.remote/cover.svg`
  )
    res
      .setHeader("content-type", "image/svg+xml")
      .end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>');
  else if (req.headers["x-workspace-session"] !== session)
    res.writeHead(401).end();
  else if (
    req.url === "/__workspace/request/admin" ||
    req.url === "/__workspace/request/admin/editor"
  )
    res
      .setHeader("content-type", "text/html; charset=utf-8")
      .end(
        '<!doctype html><html data-frontend-node="b" data-node-workspace="b"><head></head><body><a href="/admin/editor">Edit</a><img id="plugin-preview" src="/plugin-assets/fixture.remote/cover.svg"><script src="/_next/static/sdk.js"></script><script src="/_next/static/b.js"></script></body></html>',
      );
  else if (req.url === "/__workspace/request/preview")
    res
      .setHeader("content-type", "text/html")
      .end(
        '<!doctype html><body><script>addEventListener("message", e=>{if(e.data?.example)document.body.dataset.draft=e.data.example});window.__ewPreview(parent,{previewReady:true});</script></body>',
      );
  else if (
    req.url === "/__workspace/request/v1/admin/current" &&
    req.headers["x-site-ui-locale"] &&
    req.headers["x-csrf-token"]
  )
    res.setHeader("content-type", "application/json").end('{"node":"b"}');
  else res.writeHead(404).end();
});
const listen = async (s: http.Server) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + (s.address() as AddressInfo).port;
};
const upstream = await listen(backend);
const wsServer = new (require("next/dist/compiled/ws").WebSocketServer)({
  noServer: true,
});
backend.on("upgrade", (req, socket, head) => {
  if (
    !req.url?.startsWith("/private-backend/__workspace/request/ws/") ||
    req.headers["x-workspace-session"] !== session ||
    req.headers.origin !== base ||
    req.headers["sec-websocket-protocol"] ||
    req.headers.cookie
  )
    return socket.destroy();
  wsServer.handleUpgrade(
    req,
    socket,
    head,
    (ws: {
      on(name: string, cb: (data: Buffer) => void): void;
      send(data: string): void;
    }) => ws.on("message", (data) => ws.send(data.toString())),
  );
});
const relay = workspaceRelay(upstream + "/private-backend", bootstrap);
const site = http.createServer((req, res) => {
  if (relay.handle(req, res)) return;
  if (req.url === "/test-broker.js")
    res.setHeader("content-type", "text/javascript").end(brokerScript);
  else if (req.url === "/")
    res.setHeader("content-type", "text/html")
      .end(`<html data-frontend-node="a"><style>body{margin:0}iframe{border:0;width:100%;height:98vh}</style><iframe sandbox="allow-scripts allow-forms allow-downloads allow-popups"></iframe><script src="/test-broker.js"></script><script>
(async()=>{const broker=WorkspaceFixtures.workspaceDraftBroker('test:user:b');const r=await fetch('/__workspace/open',{method:'POST',headers:{'x-workspace-ticket':'test'}});const lease=await r.json();const channel=crypto.randomUUID();const frame=document.querySelector('iframe');window.addEventListener('message',ev=>{if(ev.source!==frame.contentWindow || ev.origin!=='null')return;if(ev.data.type==='everunfold:workspace-state')document.body.dataset.ready=ev.data.node;if(ev.data.channel===channel && ev.data.type==='ew:connect'){const p=ev.ports[0];broker.connect(p);p.postMessage({...lease,type:'ew:lease',node:'b',channel});}});frame.src='/admin?__ew_frame='+channel;})();</script>`);
  else res.writeHead(404).end("Wrong build A");
});
site.on("upgrade", (req, socket, head) => {
  if (!relay.upgrade(req, socket, head)) socket.destroy();
});
const base = await listen(site);
let browser;
let tab;
try {
  browser = await launchChromium({
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage();
  if (production)
    await page.addInitScript(() => {
      if (window.top !== window.self) return;
      window.addEventListener("message", (event) => {
        const target = document.querySelector("iframe")?.contentWindow;
        if (!target || event.source !== target || event.origin !== "null")
          return;
        const data = event.data;
        if (data?.type === "everunfold:workspace-switcher" && data.visible)
          target.postMessage(
            {
              type: "everunfold:workspace-entry",
              node: data.node,
              entry: "fixture-entry",
            },
            "*",
          );
        if (data?.type === "everunfold:workspace-select")
          document.body.dataset.switchRequest = data.target;
      });
    });
  tab = page;
  page.on("pageerror", (e: Error) => console.error(e.message));
  page.on("console", (m: { type(): string; text(): string }) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.route(upstream + "/**", (route: { abort(): Promise<void> }) =>
    route.abort(),
  );
  await page.goto(base);
  const frame = page.frameLocator("iframe");
  if (production) {
    await frame
      .locator(
        'html[data-frontend-node="web-main"][data-node-workspace="web-main"] .admin-root',
      )
      .first()
      .waitFor({ timeout: 30000 });
    await frame
      .locator(".admin-shell .admin-account")
      .waitFor({ state: "attached", timeout: 15000 });
    await page
      .locator('body[data-ready="web-main"]')
      .waitFor({ timeout: 10000 });
    const sidebar = frame.locator(".admin-sidebar");
    await sidebar.getByText("正在读取远程菜单").waitFor({ state: "attached" });
    const pendingMenu = sidebar.locator('[data-loading-skeleton="list"]');
    const pendingRow = pendingMenu.locator(".admin-nav-link").first();
    const rowHeight = await pendingRow.evaluate(
      (row) => row.getBoundingClientRect().height,
    );
    assert.ok(rowHeight > 0);
    assert.equal(await sidebar.locator("a.admin-nav-link").count(), 0);
    releaseDirectory();
    const remoteMenu = sidebar.getByRole("link", { name: "远端专属菜单" });
    await remoteMenu.waitFor();
    assert.equal(await pendingMenu.count(), 0);
    assert.equal(
      await remoteMenu.evaluate((row) => row.getBoundingClientRect().height),
      rowHeight,
    );
    const switcher = frame.locator(
      ".admin-header-actions > :first-child #admin-managed-node",
    );
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await switcher.click();
      await frame.getByRole("option", { name: /fixture-entry/ }).click();
      await page.locator('body[data-switch-request="fixture-entry"]').waitFor();
      await page.evaluate(() => delete document.body.dataset.switchRequest);
    }
    await page.setViewportSize({ width: 1280, height: 844 });
    await frame.locator('a[href="/admin/media"]:visible').last().click();
    await frame
      .locator("main .admin-media-library, .admin-breadcrumb-current")
      .filter({ hasText: "媒体" })
      .first()
      .waitFor({ timeout: 15000 });
    await page.setViewportSize({ width: 390, height: 844 });
    await frame.locator(".admin-main-column").waitFor();
    assert.ok(
      paths.some((p) =>
        p.startsWith(`/__workspace/assets/${assets}/_next/static/`),
      ),
    );
    assert.ok(paths.includes("/__workspace/request/v1/admin/session"));
    await page.setViewportSize({ width: 1280, height: 844 });
    const child = page.frames()[1];
    const channel = new URL(child.url()).searchParams.get("__ew_frame");
    assert.ok(channel);
    const documentRequests: string[] = [];
    page.on("request", (req) => {
      if (req.resourceType() === "document")
        documentRequests.push(new URL(req.url()).pathname);
    });
    await sidebar.evaluate((el) =>
      el.setAttribute("data-mount-test", "original"),
    );
    await remoteMenu.focus();
    await remoteMenu.press("Enter");
    const content = frame
      .locator("main")
      .filter({ hasText: "远端专属页面内容" });
    await content.waitFor();
    const media = frame
      .locator(".admin-breadcrumb-current")
      .filter({ hasText: "媒体" });
    await child.evaluate(() => history.back());
    await media.waitFor();
    await child.evaluate(() => history.forward());
    await content.waitFor();
    assert.equal(new URL(child.url()).searchParams.get("__ew_frame"), channel);
    assert.equal(await sidebar.getAttribute("data-mount-test"), "original");
    assert.deepEqual(documentRequests, []);
    directoryFails = true;
    await child.evaluate(() => location.reload());
    await sidebar.getByText("无法读取远程菜单").waitFor();
    assert.equal(await sidebar.locator("a.admin-nav-link").count(), 0);
    directoryFails = false;
    await sidebar.getByRole("button", { name: "重新读取" }).click();
    await remoteMenu.waitFor();
    await content.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await frame.getByRole("button", { name: "打开后台导航" }).click();
    const mobileMenu = frame.getByRole("dialog", { name: "后台导航" });
    const beforeMobile = documentRequests.length;
    await mobileMenu.getByRole("link", { name: "媒体库", exact: true }).click();
    await media.waitFor({ state: "attached" });
    await mobileMenu.waitFor({ state: "hidden" });
    assert.equal(documentRequests.length, beforeMobile);
    pluginEnabled = false;
    await child.evaluate(() =>
      window.dispatchEvent(new Event("everunfold:workspace-updated")),
    );
    await sidebar
      .locator(`a[href="${menuPath}"]`)
      .waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1280, height: 844 });
    console.log(
      "PASS: remote-only plugin menu, stable shell, history, reload and retry, mobile navigation and plugin removal.",
    );
    const blockUrl = new URL("/admin/content/article/new", base);
    blockUrl.searchParams.set("__ew_frame", channel);
    await child.goto(blockUrl.href);
    const flightRequests: string[] = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.searchParams.has("_rsc") || req.headers().rsc === "1")
        flightRequests.push(url.pathname);
    });
    const newStatus = frame.getByText("尚未创建草稿", { exact: true });
    await newStatus.waitFor();
    await frame.getByRole("button", { name: "预览", exact: true }).click();
    await frame
      .getByRole("button", { name: "预览当前正文", exact: true })
      .click();
    const backToEdit = frame.getByRole("button", {
      name: "返回编辑",
      exact: true,
    });
    await backToEdit.waitFor();
    assert.equal(
      createdDraft,
      null,
      "viewing the unsaved body must not create a draft",
    );
    assert.ok(
      !paths.some((path) => path.endsWith("/v1/admin/content/publication")),
      "a new draft must not read the site publication state",
    );
    await backToEdit.click();
    const mode = frame.getByRole("combobox", { name: "编辑方式" });
    await mode.click();
    await frame.getByRole("option", { name: "组件模式" }).click();
    await frame.getByRole("heading", { name: "新建文章 · 组件模式" }).waitFor();
    assert.equal(new URL(child.url()).searchParams.get("__ew_frame"), channel);
    const title = "Workspace navigation fixture";
    await frame.getByPlaceholder("添加标题").fill(title);
    await frame.getByRole("button", { name: "保存草稿", exact: true }).click();
    await frame.getByRole("heading", { name: "编辑文章 · 组件模式" }).waitFor();
    assert.equal(await frame.getByPlaceholder("添加标题").inputValue(), title);
    assert.equal(
      new URL(child.url()).pathname,
      `/admin/content/article/${draftId}/edit`,
    );
    assert.equal(new URL(child.url()).searchParams.get("__ew_frame"), channel);
    assert.ok(
      paths.includes("/__workspace/request/v1/admin/content/components/create"),
    );
    assert.ok(
      paths.includes(
        "/__workspace/request/admin/content/article/new?mode=components",
      ),
    );
    assert.ok(
      paths.includes(
        `/__workspace/request/admin/content/article/${draftId}/edit?mode=components`,
      ),
    );
    await child.evaluate(() => history.back());
    await child.waitForURL(blockUrl.href);
    await mode.waitFor();
    assert.equal(new URL(child.url()).searchParams.get("mode"), null);
    assert.deepEqual(
      flightRequests,
      [],
      "the editor should use authorized documents for both transitions",
    );
    console.log(
      "PASS: production admin authenticated and navigated in an opaque workspace; editor push and replace preserved the channel and back returned to block mode without Flight.",
    );
    const openAdminPath = async (path: string) => {
      const url = new URL(path, base);
      url.searchParams.set("__ew_frame", channel);
      await child.goto(url.href);
      assert.equal(new URL(child.url()).pathname, url.pathname);
    };
    await openAdminPath("/admin/");
    await frame.getByRole("heading", { name: "工作台", exact: true }).waitFor();
    await openAdminPath(`/admin/content/ARTICLE/${draftId}/edit`);
    await frame
      .getByRole("heading", { name: "地址未找到", exact: true })
      .waitFor();
    await frame
      .getByRole("link", { name: "返回工作台", exact: true })
      .waitFor();
    fixtureReadOnly = true;
    await openAdminPath("/admin/");
    await frame.getByRole("heading", { name: "工作台", exact: true }).waitFor();
    for (const [path, width] of [
      ["/admin/comments/", 1280],
      ["/admin/content/article/new/", 390],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await openAdminPath(path);
      const denied = frame.getByRole("heading", {
        name: "没有访问此页面的权限",
        exact: true,
      });
      await denied.waitFor();
      const layout = await denied.evaluate((heading) => {
        const card = heading.closest("section")!;
        const box = card.getBoundingClientRect();
        return {
          padded:
            Number.parseFloat(getComputedStyle(card).paddingInlineStart) >= 16,
          fits: box.left >= 0 && box.right <= innerWidth,
          hasHelp: Boolean(card.querySelector("p")),
          hasAction: Array.from(card.querySelectorAll("a")).some(
            (link) => new URL(link.href).pathname === "/account",
          ),
        };
      });
      assert.deepEqual(layout, {
        padded: true,
        fits: true,
        hasHelp: true,
        hasAction: true,
      });
    }
    console.log(
      "PASS: trailing-slash documents preserve authorized access and deny restricted destinations in the remote workspace.",
    );
  } else {
    await frame
      .locator('body[data-result="b:true"]')
      .waitFor({ timeout: 10000 });
    const identity = () =>
      (
        window as Window & {
          WorkspaceFixtures: {
            readFrontendIdentity(): Promise<{ node_id: string }>;
          };
        }
      ).WorkspaceFixtures.readFrontendIdentity();
    assert.deepEqual(await page.evaluate(identity), { node_id: "a" });
    assert.deepEqual(await page.frames()[1].evaluate(identity), {
      node_id: "b",
    });
    const fileForDisplay = (value: string) =>
      (
        window as Window & {
          WorkspaceFixtures: { frontendAssetForDisplay(value: string): string };
        }
      ).WorkspaceFixtures.frontendAssetForDisplay(value);
    const file = "/plugin-assets/fixture.remote/cover.svg";
    assert.equal(await page.evaluate(fileForDisplay, file), file);
    await page.evaluate(() => history.replaceState(null, "", "/admin"));
    assert.equal(
      await page.evaluate(fileForDisplay, file),
      base + "/__plugins/admin/files/fixture.remote/cover.svg",
    );
    const external = "https://cdn.test" + file;
    assert.equal(await page.evaluate(fileForDisplay, external), external);
    const previewPath = `/__workspace/assets/${assets}${file}`;
    assert.equal(
      await page.frames()[1].evaluate(fileForDisplay, file),
      base + previewPath,
    );
    await page.evaluate(() => history.replaceState(null, "", "/"));
    await frame
      .locator("#plugin-preview")
      .evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        if (img.naturalWidth !== 8)
          throw new Error("Wrong node's plugin preview");
      });
    assert.ok(paths.includes(previewPath));
    const direct = await page.request.get(base + previewPath, {
      headers: { "sec-fetch-dest": "document" },
    });
    assert.equal(direct.status(), 403);
    await frame.getByText("Edit").click();
    await frame
      .locator('body[data-result="b:true"]')
      .waitFor({ timeout: 10000 });
    const child = page.frames()[1];
    const echo = await child.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const socket = new WebSocket(
            location.origin.replace(/^http/, "ws") +
              "/ws/v1/collab/00000000-0000-0000-0000-000000000001",
          );
          socket.onopen = () => socket.send("collaboration-ticket-fixture");
          socket.onmessage = (e) => {
            socket.close();
            resolve(e.data);
          };
          socket.onerror = () =>
            reject(new Error("collaboration socket failed"));
        }),
    );
    assert.equal(echo, "collaboration-ticket-fixture");
    await child.evaluate(async () => {
      const workspace = window as Window & {
        __ewDrafts: {
          request(
            op: string,
            key: string,
            value?: unknown,
          ): Promise<{ epoch: string }>;
        };
        __ewPreview(peer: Window | null, data: unknown): void;
      };
      await workspace.__ewDrafts.request("write", "fixture", {
        epoch: "editor-fixture",
        state: new Uint8Array([0, 0]),
        pending: [],
      });
      const child = document.createElement("iframe");
      addEventListener("message", async (e) => {
        if (e.source !== child.contentWindow || !e.data?.previewReady) return;
        const draft = await workspace.__ewDrafts.request("read", "fixture");
        workspace.__ewPreview(child.contentWindow, { example: draft.epoch });
      });
      child.src = "/preview";
      document.body.appendChild(child);
    });
    await frame
      .frameLocator("iframe")
      .locator('body[data-draft="editor-fixture"]')
      .waitFor({ state: "attached", timeout: 10000 });
    assert.ok(paths.includes("/__workspace/request/admin/editor"));
    assert.ok(
      paths.includes(`/__workspace/assets/${assets}/_next/static/b.js`),
    );
    console.log(
      "PASS: isolated target HTML and scripts, scoped API, navigation, collaboration WebSocket, nested preview and draft port; browser blocked from the backend.",
    );
  }
} catch (error) {
  process.exitCode = 1;
  if (tab)
    console.error(
      "Target frame:",
      await tab
        .frames()[1]
        ?.evaluate(() => document.body.innerText.slice(0, 220)),
    );
  console.error(
    "Relay requests:",
    paths.map((p) => p.replace(assets, "[assets]")).slice(-40),
  );
  throw error;
} finally {
  await browser?.close();
  await nextApp?.close();
  await rm(temp, { recursive: true, force: true });
  site.closeAllConnections();
  backend.closeAllConnections();
  await Promise.all([
    new Promise<void>((r) => site.close(() => r())),
    new Promise<void>((r) => backend.close(() => r())),
  ]);
}

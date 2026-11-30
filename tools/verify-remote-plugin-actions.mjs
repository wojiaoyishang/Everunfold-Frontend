/** Browser check of cross-node plugin actions from an opaque-origin workspace. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const frameNode = "web-frame";
const targetNode = "web-target";
const path = "/admin/settings/plugins";
const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
const entryCsrf = "fixture-entry-csrf";
const pkg = {
  id: "test.gallery",
  title: "Gallery",
  version: "1.0.0",
  build: "a".repeat(64),
  management: {
    fields: [{ key: "label", label: "Gallery label", kind: "text" }],
  },
};
const staleBuild = "b".repeat(64);
const packagePath = `/v1/admin/frontend-nodes/${targetNode}/plugins/${pkg.id}`;

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {ManagedNodeProvider} from "./src/core/admin/managed-node";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {NodeSwitcher} from "./src/themes/argon/admin/layout/node-switcher";
      import {WorkspaceSurface} from "./src/themes/argon/admin/layout/remote-workspace";
      import {PluginsSettingsPage} from "./src/themes/argon/admin/settings/plugins";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const frame = document.documentElement.hasAttribute("data-fixture-frame");
      const parentOrigin = new URL(document.URL).origin;
      const account = {id:"fixture",role:"admin",must_change_password:false};
      const request = {baseUrl:parentOrigin,csrfToken:frame?"fixture-frame-csrf":${JSON.stringify(entryCsrf)}};
      const preferences = defaultAdminPreferences;
      const node = ${JSON.stringify(frameNode)};
      if (frame) {
        window.fixtureMessages = [];
        window.fixtureIdentity = crypto.randomUUID();
        window.addEventListener("message", (event) => {
          if (event.source === window.parent && event.origin === parentOrigin)
            window.fixtureMessages.push(event.data);
        });
        parent.postMessage({
          type:"everunfold:workspace-state", node, path:${JSON.stringify(path)},
        }, parentOrigin);
      }
      createRoot(document.querySelector("#root")).render(
        <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={account}>
            <AdminRequestContext.Provider value={request}>
              <ManagedNodeProvider local={frame?node:"entry"} parentOrigin={frame?parentOrigin:null}
                storageKey="fixture" preferences={preferences}>
                <ToastProvider>
                  {frame
                    ? <div className="admin-root" data-surface="admin"><PluginsSettingsPage /></div>
                    : <WorkspaceSurface preferences={preferences} onSignOut={async()=>{}}>
                        <div className="admin-root" data-surface="admin" data-node-transition-content>
                          <NodeSwitcher />
                        </div>
                      </WorkspaceSurface>}
                </ToastProvider>
              </ManagedNodeProvider>
            </AdminRequestContext.Provider>
          </AdminAccountContext.Provider>
        </AppRouterContext.Provider>);
    `,
  },
  bundle: true,
  platform: "browser",
  outfile: "workspace.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "var process = { env: {}, browser: true };" },
  external: ["/content-features/*"],
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
  logLevel: "silent",
});
const assets = new Map(
  bundle.outputFiles.map((file) => [
    file.path.split(/[\\/]/).pop(),
    file.contents,
  ]),
);

async function verifyWorkspace(browser, width) {
  const usage = [];
  const writes = [];
  const errors = [];
  let tickets = 0;
  let frameLoads = 0;
  let revision = 7;
  let enabled = false;
  let label = "Target value";
  let workersApplied = false;

  const policy = (label, active) => ({
    enabled: active ? [pkg.id] : [],
    services: [],
    options: { [pkg.id]: { label } },
  });
  const inventory = (node, fromFrame) => {
    const target = node === targetNode;
    const stale = target && fromFrame && !writes.length;
    const build = stale ? staleBuild : pkg.build;
    const desiredRevision = target ? (stale ? 3 : revision) : 1;
    const state = policy(
      target ? (stale ? "Stale frame value" : label) : "Frame value",
      target && enabled,
    );
    const waiting = target && enabled && !workersApplied;
    return {
      node_id: node,
      enabled: true,
      reported_at: null,
      source_epoch: epoch,
      revision: desiredRevision,
      policy: state,
      inventory: {
        pages: { pages: [] },
        themes: [{ id: "argon", title: "Argon" }],
        plugins: [{ ...pkg, build }],
        management: {
          source_epoch: epoch,
          server_allowed: [],
          expected_workers: 2,
          workers: [
            {
              count: waiting ? 1 : 2,
              revision: desiredRevision,
              enabled: state.enabled,
              services: [],
              builds: state.enabled.length ? { [pkg.id]: build } : {},
            },
            ...(waiting
              ? [
                  {
                    count: 1,
                    revision: desiredRevision - 1,
                    enabled: [],
                    services: [],
                    builds: {},
                  },
                ]
              : []),
          ],
        },
      },
    };
  };

  async function body(req) {
    let value = "";
    for await (const chunk of req) value += chunk;
    return JSON.parse(value);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://fixture");
    const fromFrame = req.headers.origin === "null";
    if (fromFrame) {
      res.setHeader("Access-Control-Allow-Origin", "null");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, PATCH, OPTIONS",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        req.headers["access-control-request-headers"] ?? "",
      );
    }
    const json = (data) =>
      res
        .setHeader("Content-Type", "application/json")
        .end(JSON.stringify(data));
    const ok = (data) => json({ success: true, code: 200, msg: "ok", data });
    try {
      if (req.method === "OPTIONS") return res.writeHead(204).end();
      const asset = assets.get(url.pathname.slice(1));
      if (asset)
        return res
          .setHeader(
            "Content-Type",
            url.pathname.endsWith(".js") ? "text/javascript" : "text/css",
          )
          .end(asset);
      if (url.pathname === path) {
        const frame = url.searchParams.has("__ew_frame");
        if (frame) frameLoads++;
        return res.setHeader("Content-Type", "text/html;charset=utf-8").end(
          `<!doctype html><html lang="zh-CN"${frame ? " data-fixture-frame" : ""}>
          <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
          <link rel="stylesheet" href="/workspace.css"><div id="root"></div>
          <script src="/workspace.js"></script>`,
        );
      }
      if (url.pathname === "/v1/admin/frontend-nodes/presence")
        return ok(
          [frameNode, targetNode].map((node_id) => ({
            node_id,
            base_url: "",
            state: "online",
            checked_at: "2026-11-30T00:00:00Z",
            reported_at: null,
          })),
        );
      if (
        url.pathname ===
        `/v1/admin/frontend-nodes/${frameNode}/workspace-session`
      ) {
        assert.equal(req.headers["x-csrf-token"], entryCsrf);
        tickets++;
        return ok({ ticket: "fixture-ticket" });
      }
      if (url.pathname === "/__workspace/open")
        return json({ session: "s".repeat(43), assets: "a".repeat(43) });
      if (url.pathname === "/v1/admin/extensions")
        return ok({
          backend_in_sync: true,
          site_revision: 2,
          nodes: [frameNode, targetNode].map((node) =>
            inventory(node, fromFrame),
          ),
        });
      const action = {
        path: url.pathname,
        csrf: req.headers["x-csrf-token"],
        fromFrame,
      };
      if (url.pathname === "/v1/admin/extensions/usage") {
        assert.equal(req.method, "POST");
        usage.push({ ...action, data: await body(req) });
        return ok({ scanned_at: "2026-11-30T00:00:00Z", plugins: [] });
      }
      if (req.method === "PATCH") {
        const data = await body(req);
        writes.push({ ...action, data });
        assert.equal(url.pathname, packagePath);
        assert.equal(action.fromFrame, false);
        assert.equal(action.csrf, entryCsrf);
        assert.equal(data.expected_revision, revision);
        assert.equal(data.expected_build, pkg.build);
        assert.equal(data.source_epoch, epoch);
        if ("enabled" in data) enabled = data.enabled;
        if ("options" in data) label = data.options.label;
        revision++;
        return ok({
          node_id: targetNode,
          source_epoch: epoch,
          revision,
          value: { plugins: policy(label, enabled) },
          delivery: {
            node_id: targetNode,
            enabled: true,
            desired_revision: revision,
            applied_revision: revision,
            status: "applied",
            applied_at: "2026-11-30T00:00:00Z",
            error: null,
          },
        });
      }
      return res.writeHead(404).end();
    } catch (error) {
      errors.push(error.message);
      return res.writeHead(500).end();
    }
  }).listen(0, "127.0.0.1");

  await once(server, "listening");
  let page;
  try {
    const height = 840;
    page = await browser.newPage({
      viewport: { width, height },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(12_000);
    page.on("pageerror", (error) => errors.push(error.message));
    const url = `http://127.0.0.1:${server.address().port}${path}`;
    await page.goto(url);
    const chooser = page.getByRole("combobox", { name: /管理节点/ });
    await chooser.press("Enter");
    const remote = page.getByRole("option", { name: new RegExp(frameNode) });
    await remote.click();
    const iframe = page.locator(`iframe[title^="${frameNode}"]`);
    const child = iframe.contentFrame();
    await child.getByRole("heading", { name: "插件管理" }).waitFor();
    const frame = page
      .frames()
      .find((item) => item.url().includes("__ew_frame"));
    assert.ok(frame);
    const identity = await frame.evaluate(() => window.fixtureIdentity);
    const src = await iframe.getAttribute("src");
    const dialog = page.getByRole("alertdialog");

    await frame.waitForFunction(() =>
      window.fixtureMessages.some(
        (message) => message.type === "everunfold:workspace-plugin-available",
      ),
    );
    const open = {
      type: "everunfold:workspace-plugin-open",
      node: frameNode,
      targetNode,
      pluginId: pkg.id,
      action: "enable",
    };
    await page.evaluate(
      (request) =>
        new Promise((resolve) => {
          const unrelatedFrame = document.createElement("iframe");
          unrelatedFrame.hidden = true;
          unrelatedFrame.sandbox.add("allow-scripts");
          const origin = JSON.stringify(location.origin);
          function finish(event) {
            if (
              event.source !== unrelatedFrame.contentWindow ||
              event.data !== "fixture:sent"
            )
              return;
            window.removeEventListener("message", finish);
            unrelatedFrame.remove();
            resolve();
          }
          window.addEventListener("message", finish);
          unrelatedFrame.srcdoc = `<script>
          parent.postMessage(${JSON.stringify(request)}, ${origin});
          parent.postMessage("fixture:sent", ${origin});
        </script>`;
          document.body.append(unrelatedFrame);
        }),
      open,
    );
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(writes, []);

    await child.getByRole("button", { name: "启用范围 · Gallery" }).click();
    const toggle = child.getByRole("switch", {
      name: `Gallery · ${targetNode}`,
    });
    const readyToggle = toggle.and(child.locator(":enabled"));
    await readyToggle.press("Enter");
    await dialog.waitFor();
    const focus = page.locator(":focus");
    const cancel = dialog.getByRole("button", { name: "取消", exact: true });
    await cancel.and(focus).waitFor();
    const confirm = dialog.getByRole("button", {
      name: /^(确认(?:启用)?|启用)$/,
    });
    await confirm.and(page.locator(":enabled")).waitFor();
    assert.match(await dialog.textContent(), /Gallery/);
    assert.match(await dialog.textContent(), new RegExp(targetNode));
    const preflight = {
      path: "/v1/admin/extensions/usage",
      csrf: entryCsrf,
      fromFrame: false,
      data: { plugin_ids: [pkg.id] },
    };
    assert.deepEqual(usage, [preflight]);
    assert.deepEqual(writes, []);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(writes, []);
    const childFocus = child.locator(":focus");
    try {
      await readyToggle.and(childFocus).waitFor({ timeout: 4_000 });
    } catch (error) {
      const inspectFocus = () => ({
        focused: document.hasFocus(),
        element: document.activeElement?.tagName,
        label: document.activeElement?.getAttribute("aria-label"),
        title: document.activeElement?.getAttribute("title"),
      });
      console.error("Focus after cancellation", {
        width,
        frame: await frame.evaluate(inspectFocus),
        entry: await page.evaluate(inspectFocus),
      });
      throw error;
    }
    await page.keyboard.press("Enter");
    await dialog.waitFor();
    await cancel.and(focus).waitFor();
    await confirm.and(page.locator(":enabled")).waitFor();
    await page.keyboard.press("Tab");
    await confirm.and(focus).waitFor();
    await page.keyboard.press("Enter");
    await dialog.waitFor({ state: "hidden" });
    const progress = page
      .getByRole("status")
      .filter({ hasText: "正在等待前端节点应用插件…" });
    await progress
      .getByText("已确认 1/2 个工作进程", { exact: true })
      .waitFor();
    await iframe.waitFor();
    await toggle.and(child.locator(":disabled")).waitFor();
    assert.equal(await frame.evaluate(() => window.fixtureIdentity), identity);
    const notice = await progress.boundingBox();
    assert.ok(
      notice &&
        notice.height < height / 3 &&
        notice.x >= 0 &&
        notice.y >= 0 &&
        notice.x + notice.width <= width &&
        notice.y + notice.height <= height,
      "cross-node progress must fit the viewport without hiding the workspace",
    );
    const search = child.getByRole("searchbox", { name: "搜索插件" });
    await search.focus();
    await search.and(childFocus).waitFor();
    workersApplied = true;
    await child
      .getByRole("switch", { name: `Gallery · ${targetNode}`, checked: true })
      .and(child.locator(":enabled"))
      .waitFor();
    await search.and(childFocus).waitFor({ timeout: 4_000 });
    assert.deepEqual(usage, [preflight, preflight]);
    const expected = {
      path: packagePath,
      csrf: entryCsrf,
      fromFrame: false,
    };
    assert.deepEqual(writes, [
      {
        ...expected,
        data: {
          source_epoch: epoch,
          expected_revision: 7,
          expected_build: pkg.build,
          enabled: true,
        },
      },
    ]);

    const targetRow = toggle.locator("../..");
    await targetRow.getByRole("button", { name: /配置/ }).click();
    const settings = page
      .locator("dialog[open]")
      .filter({ hasText: targetNode });
    await settings.waitFor();
    const field = settings.getByRole("textbox", { name: "Gallery label" });
    assert.equal(await field.inputValue(), "Target value");
    assert.equal(writes.length, 1);
    await field.fill("Updated in entry");
    await settings
      .getByRole("button", { name: new RegExp(`^保存(?:到 ${targetNode})?$`) })
      .click();
    await settings.waitFor({ state: "hidden" });
    assert.deepEqual(writes[1], {
      ...expected,
      data: {
        source_epoch: epoch,
        expected_revision: 8,
        expected_build: pkg.build,
        options: { label: "Updated in entry" },
      },
    });
    await frame.waitForFunction(
      () =>
        window.fixtureMessages.filter(
          (message) => message.type === "everunfold:workspace-plugin-refresh",
        ).length >= 2,
    );
    const refreshes = await frame.evaluate(() =>
      window.fixtureMessages.filter(
        (message) => message.type === "everunfold:workspace-plugin-refresh",
      ),
    );
    assert.deepEqual(
      refreshes,
      Array.from({ length: 2 }, () => ({
        type: "everunfold:workspace-plugin-refresh",
        node: frameNode,
      })),
    );
    assert.equal(await frame.evaluate(() => window.fixtureIdentity), identity);
    assert.equal(await iframe.getAttribute("src"), src);
    assert.equal(page.url(), url);
    assert.equal(tickets, 1);
    assert.equal(frameLoads, 1);
    assert.deepEqual(errors, []);
  } finally {
    await page?.close();
    server.close();
    server.closeAllConnections();
  }
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
});
try {
  for (const width of [1280, 390]) {
    await verifyWorkspace(browser, width);
    console.log(`Sandboxed cross-node plugin actions passed at ${width}px.`);
  }
} finally {
  await browser.close();
}

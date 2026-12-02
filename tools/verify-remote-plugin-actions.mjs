/** Browser check of cross-node plugin actions from an opaque-origin workspace. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { launchChromium } from "./fixtures/chromium.mjs";
import { bundleBrowserFixture } from "./fixtures/browser.mjs";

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

const assets = await bundleBrowserFixture(
  `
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
  "workspace.js",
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
  let hostRequiresBackend = false;
  let entryCatalog = Promise.withResolvers();
  const activationSave = Promise.withResolvers();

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
      if (url.pathname === "/v1/admin/extensions") {
        if (!fromFrame) await entryCatalog.promise;
        return ok({
          backend_in_sync: true,
          backend_enabled: [],
          backend_plugins:
            hostRequiresBackend && !fromFrame
              ? [
                  {
                    id: pkg.id,
                    title: pkg.title,
                    version: pkg.version,
                    build: pkg.build,
                  },
                ]
              : [],
          site_revision: 2,
          nodes: [frameNode, targetNode].map((node) =>
            inventory(node, fromFrame),
          ),
        });
      }
      const action = {
        path: url.pathname,
        csrf: req.headers["x-csrf-token"],
        fromFrame,
      };
      if (url.pathname === "/v1/admin/extensions/usage") {
        assert.equal(req.method, "POST");
        usage.push({ ...action, data: await body(req) });
        return res.writeHead(503).end();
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
        if (data.enabled) await activationSave.promise;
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
    // The trusted entry can show the scope while it verifies the node's current build.
    assert.match(await dialog.innerText(), new RegExp(targetNode));
    assert.equal(await confirm.isDisabled(), true);
    assert.equal(usage.length, 0);
    entryCatalog.resolve();
    await confirm.and(page.locator(":enabled")).waitFor();
    assert.match(await dialog.textContent(), /Gallery/);
    assert.doesNotMatch(
      await dialog.innerText(),
      /已应用页面|已发布内容|验证码引用|工作进程|Worker/,
    );
    assert.match(await dialog.textContent(), new RegExp(targetNode));
    assert.deepEqual(usage, []);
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
    const toast = page.getByRole("region", { name: "通知" });
    await toast.getByText("正在保存插件设置…").waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
    activationSave.resolve();
    await toast.getByText("已确认 1/2 个工作进程").waitFor();
    assert.equal(await frame.evaluate(() => window.fixtureIdentity), identity);
    workersApplied = true;
    await toast.getByText(`${targetNode} 插件设置已应用。`).waitFor();
    await child
      .getByRole("switch", { name: `Gallery · ${targetNode}`, checked: true })
      .and(child.locator(":enabled"))
      .waitFor();
    assert.deepEqual(usage, []);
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
    entryCatalog = Promise.withResolvers();
    await readyToggle.press("Enter");
    await cancel.and(focus).waitFor();
    const stop = dialog.getByRole("button", { name: "停用", exact: true });
    assert.match(await dialog.innerText(), new RegExp(targetNode));
    assert.doesNotMatch(
      await dialog.innerText(),
      /已应用页面|已发布内容|定时内容|验证码引用|运行任务|Worker/u,
    );
    assert.equal(
      await stop.isDisabled(),
      true,
      "the entry still validates the current package before a write",
    );
    assert.deepEqual(usage, []);
    assert.equal(writes.length, 2);
    entryCatalog.resolve();
    await stop.and(page.locator(":enabled")).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await readyToggle.and(childFocus).waitFor();
    assert.equal(writes.length, 2);
    await readyToggle.press("Enter");
    await stop.and(page.locator(":enabled")).waitFor();
    await stop.press("Enter");
    await dialog.waitFor({ state: "hidden" });
    await child
      .getByRole("switch", { name: `Gallery · ${targetNode}`, checked: false })
      .waitFor();
    assert.deepEqual(writes[2], {
      ...expected,
      data: {
        source_epoch: epoch,
        expected_revision: 9,
        expected_build: pkg.build,
        enabled: false,
      },
    });
    assert.deepEqual(usage, []);
    assert.equal(await frame.evaluate(() => window.fixtureIdentity), identity);
    // The trusted entry can have a newer dependency list than the embedded node.
    hostRequiresBackend = true;
    await readyToggle.press("Enter");
    await dialog
      .getByRole("alert")
      .filter({ hasText: "请先启用同名后端插件。" })
      .waitFor();
    assert.equal(await confirm.isDisabled(), true);
    await cancel.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, 3);
    assert.deepEqual(usage, []);
    assert.equal(await iframe.getAttribute("src"), src);
    assert.equal(page.url(), url);
    assert.equal(tickets, 1);
    assert.equal(frameLoads, 1);
    assert.deepEqual(errors, []);
  } finally {
    entryCatalog.resolve();
    activationSave.resolve();
    await page?.close();
    server.close();
    server.closeAllConnections();
  }
}

const browser = await launchChromium();
try {
  for (const width of [1280, 390, 320]) {
    await verifyWorkspace(browser, width);
    console.log(`Sandboxed cross-node plugin actions passed at ${width}px.`);
  }
} finally {
  await browser.close();
}

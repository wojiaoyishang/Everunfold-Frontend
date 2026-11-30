/** Isolated browser smoke for revision-bound plugin activation and its wait screen. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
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
      import {PluginsSettingsPage} from "./src/themes/argon/admin/settings/plugins";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      window.refreshes = 0;
      window.addEventListener("everunfold:workspace-updated", () => window.refreshes++);
      createRoot(document.querySelector("#root")).render(
        <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={{id:"fixture",role:"admin"}}>
            <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
              <ManagedNodeProvider local="web-remote" storageKey="fixture" preferences={defaultAdminPreferences}>
                <div className="admin-root" data-surface="admin" data-admin-motion="system">
                  <PluginsSettingsPage />
                </div>
              </ManagedNodeProvider>
            </AdminRequestContext.Provider>
          </AdminAccountContext.Provider>
        </AppRouterContext.Provider>);`,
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
  bundle.outputFiles.map((f) => [f.path.split(/[\\/]/).pop(), f.contents]),
);
const server = createServer((req, res) => {
  const asset = assets.get(req.url.slice(1));
  if (asset)
    return res
      .setHeader(
        "Content-Type",
        req.url.endsWith(".js") ? "text/javascript" : "text/css",
      )
      .end(asset);
  if (req.url !== "/") return res.writeHead(404).end();
  res
    .setHeader("Content-Type", "text/html;charset=utf-8")
    .end(
      '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/workspace.css"><div id="root"></div><script src="/workspace.js"></script>',
    );
}).listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
  for (const [scenario, width] of [
    ["single", 1280],
    ["bulk", 390],
    ["partial failure", 1280],
    ["pending confirmation", 1280],
  ]) {
    const single = scenario === "single" || scenario === "pending confirmation";
    const reducedMotion = width === 390 ? "reduce" : "no-preference";
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      reducedMotion,
    });
    if (scenario === "pending confirmation") await page.clock.install();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const nodeId = "web-remote";
    const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
    const plugins = [
      { id: "test.gallery", title: "Gallery", build: "a".repeat(64) },
      { id: "test.search", title: "Search", build: "b".repeat(64) },
    ];
    const ids = plugins.map(({ id }) => id);
    const enabled = [];
    const writes = [];
    const save = Promise.withResolvers();
    const firstWrite = Promise.withResolvers();
    const waitingRead = Promise.withResolvers();
    const refresh = Promise.withResolvers();
    let revision = 1,
      workerRevision = 1,
      workerEnabled = [],
      readyReads = 0;
    const policy = () => ({ enabled, services: [], options: {} });

    await page.route("**/v1/admin/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const reply = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
      if (path.endsWith("/presence"))
        return reply([
          {
            node_id: nodeId,
            base_url: "",
            state: "online",
            checked_at: "2026-11-30T00:00:00Z",
            reported_at: null,
          },
        ]);
      if (path === "/v1/admin/extensions") {
        if (revision > 1 && workerRevision !== revision) waitingRead.resolve();
        if (revision > 1 && workerRevision === revision && ++readyReads === 2)
          await refresh.promise;
        return reply({
          backend_in_sync: true,
          site_revision: 2,
          nodes: [
            {
              node_id: nodeId,
              enabled: true,
              reported_at: null,
              source_epoch: epoch,
              revision,
              policy: policy(),
              inventory: {
                pages: { pages: [] },
                themes: [
                  { id: "argon", title: "Argon", recommended_plugins: ids },
                ],
                plugins,
                management: {
                  source_epoch: epoch,
                  expected_workers: 2,
                  server_allowed: [],
                  workers: [
                    {
                      count: 2,
                      revision: workerRevision,
                      enabled: workerEnabled,
                      services: [],
                      builds: Object.fromEntries(
                        plugins
                          .filter(({ id }) => workerEnabled.includes(id))
                          .map(({ id, build }) => [id, build]),
                      ),
                    },
                  ],
                },
              },
            },
          ],
        });
      }
      assert.equal(req.headers()["x-csrf-token"], "fixture");
      if (path.endsWith("/usage")) {
        assert.equal(req.method(), "POST");
        assert.deepEqual(
          req.postDataJSON().plugin_ids,
          single ? ids.slice(0, 1) : ids,
        );
        return reply({ scanned_at: "2026-11-30T00:00:00Z", plugins: [] });
      }
      assert.equal(req.method(), "PATCH");
      const plugin = plugins[writes.length];
      assert.equal(
        path,
        `/v1/admin/frontend-nodes/${nodeId}/plugins/${plugin.id}`,
      );
      assert.deepEqual(req.postDataJSON(), {
        source_epoch: epoch,
        expected_revision: revision,
        expected_build: plugin.build,
        enabled: true,
      });
      writes.push(plugin.id);
      if (writes.length === 1) {
        firstWrite.resolve();
        await save.promise;
      }
      if (writes.length === 2 && scenario === "partial failure")
        return route.fulfill({ status: 409, json: { code: 40920 } });
      enabled.push(plugin.id);
      revision++;
      return reply({
        node_id: nodeId,
        source_epoch: epoch,
        revision,
        value: { plugins: policy() },
        delivery: {
          node_id: nodeId,
          enabled: true,
          desired_revision: revision,
          applied_revision: null,
          status: "pending",
          applied_at: null,
          error: null,
        },
      });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    let trigger = page.getByRole("button", { name: /启用推荐插件/ });
    if (single) {
      await page.getByRole("button", { name: "启用范围 · Gallery" }).click();
      trigger = page.getByRole("switch", { name: `Gallery · ${nodeId}` });
    }
    await trigger.and(page.locator(":enabled")).waitFor();
    await trigger.press("Enter");
    const confirmation = page.getByRole("alertdialog");
    await confirmation.getByRole("button", { name: "确认" }).click();
    const overlay = page.getByRole("dialog");
    const progress = overlay.getByRole("status");
    await progress.getByText("正在保存插件设置…").waitFor();
    assert.deepEqual(await overlay.boundingBox(), {
      x: 0,
      y: 0,
      width,
      height: 840,
    });
    await page.waitForFunction(() =>
      document.activeElement?.classList.contains("ui-confirm-processing"),
    );
    const bar = progress.locator('[aria-hidden="true"] > span');
    assert.equal(
      await bar.evaluate(
        (element) => getComputedStyle(element).animationName === "none",
      ),
      reducedMotion === "reduce",
      "wait indicator must respect reduced motion",
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await firstWrite.promise;
    assert.equal(writes.length, 1);
    assert.equal(await page.evaluate(() => window.refreshes), 0);
    if (scenario === "single" || scenario === "bulk")
      await page.screenshot({
        path: join(tmpdir(), `everunfold-plugin-activation-${width}.png`),
      });
    save.resolve();

    if (scenario === "partial failure") {
      const alert = confirmation.getByRole("alert");
      await alert.waitFor();
      assert.match(await alert.innerText(), /已保存 1 项。/);
      assert.equal(
        await confirmation.getByRole("button", { name: "确认" }).isDisabled(),
        true,
      );
      await confirmation.getByRole("button", { name: "取消" }).click();
    } else {
      await progress.getByText("正在等待前端节点应用插件…").waitFor();
      await waitingRead.promise;
      assert.equal(await page.evaluate(() => window.refreshes), 0);
      if (scenario === "pending confirmation") {
        await page.clock.fastForward(13_000);
        await page
          .getByText(`${nodeId} 设置已保存，仍在等待节点应用。`)
          .waitFor();
      } else {
        workerEnabled = [...enabled];
        workerRevision = revision;
        await progress.getByText("正在刷新插件清单…").waitFor();
        assert.equal(await page.evaluate(() => window.refreshes), 1);
        refresh.resolve();
        await page.getByText(`${nodeId} 插件设置已应用。`).waitFor();
      }
    }
    await overlay.waitFor({ state: "hidden" });
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => window.refreshes), 1);
    assert.deepEqual(writes, single ? ids.slice(0, 1) : ids);
    const focus =
      scenario === "bulk"
        ? page.getByRole("button", { name: "刷新", exact: true })
        : trigger;
    await focus.and(page.locator(":focus")).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${scenario} at ${width}px: waiting, refresh, and focus passed.`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}

/** Isolated browser smoke for remote workspace switching with a deferred reply. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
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
      import {NodeSwitcher} from "./src/themes/argon/admin/layout/node-switcher";
      import {WorkspaceSurface} from "./src/themes/argon/admin/layout/remote-workspace";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const account = {id:"test", role:"admin", must_change_password:false};
      const request = {baseUrl:location.origin, csrfToken:"fixture"};
      const preferences = {...defaultAdminPreferences, motion:"system"};
      createRoot(document.querySelector("#root")).render(
        <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={account}>
            <AdminRequestContext.Provider value={request}>
              <ManagedNodeProvider local="entry" storageKey="fixture" preferences={preferences}>
                <WorkspaceSurface preferences={preferences} onSignOut={async()=>{}}>
                  <div className="admin-root" data-surface="admin" data-node-transition-content>
                    <NodeSwitcher />
                  </div>
                </WorkspaceSurface>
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
const files = new Map(
  bundle.outputFiles.map((file) => [
    file.path.split(/[\\/]/).pop(),
    file.contents,
  ]),
);
const server = createServer((req, res) => {
  const asset = files.get(req.url.slice(1));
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
  for (const width of [1280, 390]) {
    const reducedMotion = width === 390 ? "reduce" : "no-preference";
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      reducedMotion,
    });
    const errors = [];
    let tickets = 0;
    const failFirst = Promise.withResolvers();
    const loadFrame = Promise.withResolvers();
    page.on("pageerror", (error) => errors.push(error.message));
    const reply = (route, data) =>
      route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
    await page.route("**/v1/admin/frontend-nodes/presence", (route) =>
      reply(route, [
        {
          node_id: "remote",
          base_url: "",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
      ]),
    );
    await page.route("**/remote/workspace-session", async (route) => {
      assert.equal(route.request().headers()["x-csrf-token"], "fixture");
      if (++tickets === 1) {
        await failFirst.promise;
        return route.fulfill({ status: 503, body: "fixture unavailable" });
      }
      return reply(route, { ticket: "fixture-ticket" });
    });
    await page.route("**/__workspace/open", (route) =>
      route.fulfill({
        json: { session: "s".repeat(43), assets: "a".repeat(43) },
      }),
    );
    await page.route("**/admin?__ew_frame=*", async (route) => {
      await loadFrame.promise;
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<!doctype html><h1>Fixture workspace</h1><script>parent.postMessage(
          {type:"everunfold:workspace-state", node:"remote", path:"/admin"}, "*");</script>`,
      });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const chooser = page.getByRole("combobox", { name: /管理节点/ });
    const presence = page.getByRole("option", { name: /remote/ });
    await chooser.press("Enter");
    await presence.waitFor();
    for (const control of [chooser, presence]) {
      const centers = await control.evaluate((el) =>
        ["i", "strong"].map((selector) => {
          const box = el.querySelector(selector).getBoundingClientRect();
          return box.y + box.height / 2;
        }),
      );
      assert.ok(
        Math.abs(centers[0] - centers[1]) <= 1,
        "node name and status dot align",
      );
    }
    await chooser.press("ArrowDown");
    await chooser.press("Enter");
    const waiting = page.getByRole("status").getByText("等待远程服务器响应……");
    await waiting.waitFor();
    assert.ok((await waiting.boundingBox()).height >= 14);
    await page.waitForFunction(
      () => document.activeElement?.id === "admin-managed-node",
    );
    const bar = page.getByRole("status").locator('[aria-hidden="true"] > span');
    assert.equal(
      await bar.evaluate(
        (element) => getComputedStyle(element).animationName === "none",
      ),
      reducedMotion === "reduce",
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const screenshot = join(tmpdir(), `everunfold-remote-loading-${width}.png`);
    await page.screenshot({ path: screenshot });
    failFirst.resolve();
    await page.getByRole("alert").waitFor();
    await waiting.waitFor({ state: "hidden" });
    const frameRequest = page.waitForRequest("**/admin?__ew_frame=*");
    await page.getByRole("button", { name: "重新连接" }).press("Enter");
    await frameRequest;
    await waiting.waitFor();
    loadFrame.resolve();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await waiting.waitFor({ state: "hidden" });
    assert.equal(tickets, 2);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: keyboard, loading label, motion policy, failure and retry passed (${screenshot})`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}

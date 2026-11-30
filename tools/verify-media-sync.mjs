/** Isolated browser smoke for the real settings panel and generated, validating client. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `import {createRoot} from "react-dom/client";
      import {AdminRequestContext} from "./src/core/admin/account-context";
      import Page from "./src/app/(management)/admin/settings/media-mirror/page";
      import "./src/themes/argon/admin/admin.css";
      createRoot(document.querySelector("main")).render(<AdminRequestContext.Provider
        value={{baseUrl:location.origin,csrfToken:"fixture"}}><Page/></AdminRequestContext.Provider>);`,
  },
  bundle: true,
  platform: "browser",
  outfile: "panel.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "var process = { env: {}, browser: true };" },
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
  logLevel: "silent",
});
const assets = new Map(
  result.outputFiles.map((f) => [f.path.split(/[\\/]/).pop(), f.contents]),
);
const server = createServer((req, res) => {
  const asset = assets.get(req.url.slice(1));
  if (asset) {
    res.setHeader(
      "Content-Type",
      req.url.endsWith(".js") ? "text/javascript" : "text/css",
    );
    return res.end(asset);
  }
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  res.end(
    '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"><main class="admin-workspace"></main><script src="/panel.js"></script>',
  );
}).listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
    const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
    const id = "node-b",
      writes = [];
    let receiver = false,
      sender = false,
      online = true,
      revision = 1;
    await page.route("**/v1/admin/**", async (route) => {
      const req = route.request(),
        pathname = new URL(req.url()).pathname;
      const reply = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
      if (req.method() === "GET") {
        assert.equal(pathname, "/v1/admin/settings/media-mirror");
        return reply({
          revision: 2,
          source_epoch: epoch,
          sender_available: true,
          sender_enabled: sender,
          delivery_enabled: true,
          nodes: [
            {
              node_id: id,
              receiver_enabled: receiver,
              readiness: receiver ? "ready" : "disabled",
              policy_revision: revision,
              build: "a".repeat(64),
              scan_pending: false,
              connection: online ? "online" : "unreachable",
              queue: {
                pending: 0,
                failed: 0,
                errors: {},
                last_success_at: null,
              },
            },
          ],
        });
      }
      assert.equal(req.headers()["x-csrf-token"], "fixture");
      const body = req.postDataJSON();
      writes.push(req.method() + " " + pathname);
      if (
        pathname === `/v1/admin/frontend-nodes/${id}/plugins/core.media-mirror`
      ) {
        assert.equal(body.expected_revision, revision);
        assert.equal(body.source_epoch, epoch);
        receiver = body.enabled;
        return reply({
          node_id: id,
          source_epoch: epoch,
          revision: ++revision,
          value: {},
          delivery: {
            node_id: id,
            enabled: true,
            desired_revision: revision,
            applied_revision: null,
            status: "pending",
            applied_at: null,
            error: null,
          },
        });
      }
      if (
        pathname === "/v1/admin/extensions/backend/core.media-mirror-sender"
      ) {
        assert.equal(body.enabled, true);
        sender = true;
        return reply({ nodes: [] });
      }
      assert.equal(
        pathname,
        `/v1/admin/frontend-nodes/${id}/media-mirror/sync`,
      );
      assert.deepEqual(body, {
        source_epoch: epoch,
        expected_revision: revision,
      });
      return reply({ node_id: id, status: "queued", requeued: 0 });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const toggle = page.getByRole("switch"),
      sync = page.getByRole("button", { name: "立即同步" });
    await toggle.waitFor({ timeout: 10000 }).catch(async (cause) => {
      throw Error(
        `Panel did not load: ${errors.join("; ")} ${await page.locator("body").innerText()}`,
        { cause },
      );
    });
    assert.equal(await sync.isDisabled(), true);
    assert.equal(await page.locator("input,select,textarea").count(), 0);
    await toggle.focus();
    await page.keyboard.press("Space");
    await page.getByText("接收端在线，暂无待同步文件").waitFor();
    await sync.click();
    await page.getByText("已提交同步请求，等待投递回执。").waitFor();
    online = false;
    await page.getByText("接收端无法连接").waitFor({ timeout: 15000 });
    assert.equal(await sync.isDisabled(), true);
    await toggle.click();
    await page.getByText("已停用此节点的媒体同步。").waitFor();
    assert.equal(sender, true);
    assert.equal(writes.length, 4);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: enable, manual sync, automatic offline detection and disable passed`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}

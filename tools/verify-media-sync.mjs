/** Isolated browser smoke for the real settings panel and generated, validating client. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      createRoot(document.querySelector("#root")).render(<AdminRequestContext.Provider
        value={{baseUrl:location.origin,csrfToken:"fixture"}}>
        <ToastProvider><div className="admin-root" data-surface="admin" data-admin-motion="system">
          <main className="admin-main"><Page/></main>
        </div></ToastProvider>
      </AdminRequestContext.Provider>);`,
  },
  bundle: true,
  platform: "browser",
  outfile: "panel.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "var process = { env: {}, browser: true };" },
  external: ["/content-features/*"],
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
  if (req.url !== "/") return res.writeHead(404).end();
  res.setHeader("Content-Type", "text/html;charset=utf-8");
  res.end(
    '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"><div id="root"></div><script src="/panel.js"></script>',
  );
}).listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
  for (const { width, legacy } of [
    { width: 1280 },
    { width: 390 },
    { width: 390, legacy: true },
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 840 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
    const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
    const id = "node-b";
    const plugin = "core.media-mirror";
    const senderPlugin = "core.media-mirror-sender";
    const receiverPath = `/v1/admin/frontend-nodes/${id}/plugins/${plugin}`;
    const senderPath = `/v1/admin/extensions/backend/${senderPlugin}`;
    const syncPath = `/v1/admin/frontend-nodes/${id}/media-mirror/sync`;
    const buildId = "a".repeat(64);
    const writes = [];
    let receiverEnabled = false,
      sender = false,
      online = true,
      revision = 1,
      siteRevision = 2,
      receiveDirectory = "",
      publicPrefix = null,
      malformed = legacy;
    await page.route("**/v1/admin/**", async (route) => {
      const req = route.request(),
        { pathname, searchParams } = new URL(req.url());
      const reply = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
      if (req.method() === "GET") {
        assert.equal(pathname, "/v1/admin/settings/media-mirror");
        assert.equal(searchParams.get("view"), "configuration");
        if (malformed) return reply({ revision: siteRevision, nodes: null });
        return reply({
          revision: siteRevision,
          source_epoch: epoch,
          sender_available: true,
          sender_enabled: sender,
          delivery_enabled: true,
          ...(legacy
            ? {}
            : {
                sender_settings: {
                  uploads_path: "var/uploads",
                  request_timeout_seconds: 30,
                  max_attempts: 8,
                  batch_size: 40,
                },
              }),
          nodes: [
            {
              node_id: id,
              receiver_enabled: receiverEnabled,
              readiness: receiverEnabled ? "ready" : "disabled",
              policy_revision: revision,
              build: buildId,
              scan_pending: false,
              ...(legacy
                ? {}
                : {
                    paths_configurable: true,
                    receiver_settings: {
                      receive_directory: receiveDirectory,
                      public_prefix: publicPrefix,
                    },
                  }),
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
      writes.push([req.method(), pathname, body]);
      if (pathname === receiverPath) {
        assert.equal(body.expected_revision, revision);
        assert.equal(body.source_epoch, epoch);
        assert.equal(body.expected_build, buildId);
        if (body.options) {
          if (body.options.public_prefix === "/admin")
            return route.fulfill({
              status: 422,
              json: { detail: "Invalid fixture path" },
            });
          receiveDirectory = body.options.receive_directory;
          publicPrefix = body.options.public_prefix ?? null;
        } else receiverEnabled = body.enabled;
        return reply({
          node_id: id,
          source_epoch: epoch,
          revision: ++revision,
          value: {
            media_mirror_public_prefix: publicPrefix,
            plugins: {
              enabled: receiverEnabled ? [plugin] : [],
              services: receiverEnabled ? [plugin] : [],
              options: {
                [plugin]: {
                  receive_directory: receiveDirectory,
                  ...(publicPrefix === null
                    ? {}
                    : { public_prefix: publicPrefix }),
                },
              },
            },
          },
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
      if (pathname === senderPath) {
        assert.equal(body.expected_revision, siteRevision);
        sender = body.enabled;
        return reply({
          nodes: [],
          site_revision: ++siteRevision,
          backend_enabled: sender ? [senderPlugin] : [],
        });
      }
      assert.equal(pathname, syncPath);
      assert.deepEqual(body, {
        source_epoch: epoch,
        expected_revision: revision,
      });
      return reply({ node_id: id, status: "queued", requeued: 0 });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const backend = page.getByRole("region", { name: "后端发送", exact: true });
    const receiver = page.getByRole("region", { name: id, exact: true });
    const senderToggle = backend.getByRole("switch", {
      name: "启用后端发送",
    });
    const receiverToggle = receiver.getByRole("switch", {
      name: `启用媒体同步 · ${id}`,
    });
    const sync = receiver.getByRole("button", { name: "立即同步" });
    const directory = receiver.getByRole("textbox", {
      name: "媒体库数据接收位置",
    });
    const prefix = receiver.getByRole("textbox", { name: "前端资源路径" });
    const mode = receiver.getByRole("combobox", { name: "资源访问方式" });
    const save = receiver.getByRole("button", { name: "保存接收设置" });
    const notices = page.getByRole("region", { name: "通知", exact: true });
    const toast = async (message, role = "status") => {
      await notices
        .getByRole(role)
        .getByText(message, { exact: true })
        .waitFor();
      assert.equal(
        await page.locator("main").getByText(message, { exact: true }).count(),
        0,
      );
    };
    const dismiss = async (message) => {
      await notices
        .getByRole("button", { name: `关闭通知：${message}` })
        .click();
      await notices
        .getByText(message, { exact: true })
        .waitFor({ state: "hidden" });
    };
    const choose = async (name) => {
      await mode.click();
      await page.getByRole("option", { name, exact: true }).click();
    };
    const backendChange = (expected_revision, enabled) => [
      "PATCH",
      senderPath,
      { expected_revision, enabled, include_dependencies: false },
    ];
    const receiverChange = (expected_revision, change) => [
      "PATCH",
      receiverPath,
      {
        source_epoch: epoch,
        expected_revision,
        expected_build: buildId,
        ...change,
      },
    ];
    if (legacy) {
      const error = page.getByRole("alert").filter({
        hasText: "媒体同步接口响应异常，请检查后台是否已更新。",
      });
      await error.waitFor();
      assert.equal(await senderToggle.count(), 0);
      assert.equal(await receiverToggle.count(), 0);
      assert.deepEqual(writes, []);
      malformed = false;
      await Promise.all([
        page.waitForRequest(
          (request) =>
            request.method() === "GET" &&
            new URL(request.url()).pathname ===
              "/v1/admin/settings/media-mirror",
          { timeout: 3000 },
        ),
        page.getByRole("button", { name: "重新检测" }).press("Enter"),
      ]);
      await error.waitFor({ state: "hidden" });
    }
    await receiverToggle.waitFor({ timeout: 10000 }).catch(async (cause) => {
      throw Error(
        `Panel did not load: ${errors.join("; ")} ${await page.locator("body").innerText()}`,
        { cause },
      );
    });
    if (legacy) {
      await backend.getByText("当前后端版本未提供发送配置。").waitFor();
      await receiver.getByText("当前后端版本未提供接收路径设置。").waitFor();
      assert.equal(
        await backend.getByText("原件目录", { exact: true }).count(),
        0,
      );
      assert.equal(await mode.count(), 0);
      assert.equal(await save.count(), 0);
    } else {
      for (const text of [
        "全站 · 部署配置只读",
        "原件目录",
        "var/uploads",
        "请求超时",
        "30 秒",
        "最大尝试次数",
        "8",
        "每批数量",
        "40",
      ])
        await backend.getByText(text, { exact: true }).waitFor();
    }
    assert.equal(await backend.getByRole("textbox").count(), 0);
    assert.equal(await page.getByRole("textbox").count(), legacy ? 0 : 1);
    assert.equal(
      await page.locator('input[type="url"],input[type="password"]').count(),
      0,
    );
    assert.equal(await senderToggle.isChecked(), false);
    assert.equal(await receiverToggle.isChecked(), false);
    assert.equal(await sync.isDisabled(), true);
    await senderToggle.press("Space");
    await toast("已启用后端发送。");
    await backend.getByText("投递任务已就绪").waitFor();
    assert.equal(await receiverToggle.isChecked(), false);
    await receiverToggle.press("Space");
    await toast("已启用，正在检测接收端。");
    await receiver.getByText("接收端在线，暂无待同步文件").waitFor();
    assert.equal(await senderToggle.isChecked(), true);
    await senderToggle.click();
    await toast("已停用后端发送。");
    await receiver.getByText("接收端在线，后端发送未启用").waitFor();
    assert.equal(await receiverToggle.isChecked(), true);
    assert.equal(await sync.isDisabled(), true);
    await senderToggle.press("Space");
    await toast("已启用后端发送。");
    await dismiss("已启用后端发送。");

    if (legacy) {
      await receiver.getByText("接收端在线，暂无待同步文件").waitFor();
      await sync.press("Enter");
      await toast("已提交同步请求，等待投递回执。");
      await receiverToggle.click();
      await toast("已停用此节点的媒体同步。");
      assert.equal(await receiverToggle.isChecked(), false);
      assert.equal(await senderToggle.isChecked(), true);
      assert.deepEqual(writes, [
        backendChange(2, true),
        receiverChange(1, { enabled: true }),
        backendChange(3, false),
        backendChange(4, true),
        ["POST", syncPath, { source_epoch: epoch, expected_revision: 2 }],
        receiverChange(2, { enabled: false }),
      ]);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        `${width}px: malformed response recovery and legacy sender/receiver controls, status and manual sync passed`,
      );
      continue;
    }

    await directory.fill("archive/library");
    await choose("自定义资源路径");
    assert.equal(await page.getByRole("textbox").count(), 2);
    assert.equal(await receiverToggle.isDisabled(), true);
    assert.equal(await sync.isDisabled(), true);
    await save.press("Enter");
    const invalid = "接收目录或前端资源路径无效。";
    await toast(invalid, "alert");
    assert.equal(writes.length, 4);
    await dismiss(invalid);
    await prefix.fill("/admin");
    await save.press("Enter");
    await toast(invalid, "alert");
    assert.equal(await directory.inputValue(), "archive/library");
    assert.equal(await prefix.inputValue(), "/admin");
    assert.equal(await save.isEnabled(), true);
    await prefix.fill("/media-files");
    await save.click();
    await toast("已保存前端接收设置。");
    assert.equal(await directory.inputValue(), "archive/library");
    assert.equal(await prefix.inputValue(), "/media-files");
    assert.equal(await save.isDisabled(), true);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const screenshot = join(tmpdir(), `everunfold-media-sync-${width}.png`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: screenshot,
      fullPage: true,
      animations: "disabled",
    });

    await choose("仅内部接收");
    await save.press("Enter");
    await toast("已保存前端接收设置。");
    assert.equal(await prefix.count(), 0);
    assert.equal(await save.isDisabled(), true);
    await choose("沿用部署配置");
    await save.press("Enter");
    await toast("已保存前端接收设置。");
    assert.equal(await save.isDisabled(), true);
    await receiver.getByText("接收端在线，暂无待同步文件").waitFor();
    await sync.press("Enter");
    await toast("已提交同步请求，等待投递回执。");
    online = false;
    await receiver.getByText("接收端无法连接").waitFor({ timeout: 15000 });
    assert.equal(await notices.getByText("接收端无法连接").count(), 0);
    assert.equal(await sync.isDisabled(), true);
    await receiverToggle.click();
    await toast("已停用此节点的媒体同步。");
    assert.equal(await receiverToggle.isChecked(), false);
    assert.equal(await senderToggle.isChecked(), true);
    await senderToggle.press("Space");
    await toast("已停用后端发送。");
    online = true;
    await receiverToggle.press("Space");
    await toast("已启用，正在检测接收端。");
    await receiver.getByText("接收端在线，暂无待同步文件").waitFor();
    assert.equal(await receiverToggle.isChecked(), true);
    assert.equal(await senderToggle.isChecked(), true);
    assert.equal(sender, true);
    const options = (public_prefix) => ({
      options: {
        receive_directory: "archive/library",
        ...(public_prefix === undefined ? {} : { public_prefix }),
      },
    });
    assert.deepEqual(writes, [
      backendChange(2, true),
      receiverChange(1, { enabled: true }),
      backendChange(3, false),
      backendChange(4, true),
      receiverChange(2, options("/admin")),
      receiverChange(2, options("/media-files")),
      receiverChange(3, options("")),
      receiverChange(4, options()),
      ["POST", syncPath, { source_epoch: epoch, expected_revision: 5 }],
      receiverChange(5, { enabled: false }),
      backendChange(5, false),
      receiverChange(6, { enabled: true }),
      backendChange(6, true),
    ]);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: backend settings, receiver paths, validation toast, manual sync and automatic offline detection passed (${screenshot})`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}

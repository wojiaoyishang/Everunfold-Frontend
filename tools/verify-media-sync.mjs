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
    contents: `import {useEffect, useState} from "react";
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {ManagedNodeProvider} from "./src/core/admin/managed-node";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {AdminPluginRuntimeContext} from "./src/core/plugins/runtime/context";
      import receiverComponents from "./src/plugins/media-mirror-receiver/components";
      import Page from "./src/app/(management)/admin/settings/media-mirror/page";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      function Fixture() {
        const [receiverRegistered, setReceiverRegistered] = useState(false);
        useEffect(() => {
          const register = () => setReceiverRegistered(true);
          window.addEventListener("fixture:register-receiver", register);
          return () => window.removeEventListener("fixture:register-receiver", register);
        }, []);
        const pluginId = "core.media-mirror";
        const runtime = {
          catalog:null, loading:false, backendPlugins:null,
          fieldHooks:[], workspaceCards:[], adminMenuGroups:[],
          adminPages:receiverRegistered
            ? [{id:"settings",pluginId,component:pluginId+".settings",permission:"settings:media-mirror",label:"媒体镜像接收"}]
            : [],
          components:receiverRegistered ? new Map([[pluginId,receiverComponents]]) : new Map(),
        };
        return <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={{id:"fixture",role:"admin",must_change_password:false}}>
            <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
              <ManagedNodeProvider local="node-b" storageKey="fixture" preferences={defaultAdminPreferences}>
                <AdminPluginRuntimeContext.Provider value={runtime}>
                  <ToastProvider><div className="admin-root" data-surface="admin" data-admin-motion="system">
                    <main className="admin-main"><Page/></main>
                  </div></ToastProvider>
                </AdminPluginRuntimeContext.Provider>
              </ManagedNodeProvider>
            </AdminRequestContext.Provider>
          </AdminAccountContext.Provider>
        </AppRouterContext.Provider>;
      }
      createRoot(document.querySelector("#root")).render(<Fixture/>);`,
  },
  bundle: true,
  platform: "browser",
  outfile: "panel.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "var process = { env: {}, browser: true };" },
  alias: {
    "@everunfold/plugin-sdk/client": join(
      process.cwd(),
      "src/sdk/site-settings.tsx",
    ),
  },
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
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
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
    const fullSyncPath = `/v1/admin/frontend-nodes/${id}/media-mirror/full-sync`;
    const progressPath = `/v1/admin/frontend-nodes/${id}/media-mirror/progress`;
    const buildId = "a".repeat(64);
    const defaultDirectory = "D:\\fixture\\media-mirror\\node-b\\uploads";
    const writes = [];
    let receiverEnabled = true,
      sender = false,
      online = true,
      taskReady = true,
      revision = 1,
      siteRevision = 2,
      receiveDirectory = "",
      publicPrefix = null,
      malformed = legacy || width === 1280;
    let fullProgress = null;
    await page.route("**/v1/admin/**", async (route) => {
      const req = route.request(),
        { pathname, searchParams } = new URL(req.url());
      const reply = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
      if (req.method() === "GET") {
        if (pathname === "/v1/admin/frontend-nodes/presence")
          return reply([
            {
              node_id: id,
              base_url: "",
              state: "online",
              checked_at: "2026-11-30T00:00:00Z",
              reported_at: null,
            },
          ]);
        if (legacy && pathname === progressPath)
          return route.fulfill({ status: 404, json: { detail: "Not Found" } });
        assert.equal(
          pathname,
          legacy ? "/v1/admin/settings/media-mirror" : progressPath,
        );
        assert.equal(searchParams.get("view"), legacy ? "configuration" : null);
        if (malformed) return reply({ revision: siteRevision, nodes: null });
        return reply({
          revision: siteRevision,
          source_epoch: epoch,
          sender_available: true,
          sender_enabled: sender,
          delivery_enabled: taskReady,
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
                    default_receive_directory: online ? defaultDirectory : null,
                    effective_receive_directory: !online
                      ? null
                      : receiveDirectory
                        ? `${defaultDirectory}.locations\\${receiveDirectory.replaceAll("/", "\\")}\\.objects`
                        : defaultDirectory,
                    full_sync: fullProgress,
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
      if (pathname === fullSyncPath) {
        assert.equal(req.method(), "POST");
        assert.equal(body.source_epoch, epoch);
        assert.equal(body.expected_revision, revision);
        assert.match(body.request_id, /^[a-f0-9-]{36}$/);
        fullProgress = {
          id: body.request_id,
          status: "running",
          total: 8,
          queued: 5,
          confirmed: 2,
          failed: 0,
          skipped: 0,
          pending: 3,
          errors: {},
          started_at: "2026-11-30T01:00:00Z",
          finished_at: null,
        };
        return reply({ node_id: id, created: true, progress: fullProgress });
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
    const fullSync = receiver.getByRole("button", {
      name: "全量同步",
      exact: true,
    });
    const receiverSection = page.getByRole("region", {
      name: "前端接收",
      exact: true,
    });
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
    if (malformed) {
      const error = page.getByRole("alert").filter({
        hasText: "媒体同步接口响应异常，请检查后台是否已更新。",
      });
      await error.waitFor().catch(async (cause) => {
        throw Error(
          `Invalid response not shown: ${errors.join("; ")} ${await page.locator("body").innerText()}`,
          { cause },
        );
      });
      assert.equal(await senderToggle.count(), 0);
      assert.equal(await receiverToggle.count(), 0);
      assert.deepEqual(writes, []);
      malformed = false;
      await Promise.all([
        page.waitForRequest(
          (request) =>
            request.method() === "GET" &&
            new URL(request.url()).pathname ===
              (legacy ? "/v1/admin/settings/media-mirror" : progressPath),
          { timeout: 3000 },
        ),
        page.getByRole("button", { name: "重新检测" }).press("Enter"),
      ]);
      await error.waitFor({ state: "hidden" });
    }
    await senderToggle.waitFor();
    assert.equal(await receiverSection.count(), 0);
    await page.evaluate(() =>
      window.dispatchEvent(new Event("fixture:register-receiver")),
    );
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
      assert.equal(await fullSync.isDisabled(), true);
      assert.equal(await page.getByRole("progressbar").count(), 0);
      assert.equal(
        await receiver.getByText("默认接收目录", { exact: true }).count(),
        0,
      );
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
      await receiver.getByText(defaultDirectory, { exact: true }).waitFor();
      assert.equal(await directory.inputValue(), "");
      assert.equal(await fullSync.isDisabled(), true);
    }
    assert.equal(await backend.getByRole("textbox").count(), 0);
    assert.equal(await page.getByRole("textbox").count(), legacy ? 0 : 1);
    assert.equal(
      await page.locator('input[type="url"],input[type="password"]').count(),
      0,
    );
    assert.equal(await senderToggle.isChecked(), false);
    assert.equal(await receiverToggle.isChecked(), true);
    assert.equal(await sync.isDisabled(), true);
    await senderToggle.press("Space");
    await toast("已启用后端发送。");
    await backend.getByText("投递任务已就绪").waitFor();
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
      await receiverSection.waitFor({ state: "detached" });
      assert.equal(await senderToggle.isChecked(), true);
      assert.deepEqual(writes, [
        backendChange(2, true),
        backendChange(3, false),
        backendChange(4, true),
        ["POST", syncPath, { source_epoch: epoch, expected_revision: 1 }],
        receiverChange(1, { enabled: false }),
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
    assert.equal(writes.length, 3);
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
    await receiver
      .getByText(`${defaultDirectory}.locations\\archive\\library\\.objects`, {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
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
    const uploadProgress = backend.getByRole("progressbar", {
      name: "已加入发送队列",
    });
    const receiveProgress = receiver.getByRole("progressbar", {
      name: "已确认接收",
    });
    assert.equal(await uploadProgress.count(), 0);
    assert.equal(await receiveProgress.count(), 0);
    const confirmation = page.getByRole("alertdialog", {
      name: `全量同步到 ${id}？`,
    });
    const writesBeforeConfirmation = writes.length;
    await fullSync.press("Enter");
    await confirmation.waitFor();
    await confirmation
      .getByText(
        "将把后端媒体库中的文件重新投递到此节点，包括已确认接收的文件。",
      )
      .waitFor();
    await confirmation
      .getByRole("button", { name: "取消", exact: true })
      .and(page.locator(":focus"))
      .waitFor();
    await page.keyboard.press("Escape");
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(writes.length, writesBeforeConfirmation);
    await fullSync.press("Enter");
    await confirmation
      .getByRole("button", { name: "开始全量同步" })
      .press("Enter");
    await toast("已提交全量同步请求。");
    await confirmation.waitFor({ state: "hidden" });
    await uploadProgress
      .and(page.locator('progress[max="8"][value="5"]'))
      .waitFor();
    await receiveProgress
      .and(page.locator('progress[max="8"][value="2"]'))
      .waitFor();
    assert.equal(await fullSync.isDisabled(), true);
    assert.equal(await sync.isEnabled(), true);
    await receiver.getByText("同步中", { exact: true }).waitFor();
    for (const action of [save, sync, fullSync]) {
      const { label, fits } = await action.evaluate((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const content = range.getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        return {
          label: button.textContent,
          fits: content.left >= bounds.left && content.right <= bounds.right,
        };
      });
      assert.equal(
        fits,
        true,
        `${width}px: ${label} must fit inside its button`,
      );
    }
    assert.equal(
      (await sync.boundingBox()).y,
      (await fullSync.boundingBox()).y,
    );
    await dismiss("已提交全量同步请求。");
    const screenshot = join(tmpdir(), `everunfold-media-sync-${width}.png`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: screenshot,
      fullPage: true,
      animations: "disabled",
    });
    taskReady = false;
    await receiver.getByText("等待后端发送就绪", { exact: true }).waitFor();
    assert.equal(await sync.isDisabled(), true);
    assert.equal(await uploadProgress.getAttribute("value"), "5");
    assert.equal(await receiveProgress.getAttribute("value"), "2");
    taskReady = true;
    online = false;
    await receiver.getByText("等待前端接收就绪", { exact: true }).waitFor();
    await receiver.getByText("接收端无法连接").waitFor();
    assert.equal(await notices.getByText("接收端无法连接").count(), 0);
    assert.equal(await sync.isDisabled(), true);
    assert.equal(await fullSync.isDisabled(), true);
    assert.equal(await uploadProgress.getAttribute("value"), "5");
    assert.equal(await receiveProgress.getAttribute("value"), "2");
    online = true;
    const fullId = fullProgress.id;
    fullProgress = {
      ...fullProgress,
      status: "completed",
      queued: 8,
      confirmed: 8,
      pending: 0,
      finished_at: "2026-11-30T01:00:03Z",
    };
    await receiver.getByText("全量同步已完成", { exact: true }).waitFor();
    assert.equal(await uploadProgress.getAttribute("value"), "8");
    assert.equal(await receiveProgress.getAttribute("value"), "8");
    assert.equal(await fullSync.isEnabled(), true);
    await receiverToggle.click();
    await toast("已停用此节点的媒体同步。");
    await receiverSection.waitFor({ state: "detached" });
    assert.equal(await senderToggle.isChecked(), true);
    await senderToggle.press("Space");
    await toast("已停用后端发送。");
    assert.equal(await receiverSection.count(), 0);
    assert.equal(await senderToggle.isChecked(), false);
    assert.equal(sender, false);
    const options = (public_prefix) => ({
      options: {
        receive_directory: "archive/library",
        ...(public_prefix === undefined ? {} : { public_prefix }),
      },
    });
    assert.deepEqual(writes, [
      backendChange(2, true),
      backendChange(3, false),
      backendChange(4, true),
      receiverChange(1, options("/admin")),
      receiverChange(1, options("/media-files")),
      receiverChange(2, options("")),
      receiverChange(3, options()),
      ["POST", syncPath, { source_epoch: epoch, expected_revision: 4 }],
      [
        "POST",
        fullSyncPath,
        { source_epoch: epoch, expected_revision: 4, request_id: fullId },
      ],
      receiverChange(4, { enabled: false }),
      backendChange(5, false),
    ]);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: plugin-owned receiver, runtime paths, distinct full-sync progress, retry and offline detection passed (${screenshot})`,
    );
  }
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}

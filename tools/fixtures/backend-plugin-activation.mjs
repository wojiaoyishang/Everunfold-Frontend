import assert from "node:assert/strict";

export async function verifyBackendPluginActivation(browser, origin) {
  const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
  const backend = {
    id: "test.cloud",
    title: "Cloud service",
    version: "1.0.0",
    build: "b".repeat(64),
  };
  const companion = {
    id: "test.receiver",
    title: "Cloud receiver",
    version: "1.0.0",
    build: "a".repeat(64),
    management: { companion: backend.id },
  };
  const nodeIds = ["web-remote", "web-main"];
  const sampledAt = "2026-12-02T00:00:00Z";
  const instance = (role, state, id) => ({
    role,
    state,
    id,
    host: "fixture",
    pid: 1,
    started_at: 1,
    heartbeat: 2,
  });

  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
    });
    try {
      let enabled = false,
        revision = 1,
        readyNodes = 1,
        apiReady = false,
        telemetry = false,
        usageReads = 0;
      const writes = [];
      const save = Promise.withResolvers();
      const catalog = () => ({
        backend_in_sync: true,
        backend_enabled: enabled ? [backend.id] : [],
        backend_plugins: [backend],
        site_revision: revision,
        nodes: nodeIds.map((node_id) => ({
          node_id,
          enabled: true,
          source_epoch: epoch,
          revision: 1,
          reported_at: null,
          policy: { enabled: [], services: [] },
          inventory: {
            pages: { pages: [] },
            plugins: [companion],
            management: {
              source_epoch: epoch,
              server_allowed: [],
              expected_workers: 5,
              workers: [],
            },
          },
        })),
      });
      await page.route("**/v1/admin/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const reply = (data) =>
          route.fulfill({
            json: { success: true, code: 200, msg: "ok", data },
          });
        if (path.endsWith("/presence"))
          return reply(
            nodeIds.map((node_id) => ({
              node_id,
              base_url: "",
              state: "online",
              checked_at: sampledAt,
              reported_at: null,
            })),
          );
        if (path === "/v1/admin/extensions") return reply(catalog());
        if (path === "/v1/admin/extensions/backend/" + backend.id) {
          const body = request.postDataJSON();
          assert.equal(request.method(), "PATCH");
          assert.equal(request.headers()["x-csrf-token"], "fixture");
          assert.deepEqual(body, {
            expected_revision: revision,
            enabled: !enabled,
            include_dependencies: !enabled,
          });
          writes.push(body.enabled);
          if (body.enabled) await save.promise;
          enabled = body.enabled;
          revision++;
          return reply(catalog());
        }
        if (path === "/v1/admin/extensions/usage") {
          usageReads++;
          assert.deepEqual(request.postDataJSON(), {
            plugin_ids: [backend.id],
          });
          return reply({
            scanned_at: sampledAt,
            plugins: [
              {
                plugin_id: backend.id,
                title: backend.title,
                registered: true,
                published_contents: 3,
              },
            ],
          });
        }
        if (path === "/v1/admin/extensions/active-contributions")
          return reply({
            frontend_routes: {},
            backend: apiReady
              ? { [backend.id]: { routes: 0, shortcodes: 0 } }
              : {},
          });
        if (path === "/v1/admin/runtime") {
          if (!telemetry)
            return route.fulfill({ status: 503, json: { code: 503 } });
          return reply({
            sampled_at: sampledAt,
            telemetry_available: true,
            runs: [],
            plans: [
              {
                id: "test.cloud.task",
                title: "Task",
                plugin: backend.id,
                kind: "periodic",
                enabled: true,
                available: true,
                interval: 30,
                manual: true,
                next_at: null,
              },
            ],
            instances: [
              instance("worker", "online", "worker-a"),
              instance("worker", "stale", "worker-b"),
              instance("scheduler", "online", "scheduler"),
            ],
          });
        }
        if (path === "/v1/admin/settings")
          return reply({
            source_epoch: epoch,
            revision,
            value: {
              site: {
                name: "Fixture",
                description: "",
                author: "Fixture",
                navigation: [],
              },
              theme: {},
              extensions: { enabled_plugins: enabled ? [backend.id] : [] },
            },
            delivery: nodeIds.map((node_id, index) => ({
              node_id,
              enabled: true,
              desired_revision: revision,
              applied_revision: index < readyNodes ? revision : revision - 1,
              status: index < readyNodes ? "applied" : "pending",
              applied_at: null,
              error: null,
            })),
          });
        throw Error("Unexpected backend activation request: " + path);
      });
      await page.goto(origin);
      const button = page.getByRole("button", {
        name: "后端全站 · " + backend.title,
      });
      const scope = page.getByRole("button", {
        name: "启用范围 · " + companion.title,
      });
      await button.waitFor();
      const box = await button.boundingBox(),
        menu = await scope.boundingBox();
      assert.ok(
        box &&
          menu &&
          box.x + box.width <= menu.x + 1 &&
          Math.abs(box.y - menu.y) < 2,
        "the backend toggle precedes the frontend scope button on the same line",
      );
      assert.equal(await button.getAttribute("aria-pressed"), "false");
      await scope.click();
      assert.equal(
        await page.getByRole("switch").count(),
        2,
        "only the two frontend nodes appear inside the scope panel",
      );
      await scope.click();
      await button.press("Enter");
      const dialog = page.getByRole("dialog", {
        name: "启用 " + backend.title,
      });
      await dialog.getByText("正在保存插件设置…").waitFor();
      assert.equal(await page.getByRole("alertdialog").count(), 0);
      assert.equal(
        await dialog.getByText(/已应用页面|已发布内容|个路由|注册内容/).count(),
        0,
      );
      assert.equal(usageReads, 0);
      save.resolve();
      await dialog.getByText("1/2 节点已应用").waitFor();
      await dialog.getByText("等待插件加载").waitFor();
      await dialog.getByText("心跳数据暂不可用").waitFor();
      assert.equal(
        await dialog.getByText("前端 Worker", { exact: true }).count(),
        0,
      );
      assert.deepEqual(writes, [true]);
      readyNodes = 2;
      apiReady = true;
      telemetry = true;
      await dialog.getByText("2/2 节点已应用").waitFor();
      await dialog.getByText("插件已加载", { exact: true }).waitFor();
      await dialog.getByText("后台调度器").waitFor();
      assert.equal(
        await dialog
          .locator("dd")
          .filter({ hasText: /^1 个进程在线/ })
          .count(),
        2,
        "stale or frontend workers must not inflate backend ready worker count",
      );
      assert.ok(
        await dialog.evaluate(
          (el) =>
            el.scrollWidth === el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
      );
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await button.and(page.locator(":focus")).waitFor();
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      await button.press("Enter");
      const confirmation = page.getByRole("alertdialog", {
        name: "停用 " + backend.title,
      });
      await confirmation.getByText(/已发布内容 3/).waitFor();
      assert.equal(usageReads, 1);
      assert.deepEqual(writes, [true]);
      await confirmation.getByRole("button", { name: "取消" }).click();
      await confirmation.waitFor({ state: "hidden" });
      assert.deepEqual(
        writes,
        [true],
        "cancelling the impact confirmation preserves the active backend service",
      );
      await button.click();
      await confirmation.getByRole("button", { name: "确认" }).click();
      await confirmation.waitFor({ state: "hidden" });
      assert.deepEqual(writes, [true, false]);
      await button.and(page.locator('[aria-pressed="false"]')).waitFor();
    } finally {
      await page.close();
    }
  }
}

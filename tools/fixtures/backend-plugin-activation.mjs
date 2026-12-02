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
    id: backend.id,
    title: "Cloud receiver",
    version: "1.0.0",
    build: "a".repeat(64),
    management: { companion: backend.id },
  };
  const independent = {
    ...companion,
    id: "test.helper",
    title: "Cloud helper",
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

  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(10_000);
    try {
      let enabled = false,
        frontendEnabled = false,
        frontendRevision = 1,
        helperEnabled = false,
        otherNodeDisabled = false,
        revision = 1,
        usageReads = 0,
        readyNodes = 1,
        apiReady = false,
        telemetry = false;
      const reports = [];
      const writes = [];
      const frontendWrites = [];
      const frontendNode = nodeIds[0];
      const save = Promise.withResolvers();
      const activePackages = (id) =>
        id === frontendNode
          ? [
              ...(frontendEnabled ? [companion.id] : []),
              ...(helperEnabled ? [independent.id] : []),
            ]
          : otherNodeDisabled
            ? [independent.id]
            : [];
      const catalog = () => ({
        backend_in_sync: true,
        backend_enabled: enabled ? [backend.id] : [],
        backend_plugins: [backend],
        site_revision: revision,
        nodes: nodeIds.map((node_id) => ({
          node_id,
          enabled: node_id === frontendNode || !otherNodeDisabled,
          source_epoch: epoch,
          revision: node_id === frontendNode ? frontendRevision : 1,
          reported_at: null,
          policy: {
            enabled: activePackages(node_id),
            services: [],
          },
          inventory: {
            pages: { pages: [] },
            plugins: [companion, independent],
            management: {
              source_epoch: epoch,
              server_allowed: [],
              expected_workers: 5,
              workers: [
                {
                  count: 5,
                  revision: node_id === frontendNode ? frontendRevision : 1,
                  enabled: activePackages(node_id),
                  services: [],
                  builds: {
                    [companion.id]: companion.build,
                    [independent.id]: independent.build,
                  },
                },
              ],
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
        if (
          path ===
          `/v1/admin/frontend-nodes/${frontendNode}/plugins/${companion.id}`
        ) {
          const body = request.postDataJSON();
          assert.equal(request.method(), "PATCH");
          assert.deepEqual(body, {
            source_epoch: epoch,
            expected_revision: frontendRevision,
            expected_build: companion.build,
            enabled: false,
          });
          frontendWrites.push(body.enabled);
          frontendEnabled = false;
          frontendRevision++;
          const updated = catalog().nodes.find(
            (n) => n.node_id === frontendNode,
          );
          return reply({
            node_id: frontendNode,
            source_epoch: epoch,
            revision: frontendRevision,
            value: { plugins: updated.policy },
            delivery: {
              node_id: frontendNode,
              enabled: true,
              desired_revision: frontendRevision,
              applied_revision: frontendRevision,
              status: "applied",
              applied_at: sampledAt,
              error: null,
            },
          });
        }
        if (path === "/v1/admin/extensions/usage") {
          usageReads++;
          return route.fulfill({ status: 503 });
        }
        reports.push(path);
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
      if (width === 1280) await page.clock.install();
      await page.goto(origin);
      const button = page.getByRole("switch", {
        name: "后端全站 · " + backend.title,
      });
      const scope = page.getByRole("button", {
        name: "启用范围 · " + companion.title,
      });
      const noCounts =
        /注册内容|已应用页面|已发布内容|定时内容|验证码引用|运行任务|工作进程|Worker/u;
      await scope.waitFor();
      assert.match(await scope.innerText(), /后端/u);
      assert.match(await scope.innerText(), /0\s*\/\s*2/u);
      assert.equal(await scope.locator("button, [role=switch]").count(), 0);
      assert.equal(await scope.locator("[data-tone]").count(), 2);
      assert.match(
        await scope.getAttribute("aria-description"),
        /后端未启用.*前端/u,
      );
      assert.doesNotMatch(await scope.innerText(), /后端已启用|后端未启用/u);
      assert.equal(await button.count(), 0);
      await scope.press("Enter");
      assert.equal(await scope.getAttribute("aria-expanded"), "true");
      await button.and(page.locator('[aria-checked="false"]')).waitFor();
      assert.equal(await page.getByRole("switch").count(), 5);
      for (const control of [
        scope,
        button,
        page.getByRole("switch", {
          name: companion.title + " · " + frontendNode,
        }),
      ]) {
        const box = await control.boundingBox();
        assert.ok(
          box && box.x >= 0 && box.x + box.width <= width + 1,
          `scope controls fit ${width}px`,
        );
      }
      await scope.press("Space");
      assert.equal(await button.count(), 0);
      await scope.press("Enter");
      const frontend = page.getByRole("switch", {
        name: companion.title + " · " + frontendNode,
      });
      const helper = page.getByRole("switch", {
        name: independent.title + " · " + frontendNode,
      });
      await helper.press("Enter");
      const enableHelper = page.getByRole("alertdialog", {
        name: "启用 " + independent.title,
      });
      await enableHelper
        .getByRole("button", { name: "启用", exact: true })
        .and(page.locator(":enabled"))
        .waitFor();
      await enableHelper.getByRole("button", { name: "取消" }).click();
      await enableHelper.waitFor({ state: "hidden" });
      await frontend.press("Enter");
      const requiresBackend = page.getByRole("alertdialog");
      await requiresBackend
        .getByRole("button", { name: "查看后端", exact: true })
        .press("Enter");
      await requiresBackend.waitFor({ state: "hidden" });
      await button.and(page.locator(":focus")).waitFor();
      assert.deepEqual(writes, []);
      await button.press("Enter");
      const activation = page.getByRole("alertdialog", {
        name: "启用 " + backend.title,
      });
      const confirmEnable = activation.getByRole("button", {
        name: "启用",
        exact: true,
      });
      await confirmEnable.and(page.locator(":enabled")).waitFor();
      assert.match(await activation.innerText(), /后端全站/);
      const dialogBox = await activation.boundingBox();
      assert.ok(
        dialogBox &&
          dialogBox.x >= 0 &&
          dialogBox.x + dialogBox.width <= width + 1,
        `confirmation fits ${width}px`,
      );
      assert.doesNotMatch(await activation.innerText(), noCounts);
      assert.equal(usageReads, 0);
      assert.deepEqual(writes, []);
      await page.keyboard.press("Escape");
      await activation.waitFor({ state: "hidden" });
      await button.and(page.locator(":focus")).waitFor();
      assert.deepEqual(writes, []);
      await button.press("Enter");
      await confirmEnable.click();
      await activation.waitFor({ state: "hidden" });
      const toast = page.getByRole("region", { name: "通知" });
      await toast.getByText("正在保存插件设置…").waitFor();
      assert.equal(await page.locator("dialog[open]").count(), 0);
      assert.equal(usageReads, 0);
      assert.deepEqual(
        reports,
        [],
        "the confirmation and pending save do not fetch runtime metrics",
      );
      save.resolve();
      await button.and(page.locator('[aria-checked="true"]:enabled')).waitFor();
      await toast.getByText("后端全站 设置已保存").waitFor();
      await toast.getByText(/等待插件加载.*1\/2 节点已应用/u).waitFor();
      readyNodes = 2;
      telemetry = true;
      apiReady = true;
      await toast
        .getByText(/插件已加载.*2\/2 节点已应用.*1 个进程在线/u)
        .waitFor();
      assert.equal(await page.locator("dialog[open]").count(), 0);
      assert.deepEqual(writes, [true]);
      frontendEnabled = true;
      helperEnabled = true;
      otherNodeDisabled = true;
      frontendRevision++;
      await page.getByRole("button", { name: "刷新", exact: true }).click();
      await frontend.and(page.locator('[aria-checked="true"]')).waitFor();
      assert.match(await scope.innerText(), /1\s*\/\s*2/u);
      const disabledDot = scope.locator(`[title^="${nodeIds[1]}"][data-tone]`);
      assert.equal(await disabledDot.getAttribute("data-tone"), "muted");
      assert.match(await disabledDot.getAttribute("title"), /节点已停用/u);
      await button.press("Enter");
      const blocked = page.getByRole("alertdialog", {
        name: "暂时无法停用 " + backend.title,
      });
      const review = blocked.getByRole("button", { name: "查看前端节点" });
      await review.waitFor();
      assert.match(await blocked.innerText(), new RegExp(frontendNode));
      assert.doesNotMatch(await blocked.innerText(), noCounts);
      assert.deepEqual(writes, [true]);
      assert.deepEqual(frontendWrites, []);
      if (width === 1280) {
        // Another administrator resolves the dependency while this read-only dialog is open.
        frontendEnabled = false;
        helperEnabled = false;
        frontendRevision++;
        const refreshed = page.waitForResponse("**/v1/admin/extensions");
        await page.clock.fastForward(10_100);
        await refreshed;
        await page
          .locator(
            `[data-scope-node="${frontendNode}"][data-scope-plugin="${companion.id}"] [aria-checked="false"]`,
          )
          .waitFor();
        assert.equal(
          await blocked
            .getByRole("button", { name: "停用", exact: true })
            .count(),
          0,
        );
      }
      await review.press("Enter");
      await blocked.waitFor({ state: "hidden" });
      assert.equal(await scope.getAttribute("aria-expanded"), "true");
      await frontend.and(page.locator(":focus")).waitFor();
      assert.deepEqual(writes, [true]);
      if (width === 1280) {
        frontendEnabled = true;
        helperEnabled = true;
        frontendRevision++;
        await page.getByRole("button", { name: "刷新", exact: true }).click();
        await frontend.and(page.locator('[aria-checked="true"]')).waitFor();
      }
      await frontend.press("Enter");
      const disableFrontend = page.getByRole("alertdialog", {
        name: "停用 " + companion.title,
      });
      const disable = disableFrontend.getByRole("button", {
        name: "停用",
        exact: true,
      });
      await disable.and(page.locator(":enabled")).waitFor();
      assert.doesNotMatch(await disableFrontend.innerText(), noCounts);
      await disableFrontend.getByRole("button", { name: "取消" }).click();
      await disableFrontend.waitFor({ state: "hidden" });
      await frontend.and(page.locator(":focus")).waitFor();
      assert.deepEqual(frontendWrites, []);
      await frontend.press("Enter");
      await disable.click();
      await disableFrontend.waitFor({ state: "hidden" });
      await frontend
        .and(page.locator('[aria-checked="false"]:enabled'))
        .waitFor();
      assert.deepEqual(frontendWrites, [false]);
      await button.press("Enter");
      const confirmation = page.getByRole("alertdialog", {
        name: "停用 " + backend.title,
      });
      const disableBackend = confirmation.getByRole("button", {
        name: "停用",
        exact: true,
      });
      await disableBackend.and(page.locator(":enabled")).waitFor();
      assert.doesNotMatch(await confirmation.innerText(), noCounts);
      await confirmation.getByRole("button", { name: "取消" }).click();
      await confirmation.waitFor({ state: "hidden" });
      await button.and(page.locator(":focus")).waitFor();
      assert.deepEqual(writes, [true]);
      await button.press("Enter");
      await disableBackend.click();
      await confirmation.waitFor({ state: "hidden" });
      await button.and(page.locator('[aria-checked="false"]')).waitFor();
      assert.deepEqual(writes, [true, false]);
      assert.equal(
        usageReads,
        0,
        "neither confirmation depends on content usage",
      );
    } finally {
      await page.close();
    }
  }
}

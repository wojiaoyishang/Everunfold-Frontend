/** Isolated browser smoke for revision-bound plugin activation and its progress notice. */
import assert from "node:assert/strict";
import { verifyBackendPluginActivation } from "./fixtures/backend-plugin-activation.mjs";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {ManagedNodeProvider} from "./src/core/admin/managed-node";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {PluginsSettingsPage} from "./src/themes/argon/admin/settings/plugins";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      window.refreshes = 0;
      window.navigationClicks = 0;
      window.addEventListener("everunfold:workspace-updated", () => window.refreshes++);
      createRoot(document.querySelector("#root")).render(
        <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={{id:"fixture",role:"admin"}}>
            <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
              <ManagedNodeProvider local={new URLSearchParams(location.search).get("local") ?? "web-remote"} storageKey="fixture" preferences={defaultAdminPreferences}>
                <ToastProvider>
                  <div className="admin-root" data-surface="admin" data-admin-motion="system">
                    <a href="/fixture-other" onClick={() => window.navigationClicks++}>其他管理页</a>
                    <PluginsSettingsPage />
                  </div>
                </ToastProvider>
              </ManagedNodeProvider>
            </AdminRequestContext.Provider>
          </AdminAccountContext.Provider>
        </AppRouterContext.Provider>);`);
try {
  await verifyBackendPluginActivation(browser, origin);
  for (const [scenario, width] of [
    ["single", 1280],
    ["bulk", 390],
    ["all frontends", 390],
    ["partial failure", 1280],
    ["pending confirmation", 320],
  ]) {
    const single = scenario === "single" || scenario === "pending confirmation";
    const all = scenario === "all frontends";
    const reducedMotion = width < 400 ? "reduce" : "no-preference";
    const height = 840;
    const page = await browser.newPage({
      viewport: { width, height },
      reducedMotion,
    });
    if (scenario === "single" || scenario === "pending confirmation")
      await page.clock.install();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const nodeId = "web-remote";
    const localNode = all ? "web-main" : nodeId;
    const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
    const plugins = [
      {
        id: "test.gallery",
        title: "Gallery",
        shortcodes: ["test:gallery"],
        components: ["gallery.viewer"],
        version: "1.0.0",
        build: "a".repeat(64),
      },
      {
        id: "test.search",
        title: "Search",
        version: "1.0.0",
        build: "b".repeat(64),
      },
    ];
    const ids = (all ? plugins.slice(0, 1) : plugins).map(({ id }) => id);
    const enabled = [];
    const writes = [];
    const themeReads = new Set();
    const save = Promise.withResolvers();
    const delayedReport = Promise.withResolvers();
    const refresh = Promise.withResolvers();
    let reportedReady = false;
    let contributionReads = 0;
    const totalWorkers = 2;
    let revision = 1,
      readyWorkers = 0;
    const policy = () => ({ enabled, services: [], options: {} });

    await page.route("**/v1/admin/**", async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const reply = (data) =>
        route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
      if (path.endsWith("/presence"))
        return reply(
          [...new Set([localNode, nodeId])].map((id) => ({
            node_id: id,
            base_url: "",
            state: "online",
            checked_at: "2026-11-30T00:00:00Z",
            reported_at: null,
          })),
        );
      if (path === "/v1/admin/extensions/active-contributions") {
        contributionReads++;
        if (scenario === "single" && contributionReads === 2)
          await delayedReport.promise;
        return reply({
          backend: { "test.cloud": { routes: 4, shortcodes: 2 } },
          frontend_routes: {},
        });
      }
      if (path === "/v1/admin/extensions") {
        if (all && readyWorkers === totalWorkers) {
          if (reportedReady) await refresh.promise;
          reportedReady = true;
        }
        const workers = [];
        if (readyWorkers > 0)
          workers.push({
            count: readyWorkers,
            revision,
            enabled,
            services: [],
            builds: Object.fromEntries(
              plugins
                .filter(({ id }) => enabled.includes(id))
                .map(({ id, build }) => [id, build]),
            ),
          });
        if (readyWorkers < totalWorkers)
          workers.push({
            count: totalWorkers - readyWorkers,
            revision: 1,
            enabled: [],
            services: [],
            builds: {},
          });
        const target = {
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
              ...(all
                ? [{ id: "paper", title: "Paper", parent: "argon" }]
                : []),
            ],
            plugins,
            management: {
              source_epoch: epoch,
              expected_workers: totalWorkers,
              server_allowed: [],
              workers,
            },
          },
        };
        const nodes = all
          ? [
              {
                ...target,
                node_id: localNode,
                policy: { ...policy(), enabled: ids },
                inventory: {
                  ...target.inventory,
                  management: {
                    ...target.inventory.management,
                    workers: [
                      {
                        count: totalWorkers,
                        revision,
                        enabled: ids,
                        services: [],
                        builds: { [ids[0]]: plugins[0].build },
                      },
                    ],
                  },
                },
              },
              target,
            ]
          : [target];
        return reply({
          backend_in_sync: true,
          backend_enabled: ["test.cloud"],
          backend_plugins: [
            {
              id: "test.cloud",
              title: "Cloud",
              version: "1.0.0",
              build: "c".repeat(64),
              shortcodes: ["old"],
            },
          ],
          site_revision: 2,
          nodes,
        });
      }
      assert.equal(req.headers()["x-csrf-token"], "fixture");
      assert.ok(
        !path.endsWith("/usage"),
        "activation must not scan content usage",
      );
      assert.equal(req.method(), "PATCH");
      const plugin = plugins.find(({ id }) => path.endsWith("/plugins/" + id));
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
      if (writes.length === 1) await save.promise;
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
    await page.route("**/fixture-other", (route) =>
      route.fulfill({ body: "Other fixture page" }),
    );
    await page.route("**/__plugins/node-catalog?*", (route) => {
      const requested = new URL(route.request().url()).searchParams.get(
        "__ew_node",
      );
      assert.ok(requested === nodeId || requested === localNode);
      themeReads.add(requested);
      return route.fulfill({
        headers: { "x-everunfold-admin-node": requested },
        json: {
          protocol: "plugin-catalog-2",
          revision: "theme-fixture",
          theme: all && requested === nodeId ? "paper" : "argon",
        },
      });
    });
    const url = origin + "/?local=" + localNode;
    await page.goto(url);
    const details = page.getByRole("dialog");
    async function openDetails(title) {
      if (width < 540) {
        const menuName = "更多操作 · " + title;
        await page.getByRole("button", { name: menuName, exact: true }).click();
        await details
          .filter({
            has: page.getByRole("button", { name: "详情", exact: true }),
          })
          .getByRole("button", { name: "详情", exact: true })
          .click();
      } else {
        await page.getByRole("button", { name: "查看详情 · " + title }).click();
      }
      await details.getByRole("button", { name: "关闭插件详情" }).waitFor();
    }
    async function closeDetails() {
      await details.getByRole("button", { name: "关闭插件详情" }).click();
      await details.waitFor({ state: "hidden" });
    }
    if (scenario === "single" || scenario === "bulk") {
      const backendScope = page.getByRole("button", {
        name: "启用范围 · Cloud",
      });
      await backendScope.press("Enter");
      const backendSwitch = page.getByRole("switch", {
        name: "后端全站 · Cloud",
        checked: true,
      });
      await backendSwitch.waitFor();
      assert.equal(await page.getByRole("switch").count(), 1);
      assert.doesNotMatch(await backendScope.innerText(), /前端|\d\s*\/\s*\d/u);
      await backendScope.press("Enter");
      const frontendScope = page.getByRole("button", {
        name: "启用范围 · Gallery",
      });
      assert.match(await frontendScope.innerText(), /0\s*\/\s*1/u);
      assert.doesNotMatch(await frontendScope.innerText(), /后端/u);
      await openDetails("Gallery");
      assert.equal(await details.locator("summary").count(), 0);
      assert.equal(contributionReads, 0);
      await closeDetails();
      await openDetails("Cloud");
      assert.equal(contributionReads, 0);
      const diagnostics = details.locator("details");
      await diagnostics.locator("summary").click();
      const routes = diagnostics.getByText("4 个路由", { exact: true });
      await routes.waitFor();
      await diagnostics.getByText("2 个短代码", { exact: true }).waitFor();
      if (scenario === "single") {
        const catalogRead = page.waitForResponse("**/v1/admin/extensions");
        const reportRead = page.waitForRequest(
          "**/extensions/active-contributions",
        );
        await page.clock.fastForward(10_100);
        await Promise.all([catalogRead, reportRead]);
        await page.evaluate(() => new Promise(requestAnimationFrame));
        assert.equal(
          await routes.isVisible(),
          true,
          "the last registration report stays visible during refresh",
        );
        delayedReport.resolve();
      }
      await closeDetails();
    }
    assert.equal(await page.getByText("节点部署记录").count(), 0);
    let trigger = page.getByRole("button", { name: "启用主题推荐插件" });
    if (scenario === "bulk") {
      await page.getByRole("button", { name: "多选", exact: true }).click();
      await page
        .getByRole("checkbox", { name: "选择 Gallery", exact: true })
        .check();
      await page
        .getByRole("checkbox", { name: "选择 Search", exact: true })
        .check();
      trigger = page.getByRole("button", { name: "批量启用", exact: true });
    }
    if (single) {
      await page.getByRole("button", { name: "启用范围 · Gallery" }).click();
      trigger = page.getByRole("switch", { name: `Gallery · ${nodeId}` });
    }
    await trigger.and(page.locator(":enabled")).waitFor();
    await trigger.press("Enter");
    const confirmation = page.getByRole("alertdialog", { name: /启用/ });
    const galleryScope = page.getByRole("button", {
      name: "启用范围 · Gallery",
    });
    const cancel = confirmation.getByRole("button", {
      name: "取消",
      exact: true,
    });
    const confirm = confirmation.getByRole("button", {
      name: "启用",
      exact: true,
    });
    async function chooseAllFrontends() {
      if (!all) return;
      await confirmation.getByRole("combobox", { name: "作用范围" }).click();
      await confirmation.getByRole("option", { name: "全部前端节点" }).click();
    }
    await cancel.and(page.locator(":focus")).waitFor();
    await chooseAllFrontends();
    await confirm.and(page.locator(":enabled")).waitFor();
    assert.match(
      await confirmation.innerText(),
      new RegExp(all ? "全部前端节点" : nodeId),
    );
    assert.doesNotMatch(
      await confirmation.innerText(),
      /已应用页面|已发布内容|验证码引用|运行任务|Worker|工作进程|正在读取/,
    );
    assert.deepEqual(writes, []);
    const bounds = await confirmation.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
    await cancel.click();
    await confirmation.waitFor({ state: "hidden" });
    await trigger.and(page.locator(":focus")).waitFor();
    assert.deepEqual(writes, []);
    await trigger.press("Enter");
    await chooseAllFrontends();
    await confirm.click();
    // Hold the PATCH open until the confirmation has released the page.
    await confirmation.waitFor({ state: "hidden" });
    const toast = page.getByRole("region", { name: "通知" });
    const progress = single ? toast : page;
    const bar = progress.getByRole("progressbar");
    await progress.getByText("正在保存插件设置…", { exact: true }).waitFor();
    await bar.waitFor();
    if (all) {
      assert.match(await galleryScope.innerText(), /1\s*\/\s*2/u);
      assert.deepEqual([...themeReads].sort(), [localNode, nodeId].sort());
      const barBounds = await bar.boundingBox();
      assert.ok(
        barBounds && barBounds.x >= 0 && barBounds.x + barBounds.width <= width,
      );
      assert.deepEqual(
        await bar.evaluate(({ value, max }) => [value, max]),
        [0, 2],
      );
    }
    assert.equal(await page.locator("dialog[open]").count(), 0);
    await page.getByRole("searchbox").focus();
    await page.getByRole("searchbox").and(page.locator(":focus")).waitFor();
    save.resolve();
    if (!single) {
      await progress.getByText("正在等待插件应用…", { exact: true }).waitFor();
      if (all) assert.equal(await bar.evaluate(({ value }) => value), 1);
      readyWorkers = totalWorkers;
      if (all) {
        await progress
          .getByText("正在刷新插件清单…", { exact: true })
          .waitFor();
        assert.equal(await bar.evaluate(({ value }) => value), 2);
        refresh.resolve();
      }
      const summary = page
        .locator("summary")
        .filter({ hasText: "插件操作结果" });
      await summary.waitFor();
      assert.match(
        await summary.innerText(),
        scenario === "partial failure"
          ? /已应用 1.*失败 1/
          : all
            ? /已应用 1.*已跳过 1/
            : /已应用 2/,
      );
      if (all) assert.match(await galleryScope.innerText(), /2\s*\/\s*2/u);
      await summary.click();
      if (scenario === "partial failure") {
        await page.getByRole("button", { name: "重试失败项" }).waitFor();
        await page
          .getByRole("listitem")
          .filter({ hasText: "配置或插件版本已更改。请核对最新状态后重试。" })
          .waitFor();
      }
    } else {
      const workers = (ready) =>
        toast.getByText(`已确认 ${ready}/${totalWorkers} 个工作进程`);
      await workers(0).waitFor();
      readyWorkers = 1;
      await workers(1).waitFor();
      if (scenario === "pending confirmation") {
        await page.clock.fastForward(13_000);
        await toast
          .getByText(`${nodeId} 设置已保存，仍在等待节点应用。`)
          .waitFor();
      } else {
        readyWorkers = totalWorkers;
        await toast.getByText(`${nodeId} 插件设置已应用。`).waitFor();
      }
    }
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.equal(await page.evaluate(() => window.refreshes), 1);
    assert.deepEqual(writes, single ? ids.slice(0, 1) : ids);
    if (scenario === "partial failure") {
      await page.getByRole("button", { name: "重试失败项" }).click();
      await confirm.and(page.locator(":enabled")).click();
      await confirmation.waitFor({ state: "hidden" });
      await page
        .locator("summary")
        .filter({ hasText: /插件操作结果.*已应用 2/ })
        .waitFor();
      assert.deepEqual(writes, [...ids, ids[1]]);
      assert.equal(await page.evaluate(() => window.refreshes), 2);
    }
    const navigate = page.getByRole("link", { name: "其他管理页" });
    if (scenario === "single" || scenario === "bulk") {
      await openDetails("Gallery");
      await details.locator("summary").click();
      await details
        .getByText("前端节点 · " + nodeId, { exact: true })
        .waitFor();
      await details.getByText("1 个短代码", { exact: true }).waitFor();
      await details.getByText("0 个路由", { exact: true }).waitFor();
      await closeDetails();
    }
    if (scenario === "single")
      await Promise.all([
        page.waitForURL("**/fixture-other"),
        navigate.click(),
      ]);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${scenario} at ${width}px: confirmation, background save and revision checks passed.`,
    );
  }
} finally {
  await close();
}

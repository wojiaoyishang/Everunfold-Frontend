/** Isolated browser smoke for revision-bound plugin activation and its progress notice. */
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
              <ManagedNodeProvider local="web-remote" storageKey="fixture" preferences={defaultAdminPreferences}>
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
  for (const [scenario, width] of [
    ["single", 1280],
    ["bulk", 390],
    ["partial failure", 1280],
    ["pending confirmation", 1280],
  ]) {
    const single = scenario === "single" || scenario === "pending confirmation";
    const reducedMotion = width === 390 ? "reduce" : "no-preference";
    const height = 840;
    const page = await browser.newPage({
      viewport: { width, height },
      reducedMotion,
    });
    if (scenario === "pending confirmation") await page.clock.install();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const nodeId = "web-remote";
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
    const ids = plugins.map(({ id }) => id);
    const enabled = [];
    const writes = [];
    const save = Promise.withResolvers();
    const firstWrite = Promise.withResolvers();
    const firstWorkerReport = Promise.withResolvers();
    const refresh = Promise.withResolvers();
    const totalWorkers = 2;
    let revision = 1,
      readyWorkers = 0,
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
      if (path === "/v1/admin/extensions/active-contributions")
        return reply({
          backend: { "test.cloud": { routes: 4, shortcodes: 2 } },
          frontend_routes: {},
        });
      if (path === "/v1/admin/extensions") {
        if (
          (scenario === "partial failure" && writes.length === 2) ||
          (readyWorkers === totalWorkers && ++readyReads === 2)
        )
          await refresh.promise;
        else if (revision > 1 && readyWorkers === 0)
          await firstWorkerReport.promise;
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
                  expected_workers: totalWorkers,
                  server_allowed: [],
                  workers,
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
    await page.route("**/fixture-other", (route) =>
      route.fulfill({ body: "Other fixture page" }),
    );
    const url = origin + "/";
    await page.goto(url);
    const details = page.getByRole("dialog");
    async function openDetails(title) {
      await page.getByRole("button", { name: "查看详情 · " + title }).click();
      await details.waitFor();
    }
    async function closeDetails() {
      await details.getByRole("button", { name: "关闭插件详情" }).click();
      await details.waitFor({ state: "hidden" });
    }
    if (scenario === "single" || scenario === "bulk") {
      await openDetails("Gallery");
      assert.equal(await details.getByText(/注册内容/).count(), 0);
      await closeDetails();
      await openDetails("Cloud");
      await details.getByText("4 个路由", { exact: true }).waitFor();
      await details.getByText("2 个短代码", { exact: true }).waitFor();
      await closeDetails();
    }
    let trigger = page.getByRole("button", { name: /启用推荐插件/ });
    if (single) {
      await page.getByRole("button", { name: "启用范围 · Gallery" }).click();
      trigger = page.getByRole("switch", { name: `Gallery · ${nodeId}` });
    }
    await trigger.and(page.locator(":enabled")).waitFor();
    await trigger.press("Enter");
    const confirmation = page.getByRole("alertdialog");
    const confirm = confirmation.getByRole("button", { name: "确认" });
    if (scenario === "single") {
      await confirmation.waitFor();
      await page.keyboard.press("Escape");
      await confirmation.waitFor({ state: "hidden" });
      await trigger.and(page.locator(":focus")).waitFor();
      assert.deepEqual(writes, []);
      await trigger.press("Enter");
    }
    await confirm.press("Enter");
    const openDialogs = page.locator("dialog[open]");
    const lane = page
      .getByRole("region", { name: "通知", exact: true })
      .and(page.locator('[data-placement="top-center"]'));
    const progress = lane.locator('[data-tone="loading"]');
    const workerCount = lane.getByText(/^已确认 \d+\/\d+ 个工作进程$/);
    const applying = "正在等待前端节点应用插件…";
    const phase = async (message) => {
      await openDialogs.waitFor({ state: "hidden" });
      await progress
        .getByRole("status")
        .getByText(message, { exact: true })
        .waitFor();
      await page.getByRole("heading", { name: "插件管理" }).waitFor();
      assert.equal(await lane.locator("[data-tone]").count(), 1);
      assert.equal(await progress.getByRole("progressbar").count(), 0);
      assert.equal(await progress.getByRole("button").count(), 0);
      const bounds = await progress.boundingBox();
      assert.ok(
        bounds &&
          bounds.height < height / 3 &&
          bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= width &&
          bounds.y + bounds.height <= height,
        "the progress notice must fit inside the viewport without covering it",
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        "progress must not cause horizontal overflow",
      );
    };
    await phase("正在保存插件设置…");
    assert.equal(await workerCount.count(), 0);
    await firstWrite.promise;
    assert.equal(await trigger.isDisabled(), true);
    assert.equal(
      await page
        .getByRole("button", { name: "刷新", exact: true })
        .isDisabled(),
      true,
    );
    const originalToast = await progress.elementHandle();
    const spinner = progress.locator('[aria-hidden="true"] > span');
    assert.equal(
      await spinner.evaluate(
        (element) => getComputedStyle(element).animationName === "none",
      ),
      reducedMotion === "reduce",
      "wait indicator must respect reduced motion",
    );
    const focus = page.locator("#plugins-installed");
    await focus.and(page.locator(":focus")).waitFor();
    const search = page.getByRole("searchbox", { name: "搜索插件" });
    const navigate = page.getByRole("link", { name: "其他管理页" });
    if (scenario === "single") {
      await navigate.click();
      assert.equal(page.url(), url);
      assert.equal(await page.evaluate(() => window.navigationClicks), 0);
      await search.click();
      await search.fill("Gallery");
      await page.keyboard.press("Enter");
      assert.equal(await search.inputValue(), "Gallery");
    }
    await page.keyboard.press("Escape");
    await phase("正在保存插件设置…");
    assert.equal(writes.length, 1);
    assert.equal(await page.evaluate(() => window.refreshes), 0);
    save.resolve();

    let outcome;
    if (scenario === "partial failure") {
      await phase("正在刷新插件清单…");
      assert.equal(await workerCount.count(), 0);
      assert.equal(await page.evaluate(() => window.refreshes), 1);
      refresh.resolve();
      outcome = lane.locator('[data-tone="error"]');
      const alert = outcome.getByRole("alert");
      await alert
        .getByText(/配置或插件版本已更改。请核对最新状态后重试。/)
        .waitFor();
      assert.match(await alert.innerText(), /已保存 1 项。/);
    } else {
      await phase(applying);
      assert.equal(await workerCount.count(), 0);
      firstWorkerReport.resolve();
      const confirmWorkers = async (ready) => {
        await progress
          .getByRole("status")
          .getByText(`已确认 ${ready}/${totalWorkers} 个工作进程`, {
            exact: true,
          })
          .waitFor();
        await phase(applying);
        assert.equal(await workerCount.count(), 1);
        assert.equal(await page.evaluate(() => window.refreshes), 0);
      };
      await confirmWorkers(0);
      readyWorkers = 1;
      if (scenario === "pending confirmation")
        await page.clock.fastForward(1_500);
      await confirmWorkers(1);
      if (scenario === "pending confirmation") {
        await page.clock.fastForward(13_000);
        outcome = lane.locator('[data-tone="info"]');
        await outcome
          .getByRole("status")
          .getByText(`${nodeId} 设置已保存，仍在等待节点应用。`)
          .waitFor();
      } else {
        await page.screenshot({
          path: join(tmpdir(), `everunfold-plugin-activation-${width}.png`),
        });
        readyWorkers = totalWorkers;
        await phase("正在刷新插件清单…");
        assert.equal(await workerCount.count(), 0);
        assert.equal(await page.evaluate(() => window.refreshes), 1);
        refresh.resolve();
        outcome = lane.locator('[data-tone="success"]');
        await outcome
          .getByRole("status")
          .getByText(`${nodeId} 插件设置已应用。`)
          .waitFor();
      }
    }
    await progress.waitFor({ state: "hidden" });
    await openDialogs.waitFor({ state: "hidden" });
    assert.equal(await workerCount.count(), 0);
    assert.equal(
      await outcome.evaluate(
        (element, previous) => element === previous,
        originalToast,
      ),
      true,
      "waiting and result must reuse the same toast",
    );
    assert.equal(await page.evaluate(() => window.refreshes), 1);
    assert.deepEqual(writes, single ? ids.slice(0, 1) : ids);
    await (scenario === "single" ? search : focus)
      .and(page.locator(":focus"))
      .waitFor();
    if (scenario === "single" || scenario === "bulk") {
      await openDetails("Gallery");
      await details
        .getByText("注册内容 · " + nodeId, { exact: true })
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
      `${scenario} at ${width}px: compact progress, refresh, and focus passed.`,
    );
  }
} finally {
  await close();
}

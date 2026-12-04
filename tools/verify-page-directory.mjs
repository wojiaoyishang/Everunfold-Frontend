import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminRequestContext, AdminAccountContext} from "./src/core/admin/account-context";
  import {ManagedPageTypes} from "./src/themes/argon/admin/pages/page-types";
  import {ManagedPagesDirectory} from "./src/themes/argon/admin/pages/page";
  import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";
  createRoot(document.querySelector("#root")).render(
    <AppRouterContext.Provider value={{prefetch(){}}}>
      <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}>
        <AdminAccountContext value={{id:"fixture",role:"admin"}}>
          <ToastProvider>
            <main className="admin-root admin-main" data-surface="admin">
              {!location.search ? <ManagedPagesDirectory/> : <ManagedPageTypes choose={location.search === "?new"}/>}
            </main>
          </ToastProvider>
        </AdminAccountContext>
      </AdminRequestContext>
    </AppRouterContext.Provider>);
`);
const ok = (items) => ({
  json: { success: true, code: 200, msg: "fixture", data: { items } },
});
const template = {
  id: "custom.fixture",
  source: "template",
  title: "测试模板",
  description: "用于浏览器回归的模板",
  available: true,
  page_count: 0,
  template_id: "00000000-0000-4000-8000-000000000001",
};

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 740 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pending = Promise.withResolvers();
  let fetches = 0;
  await page.route(origin + "/v1/admin/pages", async (route) => {
    if (fetches++ === 0) {
      await pending.promise;
      return route.fulfill({
        status: 503,
        json: { success: false, code: 503, msg: "暂时无法读取" },
      });
    }
    return route.fulfill(ok([]));
  });
  await page.route(origin + "/v1/admin/pages/types", (route) =>
    route.fulfill(ok([template])),
  );

  await page.goto(origin);
  await page.getByText("正在读取页面…", { exact: true }).waitFor();
  assert.equal(await page.getByText("0 个页面", { exact: true }).count(), 0);
  assert.equal(
    await page.getByRole("link", { name: "创建自定义页面模板" }).count(),
    0,
  );
  pending.resolve();
  await page.getByRole("alert").getByRole("button", { name: "重试" }).click();
  await page.getByText("暂无页面。", { exact: true }).waitFor();
  await page.getByText("0 个页面", { exact: true }).waitFor();

  await page.goto(origin + "?new");
  await page.getByRole("link", { name: "新建页面", exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "编辑模板" }).count(), 0);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.goto(origin + "?types");
  await page.getByRole("link", { name: "编辑模板" }).waitFor();
  await page.getByRole("link", { name: "创建自定义页面模板" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: page directory loading, retry, empty results, and separate creation and template actions.",
  );
} finally {
  await close();
}

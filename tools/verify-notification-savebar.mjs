import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
 import {createRoot} from "react-dom/client";
 import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
 import {AdminRequestContext, AdminAccountContext} from "./src/core/admin/account-context";
 import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
 import {NotificationTemplatesPage} from "./src/themes/argon/admin/notifications/templates";
 import {GeneralSaveFrame} from "./src/core/admin/general-settings/save";
 import "./src/app/globals.css";import "./src/themes/argon/shared.css";import "./src/themes/argon/admin/admin.css";
 const editor=<NotificationTemplatesPage/>;
 createRoot(document.querySelector("#root")).render(<AppRouterContext.Provider value={{}}>
 <AdminAccountContext value={{id:"admin",role:"admin"}}><AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}>
 <ToastProvider><main className="admin-root admin-main" data-surface="admin">
 {location.search ? editor : <GeneralSaveFrame>{editor}</GeneralSaveFrame>}</main></ToastProvider>
 </AdminRequestContext></AdminAccountContext></AppRouterContext.Provider>);
`);
try {
  for (const width of [1280, 390]) {
    for (const hosted of [true, false]) {
      const page = await browser.newPage({
        viewport: { width, height: 740 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const state = {
        revision: 1,
        events: [
          {
            id: "test",
            title: "模板示例",
            description: "",
            variables: [],
            email_only: true,
          },
        ],
        platforms: [
          {
            id: "email",
            title: "邮件",
            description: "",
            kind: "direct",
            builtin: true,
            available: true,
            delivery_semantics: "retry-safe",
          },
        ],
        routes: [],
        deliveries: [],
        templates: [
          {
            event_type: "test",
            platform_id: "email",
            locale: "zh-CN",
            subject: "示例主题",
            text: "邮件正文",
            html: "",
            enabled: true,
            custom: true,
            revision: 1,
            builtin: { subject: "新版主题", text: "新版正文" },
          },
        ],
        locales: ["zh-CN"],
        site_variables: {},
        email_variables: [],
        mail_brand: {},
      };
      await page.route("**/v1/admin/notifications/state", (r) =>
        r.fulfill({
          json: { success: true, code: 200, msg: "ok", data: state },
        }),
      );
      await page.goto(origin + (hosted ? "" : "/?standalone"));
      const bar = page.locator(".admin-settings-savebar");
      await bar.getByText("模板已同步").waitFor();
      assert.equal(await bar.count(), 1);
      assert.equal(
        await page.getByRole("button", { name: "恢复默认" }).count(),
        1,
      );
      assert.ok(
        await bar.getByRole("button", { name: "恢复默认" }).isEnabled(),
      );
      const save = bar.getByRole("button", {
        name: hosted ? "保存更改" : "保存模板",
      });
      assert.ok(await save.isDisabled());
      await bar.getByRole("button", { name: "载入新版到草稿" }).click();
      await bar.getByText("有尚未保存的模板修改").waitFor();
      assert.ok(await save.isEnabled());
      await bar.getByRole("button", { name: "撤销修改" }).click();
      await bar.getByText("模板已同步").waitFor();
      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        width +
          "px " +
          (hosted ? "hosted" : "standalone") +
          ": single footer, draft actions and reset passed",
      );
    }
  }
} finally {
  await close();
}

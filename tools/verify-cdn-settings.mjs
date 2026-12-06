/** Browser smoke for the CDN panel using the generated settings client. */
import assert from "node:assert/strict";

import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
      import {createRoot} from "react-dom/client";
      import {GeneralSaveFrame} from "./src/core/admin/general-settings/save";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminRequestContext} from "./src/core/admin/account-context";
      import {SettingsSaveBar} from "./src/themes/argon/admin/settings/settings-save-bar";
      import {DeliveryDots} from "./src/themes/argon/admin/settings/node-status-dots";
      import {CdnSettingsPage} from "./src/themes/argon/admin/settings/cdn-global";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const nodes=Array.from({length:8}, (_,i)=>({
        node_id:"web-"+i, enabled:true, status:"applied", desired_revision:39, applied_revision:39,
        applied_at:"2026-12-03T15:33:00Z"
      }));
      createRoot(document.querySelector("#root")).render(
        <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
          <AppRouterContext.Provider value={{push(){}}}><ToastProvider>
            <div className="admin-root" data-surface="admin">
              <main className="admin-main">{location.search === "?delivery" ? <GeneralSaveFrame>
                <div style={{height:2000}}>站点阅读</div>
                <SettingsSaveBar dirty={false} busy={false} status="已读取版本 39"
                  delivery={<DeliveryDots rows={nodes}/>} onSave={()=>true} onReset={()=>{}}/>
              </GeneralSaveFrame> : location.search === "?hosted" ? <GeneralSaveFrame><CdnSettingsPage/></GeneralSaveFrame> : <CdnSettingsPage/>}</main>
            </div>
          </ToastProvider></AppRouterContext.Provider>
        </AdminRequestContext.Provider>);`);
try {
  for (const width of [1280, 390, 360]) {
    const mobile = width < 500;
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(6000);
    await page.goto(origin + "/?delivery");
    const bar = page.locator("[data-general-save-bar]");
    const summary = bar.getByRole("button", { name: /8\/8 节点已应用/ });
    const panel = page.getByRole("region", { name: "节点状态" });
    const activate = (button) => (mobile ? button.tap() : button.click());
    await bar.getByText("已读取版本 39").waitFor();
    await page.evaluate(() => window.scrollTo(0, 650));
    const before = await bar.boundingBox();
    const offset = await page.evaluate(() => window.scrollY);
    await activate(summary);
    await panel.waitFor({ state: "visible" });
    assert.deepEqual(
      await bar.boundingBox(),
      before,
      "opening details must not shift the toolbar",
    );
    assert.equal(await page.evaluate(() => window.scrollY), offset);
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    );
    const bounds = await panel.boundingBox();
    assert.ok(
      bounds.x >= 0 &&
        bounds.x + bounds.width <= width &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= 840,
    );
    assert.ok(await panel.evaluate((el) => el.scrollHeight > el.clientHeight));
    await panel.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    assert.ok(await panel.evaluate((el) => el.scrollTop > 0));
    assert.equal(await page.evaluate(() => window.scrollY), offset);
    await activate(summary);
    await panel.waitFor({ state: "hidden" });
    const node = bar.getByRole("button", { name: "web-0 · 已应用" });
    if (mobile) await node.tap({ position: { x: 5, y: 10 } });
    else await node.focus();
    await panel.getByText("web-0", { exact: true }).waitFor();
    assert.equal(await panel.getByText("web-1", { exact: true }).count(), 0);
    await activate(summary);
    await panel.getByText("web-1", { exact: true }).waitFor();
    if (mobile) await page.touchscreen.tap(12, 48);
    else await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    assert.deepEqual(await bar.boundingBox(), before);
    assert.equal(await bar.getByText("没有待保存的修改").count(), 0);
    assert.equal(await page.locator(".admin-settings-message").count(), 0);
    await page.close();
  }
  for (const [width, hosted] of [
    [1280, false],
    [390, false],
    [1280, true],
    [390, true],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const initial = {
      enabled: true,
      media: { images: "https://cdn.example.test/uploads" },
      frontend: {
        images: "https://static.example.test/images",
        theme: "https://static.example.test/themes",
      },
    };
    let data = { revision: 8, settings: initial };
    const writes = [];
    let failNext = true;
    const releaseFailure = Promise.withResolvers();
    await page.route("**/*", (route) =>
      route.request().url().startsWith(`${origin}/`)
        ? route.continue()
        : route.abort(),
    );
    await page.route(`${origin}/v1/admin/settings/cdn`, async (route) => {
      const request = route.request();
      if (request.method() === "PATCH") {
        if (failNext) {
          failNext = false;
          await releaseFailure.promise;
          return route.fulfill({
            status: 503,
            json: { success: false, code: 503, msg: "请重试", data: null },
          });
        }
        const body = request.postDataJSON();
        writes.push({ body, csrf: request.headers()["x-csrf-token"] });
        data = { revision: data.revision + 1, settings: body.settings };
      }
      await route.fulfill({
        json: { success: true, code: 200, msg: "ok", data },
      });
    });
    await page.goto(origin + (hosted ? "/?hosted" : "/"));
    const theme = page.getByRole("region", { name: "主题 CDN" });
    const prefix = theme.getByRole("textbox", { name: "主题资源 HTTPS 前缀" });
    await prefix.waitFor();
    assert.equal(await prefix.inputValue(), initial.frontend.theme);
    for (const reference of [
      "https://static.example.com/themes/argon/background/campfire.webp",
      "src/themes/argon/assets/",
      "public/themes/",
    ])
      assert.ok(await theme.getByText(reference, { exact: true }).isVisible());
    assert.equal(
      await page
        .getByRole("link", { name: "用原站资源打开后台" })
        .getAttribute("href"),
      "/_cdn/local",
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );

    const save = page.getByRole("button", { name: "保存更改" });
    assert.equal(await save.count(), 1);
    assert.ok(await save.isDisabled());
    const reset = page.getByRole("button", { name: "撤销修改" });
    await prefix.fill("https://discard.example.test");
    await reset.click();
    assert.equal(await prefix.inputValue(), initial.frontend.theme);
    assert.ok(await save.isDisabled());
    const nextPrefix =
      width === 1280 ? "https://assets.example.test/themes" : "";
    await prefix.fill(nextPrefix);
    if (hosted) await prefix.press("Control+s");
    else await prefix.press("Enter");
    await page.getByRole("button", { name: "正在保存" }).waitFor();
    assert.ok(await reset.isDisabled());
    releaseFailure.resolve();
    await page.locator(".is-error[role=alert]").waitFor();
    assert.equal(await prefix.inputValue(), nextPrefix);
    assert.equal(writes.length, 0);
    await save.click();
    await page.getByText("CDN 设置已保存", { exact: true }).waitFor();
    const settings = {
      ...initial,
      frontend: { ...initial.frontend, theme: nextPrefix },
    };
    assert.deepEqual(writes, [
      { body: { expected_revision: 8, settings }, csrf: "fixture" },
    ]);
    assert.ok(await save.isDisabled());
    assert.equal(await prefix.inputValue(), nextPrefix);

    await page
      .getByRole("textbox", { name: "JavaScript", exact: true })
      .fill("https://scripts.example.test");
    await save.click();
    const dialog = page.getByRole("alertdialog", {
      name: "启用 JavaScript CDN",
    });
    await dialog.waitFor();
    assert.equal(writes.length, 1);
    await dialog
      .getByRole("button", { name: "取消", exact: true })
      .press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, 1);
    await save.click();
    await dialog.getByRole("button", { name: "确认保存" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, 2);
    assert.equal(writes[1].body.expected_revision, 9);
    assert.equal(
      writes[1].body.settings.frontend.javascript,
      "https://scripts.example.test",
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("CDN settings verified in Chromium at 1280px and 390px.");
} finally {
  await close();
}

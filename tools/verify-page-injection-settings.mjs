import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
 import {createRoot} from "react-dom/client";
 import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
 import {AdminRequestContext} from "./src/core/admin/account-context";
 import {PageInjectionSettings} from "./src/plugins/page-injections/settings";
 import {GeneralSaveFrame} from "./src/core/admin/general-settings/save";
 import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
 import "./src/app/globals.css"; import "./src/themes/argon/shared.css"; import "./src/themes/argon/admin/admin.css";
 createRoot(document.querySelector("#root")).render(<AppRouterContext.Provider value={{}}>
 <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}><ToastProvider>
 <main className="admin-root admin-main" data-surface="admin" data-density="comfortable">
 <GeneralSaveFrame><PageInjectionSettings/></GeneralSaveFrame></main></ToastProvider></AdminRequestContext></AppRouterContext.Provider>);
`);
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 680 },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const rules = [
      {
        id: "article",
        name: "文章排版",
        enabled: true,
        scope: "public",
        page_type: "article",
        path: "/posts/**",
        css: "p { margin: 1em; }",
      },
      {
        id: "homepage",
        name: "首页说明",
        enabled: false,
        scope: "public",
        page_type: "home",
      },
    ];
    let state = { revision: 7, rules },
      writes = 0;
    await page.route("**/v1/admin/settings/page-injections", async (route) => {
      if (route.request().method() === "PATCH") {
        const input = route.request().postDataJSON();
        assert.equal(input.expected_revision, state.revision);
        assert.equal(route.request().headers()["x-csrf-token"], "fixture");
        state = { revision: state.revision + 1, rules: input.rules };
        writes++;
      }
      await route.fulfill({
        json: { success: true, code: 200, msg: "ok", data: state },
      });
    });
    await page.goto(origin);
    const list = page.getByRole("list"),
      name = page.getByRole("textbox", { name: "规则名称" }),
      add = page.getByRole("button", { name: "添加规则" });
    const back = page.getByRole("button", { name: "返回规则列表" }),
      save = page.getByRole("button", { name: "保存更改" });
    const row = list.getByRole("button", { name: /文章排版/ });
    await row.waitFor();
    const text = await row.innerText();
    for (const term of ["文章详情", "/posts/**", "CSS", "已启用"])
      assert.ok(text.includes(term));
    assert.equal(await name.count(), 0);
    const gap = () =>
      page.evaluate(() => {
        const panel = document.querySelector(".admin-panel"),
          bar = document.querySelector("[data-general-save-bar]");
        window.scrollTo(0, document.documentElement.scrollHeight);
        return (
          bar.getBoundingClientRect().top - panel.getBoundingClientRect().bottom
        );
      });
    assert.ok((await gap()) >= 12);
    await row.press("Enter");
    const path = page.getByRole("textbox", { name: /URL 路径/ });
    const scope = page.getByRole("combobox", { name: "页面范围" });
    const pageType = page.getByRole("combobox", { name: "页面类型" });
    const [nameBox, scopeBox, typeBox, pathBox] = await Promise.all(
      [name, scope, pageType, path].map((control) => control.boundingBox()),
    );
    for (const box of [scopeBox, typeBox, pathBox]) {
      assert.ok(
        Math.abs(box.height - nameBox.height) <= 1,
        `${width}px: expected matching heights, got ${nameBox.height}px and ${box.height}px`,
      );
    }
    if (width > 620) {
      assert.ok(Math.abs(nameBox.y - scopeBox.y) <= 1);
      assert.ok(Math.abs(typeBox.y - pathBox.y) <= 1);
    } else {
      assert.ok(nameBox.y < scopeBox.y && scopeBox.y < typeBox.y);
      assert.ok(typeBox.y < pathBox.y);
      assert.ok(nameBox.height >= 44);
    }
    assert.ok(
      await name.evaluate(
        (input) => parseFloat(getComputedStyle(input).paddingInlineStart) >= 10,
      ),
    );
    await page.locator("label").filter({ hasText: "规则名称" }).click();
    assert.equal(
      await name.evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("button", { name: "CSS", exact: true }).click();
    await page.locator(".cm-content").filter({ hasText: "margin" }).waitFor();
    assert.ok((await gap()) >= 12);
    await name.fill("文章布局");
    await back.click();
    const renamed = list.getByRole("button", { name: /文章布局/ });
    assert.equal(
      await renamed.evaluate((el) => el === document.activeElement),
      true,
    );
    await add.click();
    assert.equal(await name.inputValue(), "新规则");
    assert.equal(
      await page
        .getByRole("switch", { name: "启用规则" })
        .getAttribute("aria-checked"),
      "false",
    );
    await name.fill("专题");
    await page.getByRole("textbox", { name: /URL 路径/ }).fill("invalid");
    assert.equal(await save.isDisabled(), true);
    await page.getByRole("textbox", { name: /URL 路径/ }).fill("/topics/*");
    await back.click();
    assert.equal(writes, 0);
    await save.click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await dialog.getByRole("button", { name: "取消" }).click();
    assert.equal(writes, 0);
    await save.click();
    await dialog.getByRole("button", { name: "保存规则" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes, 1);
    assert.deepEqual(
      state.rules.map((r) => r.name),
      ["文章布局", "首页说明", "专题"],
    );
    await renamed.click();
    await page.getByRole("button", { name: "移除规则" }).click();
    assert.equal(await renamed.count(), 0);
    await page.getByRole("button", { name: "撤销修改" }).click();
    await renamed.waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      width +
        "px: rule list, draft navigation, validation, confirmed save, undo and save bar clearance passed",
    );
    await page.close();
  }
} finally {
  await close();
}

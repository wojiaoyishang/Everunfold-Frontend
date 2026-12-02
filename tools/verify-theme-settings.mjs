/** Exercise native theme selection and article controls through their real settings provider. */
import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {AdminPluginRuntimeContext} from "./src/core/plugins/runtime/context";
  import {SettingsEditorProvider,useSettingsEditor} from "./src/core/settings/editor";
  import {activeThemeId,themeProfile,updateThemeProfile} from "./src/core/settings/theme-options";
  import {InstalledThemeSection} from "./src/themes/argon/admin/settings/installed-theme";
  import {ArticlePresentationSettings} from "./src/themes/argon/admin/settings/article-presentation";
  import {ThemeDisplaySettings} from "./src/themes/argon/admin/settings/theme-display";
  import {SettingsFrame,SettingsText} from "./src/themes/argon/admin/settings/shared";
  import "./src/app/globals.css"; import "./src/themes/argon/shared.css"; import "./src/themes/argon/admin/admin.css";
  function Panels() {
    const {draft,setDraft} = useSettingsEditor();
    if (!draft) return null;
    return <><InstalledThemeSection/><section className="admin-settings-section"><div className="admin-settings-fields">
      <ArticlePresentationSettings value={themeProfile(draft).article} onChange={patch => setDraft(d => updateThemeProfile(d,activeThemeId(d),{article:{...themeProfile(d).article,...patch}}))}/>
      <SettingsText label="Site name" value={draft.site.name} onChange={name=>setDraft(d=>({...d,site:{...d.site,name}}))}/>
    </div></section>
      <SettingsFrame title="主题设置"><ThemeDisplaySettings theme={themeProfile(draft)} writable
        update={patch=>setDraft(d=>updateThemeProfile(d,activeThemeId(d),patch))}/>
      </SettingsFrame></>;
  }
  const runtime = {catalog:{theme:"argon"},settingControls:{},components:new Map()};
  createRoot(document.getElementById("root")).render(<AdminAccountContext value={{id:"u",role:"admin"}}>
    <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}>
      <AdminPluginRuntimeContext value={runtime}><SettingsEditorProvider>
        <main className="admin-root admin-settings-page" data-surface="admin"><Panels/></main>
      </SettingsEditorProvider></AdminPluginRuntimeContext>
    </AdminRequestContext></AdminAccountContext>);
`);

const themes = [
  { id: "argon", title: "Argon", version: "1.1.0" },
  {
    id: "paper",
    title: "Paper",
    version: "2.0.1",
    parent: "argon",
    author: { name: "Everunfold contributors" },
  },
];
try {
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    const errors = [],
      writes = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let state = {
      source_epoch: "6525f7ff-b61e-47e4-b735-8e6fdba63444",
      revision: 1,
      delivery: [],
      value: {
        site: { name: "Saved", description: "", author: "Editor" },
        theme: {},
        extensions: { theme: "" },
      },
    };
    const ok = (route, data) =>
      route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
    await page.route(origin + "/v1/admin/extensions", (route) =>
      ok(route, {
        nodes: [
          {
            node_id: "web-main",
            enabled: true,
            reported_at: null,
            inventory: { themes, pages: { pages: [] } },
          },
        ],
      }),
    );
    await page.route(origin + "/v1/admin/settings", async (route) => {
      if (route.request().method() === "PATCH") {
        const body = route.request().postDataJSON();
        assert.equal(body.expected_revision, state.revision);
        assert.equal(route.request().headers()["x-csrf-token"], "fixture");
        writes.push(body.value);
        state = { ...state, revision: state.revision + 1, value: body.value };
      }
      await ok(route, state);
    });
    await page.goto(origin);
    const choice = (name) => page.getByRole("radio", { name, exact: true });
    const apply = page.getByRole("button", { name: "应用主题" });
    const details = page.getByRole("button", { name: "查看主题详情 · Paper" });
    await choice("沿用实例默认").waitFor();
    assert.equal(await choice("沿用实例默认").isChecked(), true);
    assert.equal(await apply.isDisabled(), true);
    await page.getByText("当前节点使用 Argon").waitFor();
    await details.focus();
    await details.press("Enter");
    await page
      .getByRole("dialog", { name: "Paper" })
      .getByText("Everunfold contributors")
      .waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(
      await details.evaluate((el) => el === document.activeElement),
      true,
    );
    assert.deepEqual(writes, []);
    await page.getByLabel("Site name").fill("Still a draft");
    await choice("Argon").check();
    await page.keyboard.press("ArrowDown");
    assert.equal(await choice("Paper").isChecked(), true);
    assert.deepEqual(writes, []);
    await apply.click();
    await page.locator('[data-theme-id="paper"]').getByText("已选用").waitFor();
    assert.equal(writes[0].extensions.theme, "paper");
    assert.equal(writes[0].site.name, "Saved");
    assert.equal(
      await page.getByLabel("Site name").inputValue(),
      "Still a draft",
    );
    await choice("沿用实例默认").check();
    await apply.click();
    await page.locator('[data-theme-id=""]').getByText("已选用").waitFor();
    assert.equal(writes[1].extensions.theme, "");
    assert.equal(await apply.isDisabled(), true);
    const cards = page.getByRole("list", { name: "文章信息顺序" });
    const geometry = await cards.getByRole("listitem").evaluateAll((els) =>
      els.map((el) => ({
        y: el.getBoundingClientRect().top,
        overflow: el.scrollWidth - el.clientWidth,
      })),
    );
    assert.equal(
      geometry.filter((item) => item.y === geometry[0].y).length,
      width === 1280 ? 4 : width === 390 ? 2 : 1,
    );
    assert.ok(geometry.every((item) => item.overflow <= 1));
    const move = cards.getByRole("button", { name: "后移 作者" });
    await move.focus();
    await move.press("Enter");
    assert.match(await cards.getByRole("listitem").nth(1).innerText(), /作者/);
    const days = await page
      .getByRole("spinbutton", { name: /过时提醒天数/ })
      .boundingBox();
    const basis = await page.locator("#article-stale-basis").boundingBox();
    assert.ok(
      width === 1280
        ? Math.abs(days.y - basis.y) < 1
        : basis.y > days.y + days.height,
      `Viewport ${width}, days input at ${days.y}, date selector at ${basis.y}`,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    const directory = page.getByRole("navigation", { name: "设置分区导航" });
    const quick = directory.getByRole("button", { name: "快速导航" });
    if (width < 1200) {
      await quick.press("Enter");
      assert.equal(await quick.getAttribute("aria-expanded"), "true");
      await quick.press("Escape");
      assert.equal(await quick.getAttribute("aria-expanded"), "false");
      await quick.click();
    } else {
      assert.equal(await quick.isVisible(), false);
    }
    await directory.getByRole("link", { name: "顶部导航栏" }).click();
    await page.waitForFunction(
      () => document.activeElement?.id === "settings-theme-header-height",
    );
    assert.equal(new URL(page.url()).hash, "#settings-theme-header-height");
    if (width < 1200)
      assert.equal(await quick.getAttribute("aria-expanded"), "false");
    const mobile = page.getByRole("slider", { name: "移动端导航栏高度" });
    const desktop = page.getByRole("slider", { name: "桌面端导航栏高度" });
    assert.equal(await mobile.inputValue(), "56");
    assert.equal(await desktop.inputValue(), "71");
    await mobile.press("Home");
    await mobile.press("ArrowRight");
    await desktop.press("End");
    await page.getByRole("button", { name: "保存更改" }).click();
    await page.waitForFunction(
      () =>
        document.querySelector(".admin-settings-savebar button:last-child")
          ?.disabled,
    );
    assert.equal(writes.at(-1).theme_options.argon.header_height_mobile, 49);
    assert.equal(writes.at(-1).theme_options.argon.header_height_desktop, 120);
    await page.reload();
    assert.equal(await mobile.inputValue(), "49");
    assert.equal(await desktop.inputValue(), "120");
    await choice("Paper").check();
    await apply.click();
    await page.locator('[data-theme-id="paper"]').getByText("已选用").waitFor();
    assert.equal(await mobile.inputValue(), "56");
    assert.equal(await desktop.inputValue(), "71");
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      width,
      "px: theme switching, article controls, section navigation and per-theme header heights passed",
    );
  }
} finally {
  await close();
}

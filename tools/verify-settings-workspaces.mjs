import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const regionNames = [
  "已安装主题",
  "Reading typography and publication presentation",
  "站点部件",
  "高级行为",
  ...Array.from(
    { length: 8 },
    (_, index) =>
      `Additional display configuration and internationalization region ${index + 5}`,
  ),
];
const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {ManagedNodeProvider} from "./src/core/admin/managed-node";
  import {defaultAdminPreferences} from "./src/core/admin/preferences";
  import {SettingsEditorProvider} from "./src/core/settings/editor";
  import {ThemeSettingsHost} from "./src/core/settings/theme-settings-host";
  import {GeneralSaveFrame} from "./src/core/admin/general-settings/save";
  import {NotificationPolicyPage} from "./src/themes/argon/admin/notifications/policy";
  import {SettingsLayout} from "./src/themes/argon/admin/settings/section-navigation";
  import {SettingsSectionCard} from "./src/themes/argon/admin/settings/settings-section-card";
  import "./src/app/globals.css";import "./src/themes/argon/shared.css";import "./src/themes/argon/admin/admin.css";
  const params = new URLSearchParams(location.search);
  const role = params.has("member") ? {role:"user",permissions:{"settings:read":"all","settings:write":"all"}} : {role:"admin"};
  const theme = <ManagedNodeProvider local="web-main" storageKey="fixture" preferences={defaultAdminPreferences}>
    <SettingsEditorProvider><ThemeSettingsHost instanceTheme={params.has("argon") ? "argon" : "paper"}/></SettingsEditorProvider>
  </ManagedNodeProvider>;
  const manyRegions = <SettingsLayout searchable regionNavigation>
    {${JSON.stringify(regionNames)}.map((label, index) => (
      <div data-settings-region={label} key={label}>
        <SettingsSectionCard id={"region-" + (index + 1)} title={"示例分区 " + (index + 1)}>
          <div style={{ minBlockSize: "38vh" }}>
            <label htmlFor={"setting-" + (index + 1)}>示例选项 {index + 1}</label>
            <input id={"setting-" + (index + 1)} className="ui-input"/>
          </div>
        </SettingsSectionCard>
      </div>
    ))}
  </SettingsLayout>;
  createRoot(document.getElementById("root")).render(<AppRouterContext.Provider value={{}}>
    <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}><AdminAccountContext value={{id:"u",...role}}>
      <div className="admin-root" data-surface="admin">{!params.has("standalone") && <header className="admin-header"/>}
      <main className="admin-main"><GeneralSaveFrame>
        {params.has("many-regions") ? manyRegions : params.has("policy") ? <NotificationPolicyPage/> : theme}
      </GeneralSaveFrame></main></div>
    </AdminAccountContext></AdminRequestContext>
  </AppRouterContext.Provider>);
`);
const epoch = "6525f7ff-b61e-47e4-b735-8e6fdba63444";
const ok = (route, data) =>
  route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
async function themeChecks(page) {
  let site = {
    source_epoch: epoch,
    revision: 4,
    delivery: [],
    value: {
      site: { name: "Site", description: "", author: "User" },
      theme: {},
      extensions: { theme: "" },
    },
  };
  let node = {
    node_id: "web-main",
    source_epoch: epoch,
    revision: 7,
    value: {},
    delivery: {
      node_id: "web-main",
      enabled: true,
      desired_revision: 7,
      applied_revision: 7,
      status: "applied",
      applied_at: null,
      error: null,
    },
  };
  const writes = [];
  await page.route("**/content-features/code-v2.css", (route) =>
    route.fulfill({
      path: "public/content-features/code-v2.css",
      contentType: "text/css",
    }),
  );
  await page.route("**/v1/admin/extensions", (r) =>
    ok(r, {
      nodes: [
        {
          node_id: "web-main",
          enabled: true,
          reported_at: null,
          inventory: {
            themes: [
              { id: "argon", title: "Argon", version: "1.1.0" },
              {
                id: "paper",
                title: "Paper",
                version: "2.0.1",
                parent: "argon",
              },
            ],
            pages: { pages: [] },
          },
        },
      ],
    }),
  );
  await page.route("**/v1/admin/frontend-nodes/presence", (r) =>
    ok(r, [
      {
        node_id: "web-main",
        base_url: origin,
        state: "online",
        checked_at: new Date().toISOString(),
      },
    ]),
  );
  await page.route("**/v1/admin/frontend-nodes", (r) =>
    ok(r, { nodes: [node] }),
  );
  await page.route(
    "**/v1/admin/frontend-nodes/web-main/site-overrides",
    (r) => {
      const body = r.request().postDataJSON();
      assert.equal(body.theme_id, "paper");
      assert.equal(body.expected_revision, 7);
      assert.equal(body.overrides.author_tagline, "Node draft");
      node = {
        ...node,
        revision: 8,
        value: { theme_overrides: { paper: body.overrides } },
      };
      writes.push("node");
      return ok(r, node);
    },
  );
  await page.route("**/v1/admin/settings", (r) => {
    if (r.request().method() === "PATCH") {
      const body = r.request().postDataJSON();
      assert.equal(body.expected_revision, 4);
      assert.equal(
        body.value.theme_options.paper.typography.mobile_line_height,
        1.9,
      );
      site = { ...site, revision: 5, value: body.value };
      writes.push("site");
    }
    return ok(r, site);
  });
  await page.goto(origin);
  const groups = page.getByRole("navigation", { name: "主题设置分区" });
  async function checkToolbarClearance() {
    const below =
      page.viewportSize().width === 1280
        ? page.getByRole("heading", { name: "主题设置", exact: true })
        : page.getByRole("button", { name: "快速导航", exact: true });
    const toolbar = await groups.locator("..").boundingBox();
    assert.ok((await below.boundingBox()).y >= toolbar.y + toolbar.height - 1);
  }
  const region = (name) => groups.getByRole("link", { name, exact: true });
  const selected = (name) =>
    groups
      .locator('a[aria-current="location"]')
      .filter({ hasText: name })
      .waitFor();
  await page.getByText("应用到所有已启用的前端节点").waitFor();
  await selected("已安装主题");
  const regionTitles = ["已安装主题", "阅读排版", "站点部件", "高级行为"];
  assert.deepEqual(
    await groups.getByRole("link").allTextContents(),
    regionTitles,
  );
  assert.equal(
    await region("阅读排版").getAttribute("href"),
    "#settings-fonts",
  );
  assert.equal(
    await page.locator("#settings-theme-typography").isVisible(),
    true,
  );
  assert.equal(await page.locator("#settings-wheel-scroll").isVisible(), true);
  await page.getByRole("heading", { name: "Paper 纸张" }).waitFor();
  await checkToolbarClearance();
  if (process.env.THEME_NAV_SCREENSHOT && page.viewportSize().width === 1280) {
    await page.screenshot({ path: process.env.THEME_NAV_SCREENSHOT });
  }
  const search = page.getByRole("combobox", { name: "搜索设置" });
  const searchBounds = await search.boundingBox();
  const menuBounds = await groups.boundingBox();
  if (page.viewportSize().width === 1280) {
    assert.ok(
      Math.abs(
        searchBounds.y +
          searchBounds.height / 2 -
          (menuBounds.y + menuBounds.height / 2),
      ) < 4,
      "Search and section links should share one row on desktop",
    );
  } else {
    assert.ok(searchBounds.y + searchBounds.height <= menuBounds.y + 1);
  }
  await search.focus();
  await page.getByRole("listbox", { name: "设置候选项" }).waitFor();
  for (const title of regionTitles) {
    await page.keyboard.press("Tab");
    const link = region(title);
    assert.ok(
      await link.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        return el === document.activeElement && el.contains(hit);
      }),
      `The focused region must be visible and reachable: ${title}`,
    );
    if (page.viewportSize().width < 480)
      assert.ok((await link.boundingBox()).height >= 44);
  }
  await region("阅读排版").focus();
  await region("阅读排版").press("Enter");
  await selected("阅读排版");
  assert.equal(new URL(page.url()).hash, "#settings-fonts");
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "settings-fonts",
  );
  const targetBounds = await page.locator("#settings-fonts").boundingBox();
  const regionBounds = await groups.boundingBox();
  assert.ok(targetBounds.y >= regionBounds.y + regionBounds.height - 1);
  await search.fill("移动端正文行距");
  const suggestion = page.getByRole("option", { name: /移动端正文行距/ });
  await suggestion.click({ trial: true });
  await search.press("Enter");
  const lineHeight = page.locator("#theme-reading-mobile_line_height");
  await page.waitForFunction(
    () => document.activeElement?.id === "theme-reading-mobile_line_height",
  );
  await selected("阅读排版");
  await lineHeight.fill("1.9");
  if (page.viewportSize().width === 1280) await region("站点部件").click();
  else await region("站点部件").tap();
  await selected("站点部件");
  const nodeSection = page.locator("#settings-node-display");
  await nodeSection
    .getByRole("switch", { name: "作者格言 · 使用节点值" })
    .click();
  await nodeSection
    .getByRole("textbox", { name: "作者格言" })
    .fill("Node draft");
  await region("高级行为").click();
  await selected("高级行为");
  assert.equal(await lineHeight.inputValue(), "1.9");
  await page.evaluate(() =>
    document
      .getElementById("settings-fonts")
      .scrollIntoView({ behavior: "instant" }),
  );
  await selected("阅读排版");
  await page.getByRole("heading", { name: "滚轮惯性" }).waitFor();
  const bar = page.locator(".admin-settings-savebar");
  assert.match(await bar.innerText(), /全站设置 · paper/);
  assert.match(await bar.innerText(), /保存到 web-main · paper/);
  await bar.getByRole("button", { name: "保存更改" }).click();
  await page.waitForFunction(() =>
    document
      .querySelector(".admin-settings-savebar")
      .textContent.includes("版本 5"),
  );
  assert.deepEqual(writes.sort(), ["node", "site"]);
  await page.goto(origin + "/#settings-paper");
  await page.getByRole("heading", { name: "Paper 纸张" }).waitFor();
  await selected("站点部件");
  await page.goto(origin + "/?argon#settings-code");
  await page.locator("#settings-code").waitFor();
  await selected("阅读排版");
  const docRegions = await page
    .locator("[data-settings-section][id]")
    .evaluateAll((cards) =>
      cards
        .map(
          (el) =>
            el.closest("[data-settings-region]")?.dataset.settingsRegion ??
            "高级行为",
        )
        .filter((group, i, all) => i === 0 || group !== all[i - 1]),
    );
  assert.deepEqual(docRegions, [
    "已安装主题",
    "阅读排版",
    "站点部件",
    "高级行为",
  ]);
  assert.equal(await page.locator("#settings-article").isVisible(), true);
  await page.goto(origin + "/?standalone");
  await selected("已安装主题");
  await checkToolbarClearance();
}
async function overflowChecks(page) {
  await page.goto(origin + "/?many-regions");
  const groups = page.getByRole("navigation", { name: "主题设置分区" });
  const search = page.getByRole("combobox", { name: "搜索设置" });
  const more = groups.getByRole("button", { name: "更多分区" });
  const panel = page.getByRole("dialog", { name: "更多分区" });
  const finalLink = panel.getByRole("link", { name: regionNames.at(-1) });
  const firstOverflow = panel.getByRole("link", { name: regionNames[3] });
  await more.waitFor();
  const desktop = page.viewportSize().width === 1280;
  const searchBounds = await search.boundingBox();
  const toolbarBounds = await groups.locator("..").boundingBox();
  const moreBounds = await more.boundingBox();
  assert.ok(
    searchBounds.width >= (desktop ? 140 : toolbarBounds.width - 32),
    "long region names must leave space for the search",
  );
  assert.ok(
    moreBounds.x >= toolbarBounds.x &&
      moreBounds.x + moreBounds.width <= toolbarBounds.x + toolbarBounds.width,
  );
  assert.deepEqual(
    await groups.getByRole("link").allTextContents(),
    regionNames.slice(0, 3),
  );
  await search.fill("示例选项 12");
  await page.getByRole("option", { name: /示例选项 12/ }).waitFor();
  await search.press("Escape");
  if (desktop) await more.press("Enter");
  else await more.tap();
  await panel.waitFor();
  assert.deepEqual(
    await panel.getByRole("link").allTextContents(),
    regionNames.slice(3),
  );
  const panelBounds = await panel.boundingBox();
  assert.ok(
    panelBounds.x >= 0 &&
      panelBounds.y >= 0 &&
      panelBounds.x + panelBounds.width <= page.viewportSize().width + 1 &&
      panelBounds.y + panelBounds.height <= page.viewportSize().height + 1,
  );
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(
    await more.evaluate((button) => button === document.activeElement),
    true,
  );
  await more.press("Enter");
  await firstOverflow.waitFor();
  assert.equal(
    await firstOverflow.evaluate((link) => link === document.activeElement),
    true,
  );
  for (let index = 4; index < regionNames.length; index++)
    await page.keyboard.press("Tab");
  assert.ok(
    await finalLink.evaluate((link) => {
      const row = link.getBoundingClientRect();
      const visibleNode = document.elementFromPoint(
        row.x + row.width / 2,
        row.y + row.height / 2,
      );
      return link === document.activeElement && link.contains(visibleNode);
    }),
    "keyboard focus should scroll the final overflow item into view",
  );
  await page.keyboard.press("Enter");
  await panel.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.id === "region-12");
  assert.equal(new URL(page.url()).hash, "#region-12");
  const destination = await page.locator("#region-12").boundingBox();
  const stickySearch = await groups.locator("..").boundingBox();
  assert.ok(
    destination.y >= stickySearch.y + stickySearch.height - 1,
    "the last region heading stays below the sticky toolbar",
  );
  await more.press("Enter");
  await finalLink.waitFor();
  assert.equal(await finalLink.getAttribute("aria-current"), "location");
}
const events = [
  {
    id: "security.email_verification",
    title: "验证邮箱",
    description: "账号验证",
    delivery_mode: "security_required",
    recipient_mode: "subject",
    email_only: true,
  },
  {
    id: "comment.reply_published",
    title: "评论回复",
    description: "收到回复",
    delivery_mode: "notification",
    recipient_mode: "subject",
    email_only: true,
  },
  {
    id: "task.failed",
    title: "任务失败",
    description: "后台任务失败",
    delivery_mode: "notification",
    recipient_mode: "configurable",
  },
].map((event) => ({ ...event, variables: [] }));
async function policyChecks(page) {
  const profileId = "00000000-0000-4000-8000-000000000099";
  const routes = events.map((event, i) => ({
    id: "00000000-0000-4000-8000-00000000000" + i,
    event_type: event.id,
    recipient_type: i === 2 ? "role" : "subject",
    recipient_value: i === 2 ? "admin" : "subject",
    platform_id: "email",
    mail_profile_id: i === 2 ? profileId : null,
    template_key: "default",
    enabled: true,
  }));
  let state = {
    revision: 2,
    events,
    routes,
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
    deliveries: [],
    templates: [],
    locales: ["zh-CN"],
    site_variables: {},
    email_variables: [],
    mail_brand: {},
  };
  let attempts = 0;
  await page.route("**/v1/admin/settings/mail", (r) =>
    ok(r, {
      revision: 1,
      profiles: [
        {
          id: profileId,
          name: "运维邮箱",
          is_default: false,
          enabled: true,
          value: {},
          password_configured: true,
        },
      ],
    }),
  );
  await page.route("**/v1/admin/notifications/state", (r) => ok(r, state));
  await page.route("**/v1/admin/notifications/routes", (r) => {
    const body = r.request().postDataJSON();
    assert.equal(body.expected_revision, 2);
    assert.equal(body.routes.length, 3);
    for (const route of body.routes)
      assert.equal(route.enabled, route.event_type === events[0].id);
    attempts++;
    if (attempts === 1)
      return r.fulfill({
        status: 409,
        json: { success: false, code: 409, msg: "conflict" },
      });
    state = {
      ...state,
      revision: 3,
      routes: body.routes.map((route, i) => ({
        ...route,
        id: "00000000-0000-4000-8000-00000000000" + i,
      })),
    };
    return ok(r, state);
  });
  await page.goto(
    origin + "/?policy&member#notification-event-security-email-verification",
  );
  await page.getByRole("heading", { name: "验证邮箱" }).waitFor();
  assert.ok(
    await page.getByRole("combobox", { name: "发信配置" }).isDisabled(),
  );
  assert.equal(await page.getByRole("switch").count(), 0);
  await page.getByRole("link", { name: "返回事件列表" }).click();
  assert.match(
    await page
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: "验证邮箱" }) })
      .innerText(),
    /流程必需/,
  );
  const search = page.getByRole("searchbox", { name: "搜索事件" });
  await page
    .getByRole("cell", { name: "指定 · 运维邮箱", exact: false })
    .waitFor();
  await search.fill("账号安全");
  assert.equal(await page.getByRole("table").getByRole("link").count(), 1);
  await search.fill("评论");
  await page.getByRole("link", { name: "评论回复" }).press("Enter");
  await page.getByRole("switch", { name: "启用通知规则" }).click();
  await page.getByRole("link", { name: "返回事件列表" }).click();
  assert.equal(await search.inputValue(), "评论");
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent),
    "评论回复",
  );
  await search.fill("失败");
  await page.getByRole("link", { name: "任务失败" }).click();
  await page.getByRole("switch", { name: "启用通知规则" }).click();
  await page.goBack();
  await search.waitFor();
  assert.equal(await search.inputValue(), "失败");
  await page.goForward();
  await page.getByRole("heading", { name: "任务失败" }).waitFor();
  assert.equal(
    await page
      .getByRole("switch", { name: "启用通知规则" })
      .getAttribute("aria-checked"),
    "false",
  );
  const save = page.getByRole("button", { name: "保存更改" });
  await save.click();
  await page.getByText(/策略已在其他窗口修改/).waitFor();
  await save.click();
  await page.getByText("通知策略已保存。").waitFor();
  assert.equal(attempts, 2);
}
try {
  for (const width of [1280, 390, 320]) {
    for (const check of [themeChecks, policyChecks, overflowChecks]) {
      const page = await browser.newPage({
        viewport: { width, height: check === overflowChecks ? 570 : 800 },
        hasTouch: width < 480,
        reducedMotion: "reduce",
      });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.setDefaultTimeout(5500);
      try {
        await check(page);
        assert.deepEqual(errors, []);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      } catch (e) {
        console.error(
          errors,
          (await page.locator("body").innerText()).slice(0, 1600),
        );
        throw e;
      }
      await page.close();
      console.log(width + "px " + check.name + " passed");
    }
  }
} finally {
  await close();
}

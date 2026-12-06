/** Exercise the workspace drawer in the entry document and an opaque node frame. */
import assert from "node:assert/strict";
import english from "../src/core/i18n/en.json" with { type: "json" };
import { openBrowserFixture } from "./fixtures/browser.mjs";

const nodeId = "web-remote-with-a-long-production-node-name";
const loadingHint = "正在准备页面数据和显示状态，完成后会自动继续。";
const { browser, origin, close } = await openBrowserFixture(`
  import {useState} from "react";
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {PathnameContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
  import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
  import {ManagedNodeProvider} from "./src/core/admin/managed-node";
  import {defaultAdminPreferences} from "./src/core/admin/preferences";
  import {LocaleProvider} from "./src/core/i18n/provider";
  import {AdminPluginRuntimeContext,useAdminPluginRuntime} from "./src/core/plugins/runtime/context";
  import {GeneralDirectoryProvider} from "./src/core/admin/general-settings/page";
  import {AdminShell} from "./src/themes/argon/admin/layout/admin-shell";
  import {AdminRouteState} from "./src/themes/argon/admin/components/route-state";
  import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";
  const user = {id:"fixture",role:"admin",permissions:{},username:"fixture", display_name:"管理员"};
  const parentOrigin = self !== parent ? location.origin : null;
  function Workspace() {
    const runtime = useAdminPluginRuntime();
    const [pathname, navigate] = useState("/admin");
    // The fixture supplies Next's route transition while the real drawer handles its link click.
    const follow = (event) => {
      const link = event.target.closest(".admin-mobile-drawer a");
      if (link) { event.preventDefault(); navigate(link.pathname); }
    };
    return <AppRouterContext.Provider value={{push:navigate,replace:navigate,prefetch(){}}}>
      <PathnameContext.Provider value={pathname}>
        <AdminAccountContext.Provider value={user}>
          <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
            <ManagedNodeProvider local="${nodeId}" parentOrigin={parentOrigin}
              storageKey="drawer-fixture" preferences={defaultAdminPreferences}>
              <AdminPluginRuntimeContext value={{...runtime,catalog:{revision:"fixture",plugins:[],disabled:[],errors:[]}}}><GeneralDirectoryProvider><ToastProvider><div onClickCapture={follow}>
                <AdminShell user={user} parentOrigin={parentOrigin}
                  siteBrand={{name:"工作台与内容管理",icon_url:null}}
                  preferences={defaultAdminPreferences} onPreferencesChange={() => {}} onSignOut={async()=>{}}>
                  <div data-fixture-path={pathname} style={{minHeight:"150vh"}}><AdminRouteState /></div>
                </AdminShell>
              </div></ToastProvider></GeneralDirectoryProvider></AdminPluginRuntimeContext>
            </ManagedNodeProvider>
          </AdminRequestContext.Provider>
        </AdminAccountContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>;
  }
  const params = new URLSearchParams(location.search);
  const locale = params.get("locale") || "zh-CN";
  const translations = {admin:{[locale]:{[${JSON.stringify(loadingHint)}]:params.get("message")}}};
  createRoot(document.getElementById("root")).render(
    <LocaleProvider initial={locale} initialUI={params.get("fallback") || "zh-CN"}
      translations={translations} privateUI><Workspace/></LocaleProvider>
  );
`);

try {
  for (const width of [320, 390]) {
    for (const remote of [false, true]) {
      const page = await browser.newPage({
        viewport: { width, height: 580 },
        reducedMotion: "reduce",
        hasTouch: true,
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/v1/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        const directory = path.endsWith("/general-settings");
        if (!directory && !path.endsWith("/presence"))
          return route.fulfill({ status: 503 });
        return route.fulfill({
          headers: {
            "access-control-allow-origin":
              route.request().headers().origin ?? origin,
            "access-control-allow-credentials": "true",
          },
          json: {
            success: true,
            code: 200,
            msg: "ok",
            data: directory
              ? {
                  node_id: nodeId,
                  source_epoch: "dc31275d-f6fb-4eaf-8e27-b20004e71904",
                  pages: [],
                  sources: {},
                }
              : [
                  {
                    node_id: nodeId,
                    state: "online",
                    base_url: origin,
                    checked_at: new Date().toISOString(),
                    reported_at: null,
                  },
                ],
          },
        });
      });
      if (remote) {
        await page.route("**/sandbox", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100vw;height:100dvh;border:0}</style><iframe title="Node workspace" sandbox="allow-scripts allow-forms allow-downloads allow-popups" src="${origin}/"></iframe>`,
          }),
        );
      }
      await page.goto(remote ? origin + "/sandbox" : origin);
      const workspace = remote ? page.frameLocator("iframe") : page;
      const opener = workspace.getByRole("button", { name: "打开后台导航" });
      const drawer = workspace.getByRole("dialog", { name: "后台导航" });
      await opener.waitFor();
      const header = workspace.locator(".admin-header");
      assert.match(await header.innerText(), new RegExp(nodeId));
      assert.ok((await header.locator("button:visible").count()) >= 5);
      await opener.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
        if (!button.contains(hit) || rect.width < 44 || rect.height < 44)
          throw new Error("Mobile drawer trigger is covered or too small");
        const switcher = document
          .getElementById("admin-managed-node")
          .getBoundingClientRect();
        if (switcher.left < rect.right || switcher.width < 44)
          throw new Error("Node selector overlaps the drawer or is too small");
        if (document.documentElement.scrollWidth > innerWidth)
          throw new Error("Mobile workspace overflows horizontally");
        if (
          getComputedStyle(document.documentElement).scrollPaddingTop !== "72px"
        )
          throw new Error("Workspace anchor offset changed");
      });
      const hint = workspace.locator(
        "[data-fixture-path] .admin-route-state > p",
      );
      await hint.waitFor();
      const clauseLines = () =>
        hint.evaluate((paragraph) => {
          const text = document
            .createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
            .nextNode();
          const comma = text.textContent.indexOf("，") + 1;
          if (!comma) throw new Error("Missing loading hint clause");
          const first = document.createRange();
          first.setStart(text, 0);
          first.setEnd(text, comma);
          const second = document.createRange();
          second.setStart(text, comma);
          second.setEnd(text, text.length);
          return [
            first.getClientRects().length,
            second.getClientRects().length,
            first.getBoundingClientRect().top ===
              second.getBoundingClientRect().top,
          ];
        });
      if (width === 320) assert.deepEqual(await clauseLines(), [1, 1, false]);
      if (remote)
        assert.equal(await opener.evaluate(() => self.origin), "null");
      await opener.tap();
      await drawer.waitFor();
      assert.equal(await opener.getAttribute("aria-expanded"), "true");
      await page.keyboard.press("Tab");
      assert.ok(
        await drawer.evaluate((dialog) =>
          dialog.contains(document.activeElement),
        ),
      );
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      assert.ok(
        await opener.evaluate((button) => document.activeElement === button),
      );
      await opener.tap();
      const closeButton = drawer.getByRole("button", { name: "关闭后台导航" });
      await closeButton.tap();
      await drawer.waitFor({ state: "hidden" });
      await opener.tap();
      await page.setViewportSize({ width: 1000, height: 580 });
      await drawer.waitFor({ state: "hidden" });
      assert.deepEqual(await clauseLines(), [1, 1, true]);
      await page.setViewportSize({ width, height: 580 });
      await opener.tap();
      const destination = drawer
        .locator('a.admin-nav-link:not([href="/admin"]):visible')
        .first();
      const href = await destination.getAttribute("href");
      await destination.tap();
      await drawer.waitFor({ state: "hidden" });
      await workspace.locator('[data-fixture-path="' + href + '"]').waitFor();
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        `PASS ${width}px ${remote ? "opaque workspace" : "entry workspace"} drawer`,
      );
    }
  }
  const page = await browser.newPage({ viewport: { width: 320, height: 580 } });
  const japanese = "ページの準備中です。準備ができると自動的に続行します。";
  const korean =
    "페이지를 준비하고 있습니다. 준비가 끝나면 자동으로 계속합니다.";
  const traditional = "正在準備頁面資料和顯示狀態，完成後會自動繼續。";
  for (const [params, expectedLocale, text] of [
    [{ locale: "en", fallback: "en" }, "en", english[loadingHint]],
    [{ locale: "ja", message: japanese }, "ja", japanese],
    [{ locale: "ko", message: korean }, "ko", korean],
    [
      { locale: "zh-Hant", fallback: "en", message: traditional },
      "zh-Hant",
      traditional,
    ],
    [{ locale: "fr", fallback: "zh-CN" }, "zh-CN", loadingHint],
    [{ locale: "fr", fallback: "en" }, "en", english[loadingHint]],
  ]) {
    await page.goto(origin + "/?" + new URLSearchParams(params));
    const hint = page.locator(".admin-route-state > p");
    await hint.waitFor();
    const centered = await hint.evaluate((description) => {
      const card = description.parentElement;
      const indicator = card.querySelector(".admin-status-indicator");
      const spinner = indicator.getBoundingClientRect();
      const panel = card.getBoundingClientRect();
      return (
        Math.abs(spinner.x + spinner.width / 2 - panel.x - panel.width / 2) <
          1 && spinner.bottom < description.getBoundingClientRect().top
      );
    });
    assert.ok(
      centered,
      "the workspace spinner is centered above the loading description",
    );
    assert.equal(await hint.textContent(), text);
    const layout = await hint.evaluate((paragraph) => {
      const message = document
        .createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
        .nextNode().parentElement;
      return {
        language: message.closest("[lang]").lang,
        wrapping: getComputedStyle(message).wordBreak,
        fits: paragraph.scrollWidth <= paragraph.clientWidth,
      };
    });
    assert.deepEqual(
      layout,
      {
        language: expectedLocale,
        wrapping: expectedLocale.startsWith("zh") ? "keep-all" : "normal",
        fits: true,
      },
      JSON.stringify(params),
    );
  }
  await page.close();
  console.log(
    "PASS localized loading hints and missing translation fallbacks at 320px",
  );
} finally {
  await close();
}

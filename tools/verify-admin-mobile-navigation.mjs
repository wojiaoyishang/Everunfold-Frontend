/** Exercise the workspace drawer in the entry document and an opaque node frame. */
import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const nodeId = "web-remote-with-a-long-production-node-name";
const { browser, origin, close } = await openBrowserFixture(`
  import {useState} from "react";
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {PathnameContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
  import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
  import {ManagedNodeProvider} from "./src/core/admin/managed-node";
  import {defaultAdminPreferences} from "./src/core/admin/preferences";
  import {AdminPluginRuntimeContext,useAdminPluginRuntime} from "./src/core/plugins/runtime/context";
  import {GeneralDirectoryProvider} from "./src/core/admin/general-settings/page";
  import {AdminShell} from "./src/themes/argon/admin/layout/admin-shell";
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
                  <div data-fixture-path={pathname} style={{minHeight:"150vh"}} />
                </AdminShell>
              </div></ToastProvider></GeneralDirectoryProvider></AdminPluginRuntimeContext>
            </ManagedNodeProvider>
          </AdminRequestContext.Provider>
        </AdminAccountContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>;
  }
  createRoot(document.getElementById("root")).render(<Workspace/>);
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
} finally {
  await close();
}

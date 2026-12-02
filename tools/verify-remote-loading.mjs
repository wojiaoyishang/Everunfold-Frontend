/** Isolated browser smoke for remote workspace switching with a deferred reply. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {ManagedNodeProvider} from "./src/core/admin/managed-node";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {NodeSwitcher} from "./src/themes/argon/admin/layout/node-switcher";
      import {WorkspaceSurface} from "./src/themes/argon/admin/layout/remote-workspace";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const account = {id:"test", role:"admin", must_change_password:false};
      const request = {baseUrl:location.origin, csrfToken:"fixture"};
      const preferences = {...defaultAdminPreferences, motion:"system"};
      createRoot(document.querySelector("#root")).render(
        <AppRouterContext.Provider value={{replace(){}}}>
          <AdminAccountContext.Provider value={account}>
            <AdminRequestContext.Provider value={request}>
              <ManagedNodeProvider local="web-remote" storageKey="fixture" preferences={preferences}>
                <WorkspaceSurface preferences={preferences} onSignOut={async()=>{}}>
                  <div className="admin-root" data-surface="admin" data-node-transition-content>
                    <NodeSwitcher />
                  </div>
                </WorkspaceSurface>
              </ManagedNodeProvider>
            </AdminRequestContext.Provider>
          </AdminAccountContext.Provider>
        </AppRouterContext.Provider>);`);
try {
  for (const width of [1280, 390]) {
    const reducedMotion = width === 390 ? "reduce" : "no-preference";
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      reducedMotion,
    });
    const errors = [];
    let tickets = 0;
    const failFirst = Promise.withResolvers();
    const loadFrame = Promise.withResolvers();
    page.on("pageerror", (error) => errors.push(error.message));
    const reply = (route, data) =>
      route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
    await page.route("**/v1/admin/frontend-nodes/presence", (route) =>
      reply(route, [
        {
          node_id: "web-remote",
          base_url: "",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
        {
          node_id: "remote",
          base_url: "",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
      ]),
    );
    await page.route("**/remote/workspace-session", async (route) => {
      assert.equal(route.request().headers()["x-csrf-token"], "fixture");
      if (++tickets === 1) {
        await failFirst.promise;
        return route.fulfill({ status: 503, body: "fixture unavailable" });
      }
      return reply(route, { ticket: "fixture-ticket" });
    });
    await page.route("**/__workspace/open", (route) =>
      route.fulfill({
        json: { session: "s".repeat(43), assets: "a".repeat(43) },
      }),
    );
    await page.route("**/admin?__ew_frame=*", async (route) => {
      await loadFrame.promise;
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<!doctype html><h1>Fixture workspace</h1><script>parent.postMessage(
          {type:"everunfold:workspace-state", node:"remote", path:"/admin"}, "*");</script>`,
      });
    });
    await page.goto(origin);
    await page.addStyleTag({
      content: `@font-face {
        font-family: "Node metric fixture";
        src: local("DejaVu Sans"), local("Arial"), local("Helvetica");
        ascent-override: 115%;
        descent-override: 12%;
      }`,
    });
    await page.evaluate(() =>
      document.fonts.load('bold 12px "Node metric fixture"'),
    );
    const chooser = page.getByRole("combobox", { name: /管理节点/ });
    const presence = page.getByRole("option", { name: /^remote/ });
    await chooser.locator('i[data-state="online"]').waitFor();
    await chooser.press("Enter");
    await presence.waitFor();
    for (const control of [chooser, presence]) {
      // Measure the lowercase glyph band on the first baseline, including
      // system fonts whose visible text sits off-center inside the line box.
      for (const font of ["inherit", "serif", '"Node metric fixture"']) {
        const offset = await control.evaluate((el, font) => {
          const name = el.querySelector("strong");
          const item = name.parentElement;
          item.style.fontFamily = font;
          const probe = document.createElement("span");
          probe.style.cssText =
            "display:inline-block;width:0;height:1ex;vertical-align:baseline";
          name.prepend(probe);
          const text = probe.getBoundingClientRect();
          const dot = item.querySelector("i").getBoundingClientRect();
          probe.remove();
          item.style.removeProperty("font-family");
          return dot.y + dot.height / 2 - (text.y + text.height / 2);
        }, font);
        assert.ok(
          Math.abs(offset) <= 0.75,
          `node dot at text midline (${font}): ${offset}px`,
        );
      }
    }
    await chooser.press("ArrowDown");
    await chooser.press("Enter");
    const waiting = page.getByRole("status").getByText("等待远程服务器响应……");
    await waiting.waitFor();
    assert.ok((await waiting.boundingBox()).height >= 14);
    await page.waitForFunction(
      () => document.activeElement?.id === "admin-managed-node",
    );
    const indicator = page
      .getByRole("status")
      .filter({ hasText: "等待远程服务器响应……" })
      .locator(".ui-loading-spinner");
    assert.equal(await indicator.getAttribute("aria-hidden"), "true");
    const arc = indicator.locator(".ui-loading-ring-line");
    const animation = await arc.evaluate(
      (element) => getComputedStyle(element).animationName,
    );
    if (reducedMotion === "reduce") {
      assert.equal(animation, "none");
      assert.ok(
        await indicator.isVisible(),
        "reduced motion retains a static loading icon",
      );
    } else {
      assert.match(animation, /ui-ring-turn/);
      assert.match(animation, /ui-ring-sweep/);
    }
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const screenshot = join(tmpdir(), `everunfold-remote-loading-${width}.png`);
    await page.screenshot({ path: screenshot });
    failFirst.resolve();
    await page.getByRole("alert").waitFor();
    await waiting.waitFor({ state: "hidden" });
    const frameRequest = page.waitForRequest("**/admin?__ew_frame=*");
    await page.getByRole("button", { name: "重新连接" }).press("Enter");
    await frameRequest;
    await waiting.waitFor();
    loadFrame.resolve();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await waiting.waitFor({ state: "hidden" });
    assert.equal(tickets, 2);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `${width}px: keyboard, loading label, motion policy, failure and retry passed (${screenshot})`,
    );
  }
} finally {
  await close();
}

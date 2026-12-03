/** Isolated browser smoke for remote workspace switching with a deferred reply. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { openBrowserFixture } from "./fixtures/browser.mjs";

const peerIP = "2001:0db8:1234:5678:90ab:cdef:ffff:0018";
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
    const firstPresence = Promise.withResolvers();
    const failFirst = Promise.withResolvers();
    const loadFrame = Promise.withResolvers();
    page.on("pageerror", (error) => errors.push(error.message));
    const reply = (route, data) =>
      route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
    await page.route("**/v1/admin/frontend-nodes/presence", async (route) => {
      assert.match(route.request().headers().accept, /connection-ip=1/);
      await firstPresence.promise;
      return reply(route, [
        {
          node_id: "web-remote",
          connection_ip: "192.0.2.24",
          base_url: "https://node.example.test",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
        {
          node_id: "remote",
          connection_ip: peerIP,
          base_url: "https://node.example.test",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
      ]);
    });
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
    await chooser.locator('i[data-state="unknown"]').waitFor();
    const initialBox = await chooser.boundingBox();
    firstPresence.resolve();
    await chooser.locator('i[data-state="online"]').waitFor();
    assert.deepEqual(
      await chooser.boundingBox(),
      initialBox,
      "presence update moved the selector",
    );
    await chooser.press("Enter");
    await presence.waitFor();
    assert.ok((await presence.innerText()).includes(peerIP));
    assert.ok(
      !(await page.getByRole("listbox").innerText()).includes(
        "node.example.test",
      ),
    );
    const options = page.getByRole("option");
    const [first, second] = await options.evaluateAll((elements) =>
      elements.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    assert.equal(first.x, second.x);
    assert.ok(second.y >= first.y + first.height);
    assert.ok(first.height <= 56 && second.height <= 70, "compact option rows");
    assert.ok(
      await presence.evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    assert.ok(initialBox.width <= 160, "compact node trigger");
    const listbox = page.getByRole("listbox");
    const box = await listbox.boundingBox();
    assert.ok(box.width <= 240 && box.x >= 0 && box.x + box.width <= width);
    assert.equal(
      await listbox.evaluate((el) => getComputedStyle(el).opacity),
      "1",
    );
    assert.match(
      await listbox.evaluate((el) => getComputedStyle(el).backgroundColor),
      /^rgb\(/,
    );
    assert.match(await options.first().innerText(), /本机/);
    for (const control of [chooser, presence]) {
      for (const font of ["inherit", "serif", '"Node metric fixture"']) {
        const offset = await control.evaluate((el, font) => {
          const dot = el.querySelector("i");
          const name = el.querySelector("strong");
          name.style.fontFamily = font;
          const text = name.getBoundingClientRect();
          const circle = dot.getBoundingClientRect();
          name.style.removeProperty("font-family");
          return circle.y + circle.height / 2 - (text.y + text.height / 2);
        }, font);
        assert.ok(Math.abs(offset) <= 0.75, `node row alignment (${font})`);
      }
    }
    await chooser.press("Escape");
    assert.equal(
      await page
        .locator("#admin-managed-node-options")
        .evaluate((el) => el.getClientRects().length),
      0,
      "closing the node list removes it from view immediately",
    );
    await chooser.press("Enter");
    await presence.waitFor();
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
    assert.equal(await indicator.locator("circle").count(), 1);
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

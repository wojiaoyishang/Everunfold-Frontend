/** Isolated browser smoke for remote workspace switching with a deferred reply. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { openBrowserFixture } from "./fixtures/browser.mjs";

const peerIP = "2001:0db8:1234:5678:90ab:cdef:ffff:0018";

async function assertNodeDotAlignment(control, font = "inherit") {
  const offset = await control.evaluate((el, font) => {
    const dot = el.querySelector("strong [data-state]");
    const name = el.querySelector("strong");
    name.style.fontFamily = font;
    const xHeight = document.createElement("span");
    xHeight.style.cssText =
      "display:inline-block;width:0;height:1ex;vertical-align:baseline";
    name.append(xHeight);
    const text = xHeight.getBoundingClientRect();
    const circle = dot.getBoundingClientRect();
    xHeight.remove();
    name.style.removeProperty("font-family");
    return circle.y + circle.height / 2 - (text.y + text.height / 2);
  }, font);
  assert.ok(
    Math.abs(offset) <= 0.75,
    `node text alignment (${font}): ${offset}`,
  );
}

const { browser, origin, close } = await openBrowserFixture(`
      import {createRoot} from "react-dom/client";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import {AdminAccountContext, AdminRequestContext} from "./src/core/admin/account-context";
      import {ManagedNodeProvider} from "./src/core/admin/managed-node";
      import {defaultAdminPreferences} from "./src/core/admin/preferences";
      import {Icon} from "./src/themes/argon/components/icon";
      import {LoadingRing} from "./src/themes/argon/components/ui/loading-ring";
      import {NodeSwitcher} from "./src/themes/argon/admin/layout/node-switcher";
      import {WorkspaceSurface} from "./src/themes/argon/admin/layout/remote-workspace";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      const account = {id:"test", role:"admin", must_change_password:false};
      const request = {baseUrl:location.origin, csrfToken:"fixture"};
      const preferences = {...defaultAdminPreferences, motion:"system"};
      function LoadingControls() {
        return <div className="admin-root" data-surface="admin" style={{padding:16}}>
          <div data-loading-controls style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <button className="admin-button"><Icon name="refresh" busy/><span>刷新状态</span></button>
            <button className="admin-button admin-button-primary"><LoadingRing size={17}/><span>保存更改</span></button>
            <button className="admin-button admin-action-button" data-tone="danger"><Icon name="trash" busy/><span>删除文件</span></button>
            <button className="admin-button" style={{color:"#1c746a"}}><LoadingRing size={12}/><span>同步资源</span></button>
          </div>
          <div data-progress style={{position:"relative",width:32,height:32}}>
            <LoadingRing progress={0.4}/>
          </div>
        </div>;
      }
      createRoot(document.querySelector("#root")).render(location.search === "?controls" ? <LoadingControls/> : (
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
        </AppRouterContext.Provider>));`);
try {
  for (const width of [1280, 390]) {
    const touch = width === 390;
    const reducedMotion = touch ? "reduce" : "no-preference";
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      isMobile: touch,
      hasTouch: touch,
      reducedMotion,
    });
    const errors = [];
    let tickets = 0;
    let presenceReplies = 0;
    const firstPresence = Promise.withResolvers();
    const failFirst = Promise.withResolvers();
    const loadFrame = Promise.withResolvers();
    page.on("pageerror", (error) => errors.push(error.message));
    const reply = (route, data) =>
      route.fulfill({ json: { success: true, code: 200, msg: "ok", data } });
    await page.route("**/v1/admin/frontend-nodes/presence", async (route) => {
      assert.match(route.request().headers().accept, /connection-ip=1/);
      await firstPresence.promise;
      const nodes = [
        {
          node_id: "remote",
          connection_ip: peerIP,
          base_url: "https://node.example.test",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
        {
          node_id: "web-remote",
          connection_ip: "192.0.2.24",
          base_url: "https://node.example.test",
          state: "online",
          checked_at: "2026-11-30T00:00:00Z",
          reported_at: null,
        },
      ];
      return reply(route, ++presenceReplies === 1 ? nodes : nodes.reverse());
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
    await page.goto(origin + "?controls");
    const controls = page.locator("[data-loading-controls]");
    await controls.waitFor();
    const measurements = await controls
      .locator("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const svg = button.querySelector("svg");
          const circle = svg.querySelector("circle");
          const text = button.querySelector("span");
          const icon = svg.getBoundingClientRect();
          const label = text.getBoundingClientRect();
          return {
            stroke: getComputedStyle(circle).stroke,
            text: getComputedStyle(text).color,
            strokeWidth: getComputedStyle(circle).strokeWidth,
            paintedSamples: Array.from({ length: 24 }, (_, i) =>
              circle.isPointInStroke(
                circle.getPointAtLength((circle.getTotalLength() * i) / 24),
              ),
            ).filter(Boolean).length,
            centerOffset:
              icon.y + icon.height / 2 - (label.y + label.height / 2),
            square: icon.width === icon.height && icon.width > 0,
          };
        }),
      );
    assert.equal(measurements.length, 4);
    assert.equal(new Set(measurements.map((sample) => sample.text)).size, 4);
    for (const sample of measurements) {
      assert.equal(sample.stroke, sample.text);
      assert.equal(sample.strokeWidth, "1.5px");
      assert.ok(
        sample.paintedSamples >= 11 && sample.paintedSamples <= 22,
        "visible gap in the arc",
      );
      assert.ok(Math.abs(sample.centerOffset) <= 0.5 && sample.square);
    }
    const progress = page.locator("[data-progress] svg");
    assert.equal(await progress.locator("circle").count(), 2);
    const percentageArc = await progress
      .locator(".ui-loading-ring-line")
      .evaluate((line) => ({
        offset: getComputedStyle(line).strokeDashoffset,
        animation: getComputedStyle(line).animationName,
      }));
    assert.deepEqual(percentageArc, { offset: "60px", animation: "none" });
    await controls.screenshot({
      path: join(tmpdir(), `everunfold-loading-controls-${width}.png`),
    });
    await page.clock.install();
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
    await chooser.locator('[data-state="unknown"]').waitFor();
    await assertNodeDotAlignment(chooser);
    const chooserLayout = () =>
      chooser.evaluate((el) => ({
        x: el.offsetLeft,
        y: el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      }));
    const initialBox = await chooserLayout();
    if (touch) await chooser.tap();
    else await chooser.press("Enter");
    const options = page.getByRole("option");
    const selected = page.getByRole("option", { selected: true });
    await selected.waitFor();
    assert.equal(await options.count(), 1);
    assert.match(await selected.innerText(), /^web-remote/);
    firstPresence.resolve();
    await chooser.locator('[data-state="online"]').waitFor();
    assert.deepEqual(
      await chooserLayout(),
      initialBox,
      "presence update moved the selector",
    );
    await presence.waitFor();
    assert.equal(await options.count(), 2);
    assert.match(await options.first().innerText(), /^remote/);
    assert.match(await selected.innerText(), /^web-remote/);
    assert.equal(
      await chooser.getAttribute("aria-activedescendant"),
      await selected.getAttribute("id"),
      "a late presence response must keep the open menu focused on the selected node",
    );
    assert.equal(await presence.getAttribute("data-highlighted"), "false");
    assert.ok((await presence.innerText()).includes(peerIP));
    assert.ok(
      !(await page.getByRole("listbox").innerText()).includes(
        "node.example.test",
      ),
    );
    const [first, second] = await options.evaluateAll((elements) =>
      elements.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    assert.equal(first.x, second.x);
    assert.ok(second.y >= first.y + first.height);
    assert.ok(first.height <= 70 && second.height <= 56, "compact option rows");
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
    assert.match(await selected.innerText(), /本机/);
    const background = (option) =>
      option.evaluate((element) => getComputedStyle(element).backgroundColor);
    const selectedBackground = await background(selected);
    const otherBackground = await background(presence);
    assert.notEqual(selectedBackground, otherBackground);
    if (touch) {
      await presence.dispatchEvent("pointermove", { pointerType: "touch" });
    } else {
      await presence.hover();
    }
    assert.equal(await background(selected), selectedBackground);
    assert.equal(await background(presence), otherBackground);
    assert.equal(
      await chooser.getAttribute("aria-activedescendant"),
      await selected.getAttribute("id"),
    );
    if (!touch) {
      await chooser.press("ArrowDown");
      assert.equal(await presence.getAttribute("data-highlighted"), "true");
      await page.clock.fastForward(31_000);
      await page.waitForFunction(
        () =>
          document
            .querySelector("#admin-managed-node-options > :first-child")
            ?.getAttribute("aria-selected") === "true",
      );
      assert.equal(await presence.getAttribute("data-highlighted"), "true");
      assert.equal(
        await chooser.getAttribute("aria-activedescendant"),
        await presence.getAttribute("id"),
        "polling must preserve the keyboard target independently of the selection",
      );
    }
    for (const control of [chooser, presence]) {
      for (const font of ["inherit", "serif", '"Node metric fixture"'])
        await assertNodeDotAlignment(control, font);
    }
    await chooser.press("Escape");
    assert.equal(
      await page
        .locator("#admin-managed-node-options")
        .evaluate((el) => el.getClientRects().length),
      0,
      "closing the node list removes it from view immediately",
    );
    if (touch) {
      await chooser.tap();
      await presence.tap();
    } else {
      await chooser.press("Enter");
      await presence.waitFor();
      await chooser.press("ArrowDown");
      assert.equal(
        await chooser.getAttribute("aria-activedescendant"),
        await presence.getAttribute("id"),
      );
      assert.notEqual(
        await presence.evaluate(
          (element) => getComputedStyle(element).boxShadow,
        ),
        "none",
      );
      await chooser.press("Enter");
    }
    const waiting = page.getByRole("status").getByText("等待远程服务器响应……");
    await waiting.waitFor();
    assert.ok((await waiting.boundingBox()).height >= 14);
    await page.waitForFunction(
      () => document.activeElement?.id === "admin-managed-node",
    );
    if (touch) {
      await chooser.tap();
      const entry = page.getByRole("option", { name: /^web-remote/ });
      assert.equal(await presence.getAttribute("aria-selected"), "true");
      assert.equal(await entry.getAttribute("aria-selected"), "false");
      await entry.dispatchEvent("pointermove", { pointerType: "touch" });
      assert.equal(await background(presence), selectedBackground);
      assert.equal(await background(entry), otherBackground);
      await chooser.tap();
    }
    await assertNodeDotAlignment(chooser);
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

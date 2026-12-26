import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

// The browser's visual viewport and the keyboard edge can move independently.
async function verifyMobileWriting(page, active, by) {
  const source = active.locator(".cm-content");
  const gutter = active.locator(".cm-lineNumbers");
  const dock = active.getByRole("group", {
    name: "写作工具",
    includeHidden: true,
  });
  const checkDock = async (edge) => {
    const bottom = await dock.evaluate(
      (el) => el.getBoundingClientRect().bottom,
    );
    assert.ok(
      Math.abs(bottom - edge) < 1,
      `Toolbar ends at ${bottom}, expected ${edge}`,
    );
  };
  await dock.waitFor();
  assert.equal(await page.locator("[contenteditable]:focus").count(), 0);
  assert.equal(await gutter.isVisible(), false);
  const keyboard = async (
    height,
    offsetTop,
    scale = 1,
    edge = height + offsetTop,
  ) => {
    await page.evaluate(
      (values) => {
        for (const [name, value] of Object.entries(values))
          Object.defineProperty(visualViewport, name, {
            configurable: true,
            value,
          });
        visualViewport.dispatchEvent(new Event("resize"));
        visualViewport.dispatchEvent(new Event("scroll"));
      },
      { height, offsetTop, scale },
    );
    await page.waitForFunction((expected) => {
      const block = document.querySelector("[data-writing-block]");
      const area = block
        .querySelector("[data-writing-content]")
        .getBoundingClientRect();
      const recorded =
        parseFloat(
          getComputedStyle(block).getPropertyValue("--writing-height"),
        ) + visualViewport.offsetTop;
      return (
        Math.abs(recorded - expected) < 1 &&
        (expected >= 750 || area.bottom >= window.innerHeight - 1) &&
        Math.abs(block.getBoundingClientRect().top - visualViewport.offsetTop) <
          1
      );
    }, edge);
    assert.equal(await dock.isVisible(), edge >= 750);
    assert.ok(await dock.evaluate((el) => el.scrollWidth <= el.clientWidth));
  };
  const visibleCaret = () =>
    page.waitForFunction(() => {
      const selection = getSelection();
      if (!selection.rangeCount) return false;
      const caret = selection.getRangeAt(0).getBoundingClientRect();
      const area = document
        .querySelector("[data-writing-block] [data-writing-content]")
        .getBoundingClientRect();
      return (
        caret.height > 0 &&
        caret.top >= area.top &&
        caret.bottom <=
          Math.min(
            area.bottom,
            visualViewport.height + visualViewport.offsetTop,
            navigator.virtualKeyboard?.boundingRect.top || Infinity,
          )
      );
    });
  await source.tap();
  await keyboard(431, 0, 0.99999994);
  await page.keyboard.insertText(
    "雨后湖边，杨柳依依。\n\n".repeat(32) + "文章末尾",
  );
  await visibleCaret();
  await keyboard(850, 0);
  await page.keyboard.press("Control+End");
  await keyboard(410, 55);
  await visibleCaret();
  if (page.viewportSize().width === 390) {
    assert.equal(
      await page.evaluate(() => navigator.virtualKeyboard.overlaysContent),
      true,
    );
    const moveKeyboard = async (top) => {
      await page.evaluate(async (y) => {
        const vk = navigator.virtualKeyboard;
        Object.defineProperty(vk, "boundingRect", {
          configurable: true,
          value: y
            ? new DOMRect(0, y, innerWidth, innerHeight - y)
            : new DOMRect(),
        });
        vk.dispatchEvent(new Event("geometrychange"));
        await new Promise(requestAnimationFrame);
      }, top);
    };
    // The second opening keeps focus. The visual viewport ends one browser
    // toolbar above the reported keyboard, then expands to overlay mode.
    await moveKeyboard(525);
    await dock.waitFor({ state: "hidden" });
    await keyboard(850, 0, 1, 525);
    await moveKeyboard(388);
    assert.equal(await dock.isVisible(), false);
    await visibleCaret();
    // A stale bottom toolbar measurement must not clip the 55px below
    // the reported keyboard edge. The last caret still needs to scroll up.
    await keyboard(333, 0, 1, 388);
    await page.keyboard.press("Control+End");
    await visibleCaret();
    await keyboard(850, 0, 1, 388);
    await moveKeyboard(0);
    await checkDock(850);
  } else {
    await keyboard(850, 0);
    // Back can hide the IME without blurring the editor. A subsequent tap
    // may change the viewport without a new focus or resize event.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", {
        configurable: true,
        value: 445,
      });
      document.activeElement.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true }),
      );
    });
    await dock.waitFor({ state: "hidden" });
    await keyboard(850, 0);
  }
  await by("格式").tap();
  const sheet = active.getByRole("region", { name: "格式" });
  const lines = sheet.getByRole("switch", { name: "显示行号" });
  await lines.tap();
  await gutter.waitFor();
  await visibleCaret();
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await by("加粗").tap();
  await dock.waitFor();
  assert.match(await source.textContent(), /文章末尾\*\*文字\*\*$/);
  await by("撤销").tap();
  assert.match(await source.textContent(), /文章末尾$/);
  await by("重做").tap();
  assert.match(await source.textContent(), /文章末尾\*\*文字\*\*$/);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.evaluate(() => {
    for (const key of ["height", "offsetTop", "scale"])
      delete visualViewport[key];
    visualViewport.dispatchEvent(new Event("resize"));
  });
  if (page.viewportSize().width === 390) {
    const overlay = await source.evaluate((el) => {
      const dialog = document.createElement("dialog");
      dialog.append(document.createElement("input"));
      document.body.append(dialog);
      dialog.showModal();
      const inDialog = navigator.virtualKeyboard.overlaysContent;
      dialog.close();
      dialog.remove();
      el.focus({ preventScroll: true });
      return [inDialog, navigator.virtualKeyboard.overlaysContent];
    });
    assert.deepEqual(overlay, [false, true]);
  } else {
    // A resizing keyboard also covers the dock. Restore the inset on close.
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { bottom: 22 },
    });
    await checkDock(828);
    await page.setViewportSize({ width: 320, height: 420 });
    await page.waitForFunction(
      () => document.querySelector("[data-writing-block]").clientHeight === 420,
    );
    assert.equal(await dock.isVisible(), false);
    await page.setViewportSize({ width: 320, height: 850 });
    await page.waitForFunction(
      () => document.querySelector("[data-writing-block]").clientHeight === 850,
    );
    await checkDock(828);
    await session.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
    await session.detach();
  }
}

const { browser, origin, close } = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
const noop=()=>{};
import {DraftEditor} from "./src/themes/argon/admin/content/draft-editor";
import {PathnameContext, SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
document.body.style.margin=0;
createRoot(document.querySelector("#root")).render(<PathnameContext.Provider value="/admin/content/article/new"><SearchParamsContext.Provider value={new URLSearchParams()}>
<AppRouterContext.Provider value={{push:noop}}><AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}><AdminAccountContext.Provider value={{id:"tester",role:"admin"}}>
<ToastProvider><div className="admin-root admin-shell" data-surface="admin"><div><div className="admin-main-column"><header className="admin-header"><div className="admin-header-dock" data-admin-header-dock/></header>
<main className="admin-main"><div className="admin-page">
<DraftEditor type={{id:location.search?"shuoshuo":"article",label:"内容",editor:"core.markdown",title_required:!location.search}} id={null}/></div></main></div></div></div></ToastProvider></AdminAccountContext.Provider></AdminRequestContext.Provider></AppRouterContext.Provider></SearchParamsContext.Provider></PathnameContext.Provider>);
`);
try {
  for (const width of [390, 1280, 320]) {
    const mobile = width <= 800;
    const page = await browser.newPage({
      isMobile: mobile,
      hasTouch: mobile,
      viewport: { width, height: 850 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(4500);
    await page.route("**/*", (route) =>
      route.request().url().includes("/v1/")
        ? route.fulfill({ status: 404, json: { msg: "empty", code: 404 } })
        : route.request().url().startsWith(origin)
          ? route.continue()
          : route.abort(),
    );
    await page.goto(origin + (width === 320 ? "?shuoshuo" : ""));
    const by = (name) => page.getByRole("button", { name, exact: true });
    const active = page.locator("[data-writing-block]");
    const title = page.getByPlaceholder(
      width === 320 ? "为这则说说起个名字（可选）" : "添加标题",
    );
    await title.fill("四月小记");
    if (mobile) {
      if (width === 320)
        await page.evaluate(() =>
          Object.defineProperty(navigator, "virtualKeyboard", {
            value: undefined,
          }),
        );
      await by("专注写作").tap();
      await verifyMobileWriting(page, active, by);
      await page.setViewportSize({ width, height: 420 });
    } else await by("专注写作").click();
    await active.locator(".cm-content").click();
    await page.keyboard.press("Control+f");
    await page.getByRole("group", { name: "查找与替换" }).waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByRole("group", { name: "查找与替换" })
      .waitFor({ state: "hidden" });
    await active.locator(".cm-content").click();
    await page.keyboard.insertText("阳光透过树叶，落在窗台上。");
    if (await by("切换到分屏").count()) await by("切换到分屏").click();
    await by("切换到可视化").click();
    const text = active.locator(".tiptap");
    await text.waitFor();
    assert.ok(
      (await active.locator("[data-writing-content]").boundingBox()).height >
        260,
    );
    assert.ok((await active.boundingBox()).width <= Math.min(820, width));
    assert.equal(await page.locator(".admin-header").isVisible(), !mobile);
    await text.evaluate((el) => {
      el.focus();
      const range = document.createRange();
      range.setStart(el.firstChild.firstChild, 0);
      range.setEnd(el.firstChild.firstChild, 2);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const bubble = page.getByRole("group", { name: "选中文字排版" });
    await bubble.getByRole("button", { name: "加粗" }).click();
    assert.equal(await text.locator("strong").textContent(), "阳光");
    if (mobile) {
      await page.setViewportSize({ width, height: 850 });
      await by("在下方添加区块").waitFor();
    }
    const add = async (format) => {
      await by("在下方添加区块").click();
      await by("添加 " + format + " 区块").click();
    };
    await by("在下方添加区块").click();
    await by("添加 HTML 区块").waitFor();
    await page.keyboard.press("Escape");
    await by("添加 HTML 区块").waitFor({ state: "hidden" });
    await add("HTML");
    await text.waitFor();
    await text.click();
    assert.equal(
      await page.evaluate(() =>
        Boolean(navigator.virtualKeyboard?.overlaysContent),
      ),
      width === 390,
    );
    await page.keyboard.insertText("后一个区块");
    if (mobile) {
      await by("撤销").tap();
      assert.equal(await text.textContent(), "");
      await by("重做").tap();
      assert.equal(await text.textContent(), "后一个区块");
      await by("格式").tap();
      await by("文字颜色").waitFor();
      await page.keyboard.press("Escape");
      await by("切换到源码").tap();
      await active.locator(".cm-lineNumbers").waitFor();
      await by("切换到可视化").tap();
      await text.waitFor();
    }
    await by("上一个区块").click();
    await add("Markdown");
    await page.getByText("2 / 3", { exact: true }).waitFor();
    await text.waitFor();
    await by("下一个区块").click();
    assert.equal(await text.textContent(), "后一个区块");
    await page.keyboard.press("Escape");
    await active.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() =>
        Boolean(navigator.virtualKeyboard?.overlaysContent),
      ),
      false,
    );
    assert.equal(await page.locator("[data-block-id]:visible").count(), 3);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    await page.reload();
    await page.locator("[data-block-id]").nth(2).waitFor();
    assert.equal(await title.inputValue(), "四月小记");
    assert.match(
      await page.locator(".cm-content").first().textContent(),
      /\*\*阳光\*\*/,
    );
    if (mobile) {
      await by("专注写作").first().tap();
      await active.locator(".cm-lineNumbers").waitFor();
      await by("格式").tap();
      await active.getByRole("switch", { name: "显示行号" }).tap();
      await active.locator(".cm-lineNumbers").waitFor({ state: "hidden" });
      await by("关闭格式面板").tap();
      await by("退出专注写作").tap();
      await page.locator(".cm-lineNumbers").first().waitFor();
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await close();
}
console.log(
  "Block writing, selection, navigation, insertion and recovery verified",
);

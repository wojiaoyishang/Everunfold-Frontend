import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {ImmersiveProvider,ReaderArticle,ReaderButton} from "./src/themes/argon/components/reader/immersive";
import GlossaryTooltips from "./src/themes/argon/components/glossary-tooltips";
const termRoot={current:null};
import {ArticleMedia} from "./src/themes/argon/components/article-media";
import {ReadingStateProvider} from "./src/themes/argon/components/reading-state";
import {FloatingTools} from "./src/themes/argon/components/floating-tools";
import {HeaderReadingProgress} from "./src/themes/argon/components/site-header";
import {NavigationProgress} from "./src/themes/argon/components/navigation-progress";
import {BackgroundVideoProvider} from "./src/themes/argon/components/background-video";
import {articleDisplay} from "./src/themes/argon/components/article-reading";
import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {PathnameContext, SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import {RouteStateProvider,PagePresentation} from "./src/themes/argon/components/route-state";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/argon.css";
const site={name:"湖上"};
const query=new URLSearchParams(location.search);
const title="西湖落雪那天";
const toc=[{id:"bridge",text:"桥边",level:2}];
const settings=articleDisplay({show_reader:query.has('off')?false:query.has('allow')?true:null},{show_reader:!query.has('theme-off')});
const text="早上六点，窗外传来一阵很轻的沙沙声。我以为是雨，拉开窗帘才发现，对面屋顶的瓦缝已经快看不见了。我把相机塞进包里，赶上了去西湖的第一班车。";
createRoot(document.getElementById("root")).render(
<AppRouterContext.Provider value={{}}><PathnameContext.Provider value="/"><SearchParamsContext.Provider value={query}>
<RouteStateProvider site={site}><ReadingStateProvider><ImmersiveProvider><BackgroundVideoProvider poster="" source="" defaultPlay={false}>
<PagePresentation site={site} id="story" toc={toc}/>
<div className="site-header"><div className="header-actions"><ReaderButton place="header"/></div><HeaderReadingProgress/><NavigationProgress/></div>
<article className="article-card surface">
<header className="article-header has-cover"><div className="post-meta"><ReaderButton place="meta"/><a href="#edit">编辑</a></div></header>
<div className="article-body">
<ReaderArticle id="story" revision="one" title={title} enabled={settings.show_reader}>
<ArticleMedia><div className="article-content">
{query.has('pdf')&&<figure data-inline-pdf/>}
<p ref={termRoot}><a href="#bridge">桥边</a> <span className="glossary-term" role="button" tabIndex={0} data-glossary-term="lake">西湖</span></p>
<GlossaryTooltips root={termRoot} terms={[{id:'lake',title:'西湖',summary:'杭州的湖',aliases:[],body:[],path:"/glossary/lake",slug:'lake'}]}/>
{Array.from({length:query.has('long')?2000:70},(_,i)=><div key={i}>{i===38&&<h2 id="bridge">桥边</h2>}<p>{text}</p></div>)}
</div></ArticleMedia>
</ReaderArticle>
</div>
</article>
<FloatingTools/>
</BackgroundVideoProvider></ImmersiveProvider></ReadingStateProvider></RouteStateProvider>
</SearchParamsContext.Provider></PathnameContext.Provider></AppRouterContext.Provider>);
`);
try {
  for (const width of [390, 1280, 320]) {
    const mobile = width < 900;
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: width === 390 ? "no-preference" : "reduce",
    });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    const by = (name) => book.getByRole("button", { name, exact: true });
    const entry = page.locator(
      mobile ? '[data-reader-entry="header"]' : '[data-reader-entry="tools"]',
    );
    const book = page.getByRole("dialog", { name: "西湖落雪那天" });
    const progress = page.getByRole("slider", { name: "阅读进度" });
    const view = page.locator(".reader-viewport");
    await page.goto(origin);
    await entry.waitFor();
    assert.equal(
      await page.locator("[data-reader-entry]:visible").count(),
      mobile ? 1 : 2,
    );
    if (!mobile) {
      const edit = page.locator(".post-meta a");
      await edit.hover();
      assert.equal(
        await edit.evaluate((el) => getComputedStyle(el).color),
        "rgb(255, 255, 255)",
      );
    }
    if (width === 390) {
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 1500));
      // Hold the first layout frame to simulate a delayed module without blocking timers.
      await page.evaluate(() => {
        const frame = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        document.querySelector('[data-reader-entry="header"]').click();
        window.releaseReader = () => {
          window.requestAnimationFrame = frame;
        };
      });
      await page
        .locator('.navigation-progress[data-state="loading"]')
        .waitFor({ state: "attached" });
      await page.clock.fastForward(400);
      const message = page.locator(
        '.navigation-progress[data-expanded="true"] .navigation-message-copy',
      );
      await message.waitFor({ state: "attached" });
      assert.match(await message.innerText(), /正在加载沉浸式阅读器/);
      await page.clock.fastForward(21000);
      await page
        .locator('.navigation-progress[data-state="failed"]')
        .waitFor({ state: "attached" });
      assert.equal(await book.count(), 0);
      await page.evaluate(() => window.releaseReader());
      await page.clock.resume();
    }
    await entry.click();
    await book.waitFor();
    await page.locator(".reader-title").waitFor();
    await progress.waitFor();
    assert.equal(await progress.inputValue(), "0");
    const term = view.locator(".glossary-term");
    if (mobile) await term.tap();
    else await term.hover();
    const tip = book.locator(".glossary-tooltip");
    await tip.waitFor();
    assert.equal(
      await tip.evaluate((e) => getComputedStyle(e).backgroundColor),
      "rgb(246, 234, 202)",
    );
    await tip.locator(".glossary-tooltip-close").click();
    await tip.waitFor({ state: "detached" });
    assert.equal(await progress.inputValue(), "0");
    if (width === 1280) {
      await view.hover();
      await page.mouse.wheel(0, 120);
      await page.waitForFunction(
        () =>
          document.querySelector(".reader-host input[type=range]").value ===
          "1",
      );
      await page.waitForTimeout(300);
      await page.mouse.wheel(0, -120);
      await page.waitForFunction(
        () =>
          document.querySelector(".reader-host input[type=range]").value ===
          "0",
      );
    }
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      if (width === 390) {
        const touch = (type, x) =>
          session.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: x ? [{ x, y: 340 }] : [],
          });
        const shifted = () =>
          page
            .locator(".reader-pages")
            .evaluate(
              (el) => new DOMMatrix(getComputedStyle(el).transform).m41,
            );
        await touch("touchStart", 335);
        await touch("touchMove", 160);
        await page.waitForFunction(
          () => document.querySelector(".reader-pages").style.transform,
        );
        assert.ok(Math.abs((await shifted()) + 175) < 2);
        assert.equal(await progress.inputValue(), "0");
        await touch("touchMove", 325);
        await touch("touchEnd");
        await page.waitForFunction(
          () =>
            getComputedStyle(document.querySelector(".reader-pages"))
              .transform === "none",
        );
        assert.equal(await progress.inputValue(), "0");
        await touch("touchStart", 335);
        await touch("touchMove", 148);
        await touch("touchCancel");
        await page.waitForFunction(
          () =>
            getComputedStyle(document.querySelector(".reader-pages"))
              .transform === "none",
        );
        assert.equal(await progress.inputValue(), "0");
        await progress.press("End");
        const last = Number(await progress.getAttribute("max"));
        const checkColumn = async (expected) => {
          await page.waitForFunction(
            () =>
              !document.querySelector(".reader-pages").getAnimations().length,
          );
          assert.equal(Number(await progress.inputValue()), expected);
          const offset = await view.evaluate((v) => {
            const p = v.querySelector(".reader-pages");
            const r = p.getBoundingClientRect();
            const step = r.width + parseFloat(getComputedStyle(p).columnGap);
            return (v.getBoundingClientRect().left - r.left) / step;
          });
          assert.ok(
            Math.abs(offset - expected) < 0.003,
            "misaligned column: " + offset,
          );
        };
        const swipe = async (a, b) => {
          await touch("touchStart", a);
          await touch("touchMove", b);
          await touch("touchEnd");
        };
        await checkColumn(last);
        await swipe(325, 75);
        await checkColumn(last);
        await swipe(325, 75);
        await swipe(75, 325);
        await checkColumn(last - 1);
        await progress.press("Home");
      }
      for (const [type, x] of [
        ["touchStart", width - 40],
        ["touchMove", 90],
        ["touchEnd", null],
      ])
        await session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: x ? [{ x, y: 340 }] : [],
        });
      await session.detach();
    } else await page.keyboard.press("ArrowRight");
    await page.waitForFunction(
      () =>
        document.querySelector('.reader-host input[type="range"]').value ===
        "1",
    );
    assert.ok(await view.evaluate((el) => el.scrollLeft > 0));
    await by("目录").click();
    await by("桥边").click();
    assert.ok(Number(await progress.inputValue()) > 1);
    await by("阅读设置").click();
    await by("夜间").click();
    if (!mobile) await by("双页").click();
    await page.getByRole("slider", { name: "字号" }).press("ArrowRight");
    await by("关闭").click();
    assert.ok(Number(await progress.inputValue()) > 1);
    await by("下一页").click();
    const pageNo = await progress.inputValue();
    await page.reload();
    await entry.click();
    await progress.waitFor();
    assert.equal(await progress.inputValue(), pageNo);
    assert.equal(await book.getAttribute("data-paper"), "night");
    if (!mobile) {
      await progress.press("End");
      await page.waitForFunction(() => {
        const viewport = document.querySelector(".reader-viewport");
        const pages = viewport.firstElementChild;
        const stride =
          viewport.clientWidth + parseFloat(getComputedStyle(pages).columnGap);
        const input = document.querySelector(
          '.reader-host input[type="range"]',
        );
        return (
          Number(input.max) > 0 &&
          viewport.scrollLeft === Number(input.max) * stride
        );
      });
      await by("上一页").click();
    }
    await by("阅读设置").click();
    await by("滚动").click();
    await by("关闭").click();
    assert.ok(await view.evaluate((el) => el.scrollTop > 0));
    await page.goBack();
    await book.waitFor({ state: "hidden" });
    await page.waitForFunction(() => window.scrollY > 500);
    assert.equal(await entry.isEnabled(), true);
    const grip = page.locator(".tools-grip"),
      fold = page.locator(".tools-fold");
    if (mobile) {
      await page.locator(".header-reading-progress").waitFor();
      assert.equal(await page.locator(".reading-progress").isVisible(), false);
      await grip.tap();
      await fold.waitFor();
      await page.evaluate(() => window.scrollBy(0, 90));
      await fold.waitFor({ state: "hidden" });
      await grip.tap();
      await page
        .locator(".floating-tools .floating-button[popovertarget]")
        .tap();
      await page.locator(".reading-settings:popover-open").waitFor();
      await page.keyboard.press("Escape");
      await fold.tap();
      await grip.waitFor();
      const session = await page.context().newCDPSession(page);
      const dragGrip = async (x, y, end = "touchEnd") => {
        const box = await grip.boundingBox();
        await session.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: box.x + 22, y: box.y + 32 }],
        });
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y }],
        });
        await session.send("Input.dispatchTouchEvent", {
          type: end,
          touchPoints: [],
        });
        await page.waitForFunction(
          () =>
            !document
              .querySelector(".tools-grip")
              .hasAttribute("data-dragging"),
        );
        assert.equal(await grip.getAttribute("aria-expanded"), "false");
      };
      await dragGrip(45, 185);
      const expectLeft = async () => {
        const pos = await grip.boundingBox();
        assert.ok(
          pos.x === 0 && Math.abs(pos.y + 32 - 185) < 2,
          JSON.stringify(pos),
        );
      };
      await expectLeft();
      await dragGrip(width - 30, 490, "touchCancel");
      await expectLeft();
      await page.reload();
      await grip.waitFor();
      await expectLeft();
      await grip.tap();
      await fold.waitFor();
      assert.ok((await fold.boundingBox()).x < 30);
      await page.keyboard.press("Escape");
      await grip.waitFor();
      await dragGrip(width - 35, 775);
      const right = await grip.boundingBox();
      assert.ok(right.x === width - 44 && right.y + 64 <= 780);
      await session.detach();
    } else {
      await page.locator(".reading-progress").waitFor();
      assert.equal(await grip.isVisible(), false);
    }
    assert.deepEqual(errors, []);
    if (width === 390) {
      for (const q of ["pdf", "off", "theme-off"]) {
        await page.goto(origin + "?" + q);
        await page.locator(".article-content").waitFor();
        assert.equal(await page.locator("[data-reader-entry]").count(), 0);
      }
      await page.goto(origin + "?theme-off&allow");
      await entry.waitFor();

      // Navigating to the end of a long article, then immediately refreshing
      // during the previous-page animation, must preserve the committed page.
      await page.evaluate(() =>
        localStorage.removeItem("everunfold.reader.v1"),
      );
      await page.goto(origin + "?long");
      await entry.click();
      await progress.waitFor();
      await progress.press("End");
      const last = Number(await progress.getAttribute("max"));
      assert.ok(last > 100);
      await by("上一页").click();
      assert.equal(Number(await progress.inputValue()), last - 1);
      await page.reload();
      await entry.click();
      await progress.waitFor();
      assert.equal(Number(await progress.inputValue()), last - 1);
      await page.setViewportSize({ width: 420, height: 720 });
      await page.waitForFunction(() => {
        const bar = document.querySelector('.reader-host input[type="range"]');
        return (
          Number(bar.max) > 100 && Number(bar.value) > Number(bar.max) * 0.95
        );
      });
      assert.deepEqual(errors, []);
    }
    await page.close();
    console.log("Reader verified at", width);
  }
} finally {
  await close();
}

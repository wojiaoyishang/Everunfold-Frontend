import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {ImmersiveProvider,ReaderArticle,ReaderButton} from "./src/themes/argon/components/reader/immersive";
import {ArticleMedia} from "./src/themes/argon/components/article-media";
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
<RouteStateProvider site={site}><ImmersiveProvider>
<PagePresentation site={site} id="story" toc={toc}/>
<div className="site-header"><div className="header-actions"><ReaderButton place="header"/></div></div>
<article className="article-card surface">
<header className="article-header has-cover"><div className="post-meta"><ReaderButton place="meta"/><a href="#edit">编辑</a></div></header>
<div className="article-body">
<ReaderArticle id="story" revision="one" title={title} enabled={settings.show_reader}>
<ArticleMedia><div className="article-content">
{query.has('pdf')&&<figure data-inline-pdf/>}
<p><a href="#bridge">桥边</a></p>
{Array.from({length:70},(_,i)=><div key={i}>{i===38&&<h2 id="bridge">桥边</h2>}<p>{text}</p></div>)}
</div></ArticleMedia>
</ReaderArticle>
</div>
</article>
<div className="floating-tools"><ReaderButton place="tools"/></div>
</ImmersiveProvider></RouteStateProvider>
</SearchParamsContext.Provider></PathnameContext.Provider></AppRouterContext.Provider>);
`);
try {
  for (const width of [390, 1280, 320]) {
    const mobile = width < 900;
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    const by = (name) => page.getByRole("button", { name, exact: true });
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
    await entry.click();
    await book.waitFor();
    await page.locator(".reader-title").waitFor();
    await progress.waitFor();
    assert.equal(await progress.inputValue(), "0");
    if (mobile) {
      const session = await page.context().newCDPSession(page);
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
    assert.deepEqual(errors, []);
    if (width === 390) {
      for (const q of ["pdf", "off", "theme-off"]) {
        await page.goto(origin + "?" + q);
        await page.locator(".article-content").waitFor();
        assert.equal(await page.locator("[data-reader-entry]").count(), 0);
      }
      await page.goto(origin + "?theme-off&allow");
      await entry.waitFor();
    }
    await page.close();
    console.log("Reader verified at", width);
  }
} finally {
  await close();
}

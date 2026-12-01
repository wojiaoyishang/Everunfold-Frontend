import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {useState} from "react";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {PathnameContext, SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
  import {ContentMarkup} from "./src/themes/argon/components/content-markup";
  import {ReaderDataProvider} from "./src/themes/argon/components/reader-data";
  import {RouteStateProvider} from "./src/themes/argon/components/route-state";
  import {snapshot} from "./tests/fixtures";
  import {ContentMarkupEnhancer} from "./src/themes/argon/components/content-markup-enhancer";
  import {ContentMarkupView} from "./src/themes/argon/components/content-markup-view";
  import {frameCodeHtml} from "./src/core/rendering/features/code-frame";
  import {codeHtml} from "./src/core/rendering/features/code-options";
  function Fixture() {
    const [version, setVersion] = useState(0);
    const features = {code: version !== 1, math: version !== 2};
    const markup = frameCodeHtml(codeHtml('const value = '+version+';\\nreturn value;', "js", {start:9, mark:"10"})) +
      '<span data-math="inline" data-latex="x^2">x^2</span><table><tbody><tr><td>第'+version+'版</td></tr></tbody></table>';
    return <>
      <button onClick={()=>setVersion(v=>v+1)}>下一版</button>
      <ContentMarkupView id="preview" html={markup} features={features} preview codeTools={false}/>
      <div id="article" dangerouslySetInnerHTML={{__html:markup}}/>
      <ContentMarkupEnhancer targetId="article" revision={String(version)} features={features} codeTools={false}/>
    </>;
  }
  function GlossaryFixture() {
    const [step, setStep] = useState(0);
    const glossary = {auto_match:step !== 1, show_tooltips:step !== 2, show_footnotes:true, max_matches_per_page:10, popup_source:"summary"};
    const revision = ["a","b","b","b","c"][step];
    const features = {code:false, math:false};
    return <AppRouterContext.Provider value={{prefetch(){},push(){},replace(){}}}>
      <PathnameContext.Provider value="/"><SearchParamsContext.Provider value={new URLSearchParams()}>
      <RouteStateProvider site={snapshot().site}><ReaderDataProvider baseUrl={location.origin}>
        <button onClick={()=>setStep(step+1)}>切换术语设置</button>
        {revision && <>
          <ContentMarkup className="client-body" html="<p>正文</p>" features={features} glossary={glossary}
            contentId="00000000-0000-4000-8000-000000000011" contentRevision={revision}/>
          <div id="static-body">正文</div>
          <ContentMarkupEnhancer targetId="static-body" features={features} glossary={glossary}
            contentId="00000000-0000-4000-8000-000000000022" revision={revision}/>
        </>}
      </ReaderDataProvider></RouteStateProvider>
      </SearchParamsContext.Provider></PathnameContext.Provider>
    </AppRouterContext.Provider>;
  }
  createRoot(document.querySelector("#root")).render(location.search === "?glossary" ? <GlossaryFixture/> : <Fixture/>);
`);

try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin);
    for (let version = 0; version < 3; version++) {
      if (version) await page.getByRole("button", { name: "下一版" }).click();
      for (const surface of ["#article", "#preview"]) {
        const body = page.locator(surface);
        const table = body.getByRole("region", {
          name: "可横向滚动的正文表格",
        });
        await table.waitFor();
        assert.equal(await table.count(), 1);
        assert.equal(await table.getAttribute("tabindex"), "0");
        assert.equal(await table.textContent(), `第${version}版`);
        await table.focus();
        assert.equal(
          await table.evaluate((node) => document.activeElement === node),
          true,
        );
        if (version !== 1) {
          const code = body.locator('code[data-highlighted="true"]');
          await code.waitFor();
          assert.equal(
            await code.locator(".hljs-keyword").first().textContent(),
            "const",
          );
          assert.equal(
            await code.locator(".code-line-marked").getAttribute("data-line"),
            "10",
          );
        } else
          assert.equal(await body.locator("[data-highlighted]").count(), 0);
        if (version !== 2)
          await body
            .locator('[data-typeset="true"] math')
            .waitFor({ state: "attached" });
        else assert.equal(await body.locator("[data-typeset]").count(), 0);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const glossary = await browser.newPage();
  const matches = [];
  const errors = [];
  glossary.on("pageerror", (error) => errors.push(error.message));
  await glossary.route(
    "**/v1/plugins/everunfold.glossary/for-content/*",
    (route) => {
      const id = new URL(route.request().url()).pathname.split("/").pop();
      matches.push(id.slice(-2));
      return route.fulfill({
        json: {
          success: true,
          code: 200,
          msg: "ok",
          data: { content_id: id, revision: "current", terms: [] },
        },
      });
    },
  );
  await glossary.addInitScript(() => {
    const pending = new Map();
    let next = 0;
    window.requestIdleCallback = (callback) => {
      pending.set(++next, callback);
      return next;
    };
    window.cancelIdleCallback = (id) => pending.delete(id);
    window.pendingGlossaryIdle = () => pending.size;
    window.releaseGlossaryIdle = () => {
      for (const callback of pending.values()) callback();
      pending.clear();
    };
  });
  await glossary.goto(origin + "/?glossary");
  const next = () =>
    glossary.getByRole("button", { name: "切换术语设置" }).click();
  const release = async (count) => {
    await glossary.waitForFunction(
      (n) => window.pendingGlossaryIdle() === n,
      count,
    );
    await glossary.evaluate(() => window.releaseGlossaryIdle());
  };
  const settle = () =>
    glossary.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  const flags = () =>
    glossary
      .locator(".client-body,#static-body")
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.glossaryLoaded));
  const waitForMatches = (count) =>
    glossary.waitForFunction(
      (expected) =>
        performance
          .getEntriesByType("resource")
          .filter((entry) =>
            entry.name.includes("everunfold.glossary/for-content/"),
          ).length >= expected,
      count,
    );
  await release(2);
  await waitForMatches(2);
  await next();
  await settle();
  assert.deepEqual(
    matches.toSorted(),
    ["11", "22"],
    "disabling automatic matches for the next revision must not fetch",
  );
  assert.deepEqual(await flags(), ["false", "false"]);
  await next();
  await release(1);
  await waitForMatches(3);
  assert.deepEqual(
    await flags(),
    ["false", "true"],
    "footnotes alone apply only to the static article",
  );
  await next();
  await release(1);
  await waitForMatches(4);
  assert.deepEqual(await flags(), ["true", "true"]);
  assert.deepEqual(matches.toSorted(), ["11", "11", "22", "22"]);
  await next();
  await glossary.waitForFunction(() => window.pendingGlossaryIdle() === 2);
  assert.deepEqual(
    await flags(),
    ["false", "false"],
    "a new revision waits for idle",
  );
  await next();
  await release(0);
  await settle();
  assert.equal(
    matches.length,
    4,
    "unmount cancels both pending glossary loads",
  );
  assert.deepEqual(errors, []);
  await glossary.close();
  console.log(
    "Reader and preview markup passed at 1280px and 390px; glossary activation, revision changes and cancellation passed.",
  );
} finally {
  await close();
}

import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {useState} from "react";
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
  createRoot(document.querySelector("#root")).render(<Fixture/>);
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
  console.log(
    "Content markup verified in both reader and preview at 1280px and 390px.",
  );
} finally {
  await close();
}

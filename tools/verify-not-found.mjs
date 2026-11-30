/** Browser check against the disposable production build from verify:admin. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

export async function verifyNotFoundBrowser(base, missingUpload) {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({
        viewport: { width, height: 864 },
        reducedMotion: "reduce",
      });
      await page.route("**/*", (route) =>
        route.request().url().startsWith(`${base}/`)
          ? route.continue()
          : route.abort(),
      );
      const response = await page.goto(base + missingUpload, {
        waitUntil: "domcontentloaded",
      });
      assert.equal(response?.status(), 404);
      const failure = page.locator("[data-not-found-page] .failure-surface");
      await failure.waitFor();
      const bounds = await failure.boundingBox();
      assert.ok(bounds && bounds.x === 0 && bounds.y === 0);
      assert.equal(bounds.width, width);
      assert.ok(bounds.height >= 864);
      for (const chrome of [".site-header", ".site-sidebar", ".hero"]) {
        assert.equal(await page.locator(chrome).first().isVisible(), false);
      }
      assert.equal(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        ),
        false,
      );
      const home = failure.getByRole("link", { name: "返回首页" });
      await page.keyboard.press("Tab");
      assert.equal(
        await home.evaluate((link) => link === document.activeElement),
        true,
      );
      await Promise.all([page.waitForURL(base + "/"), home.press("Enter")]);
      await page.locator(".blog-shell").waitFor();
      assert.equal(await failure.count(), 0);
      await page.close();
    }
    console.log("Full-page 404 checked in Chromium at 1280px and 390px.");
  } finally {
    await browser.close();
  }
}

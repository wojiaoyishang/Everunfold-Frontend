import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const id = "5e4e3539-5110-4864-b9ee-a88061d8400b";
const fontKey = `2026/11/${id}/original.woff2`;
const originFont = `/_cdn/origin/media/${fontKey}`;
const cdnFont = `/cdn-fonts/${fontKey}`;
const fontBytes = await readFile(
  "public/content-features/katex-0.19.1/fonts/KaTeX_Main-Regular.woff2",
);
const fixture = await openBrowserFixture(`
import { Component, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { LocaleProvider, useLocale } from "@/core/i18n/provider";
import { selectedFontFace, selectedMediaFont } from "@/core/fonts/media-selection";
import { NavigationProvider } from "@/themes/argon/components/navigation-state";
import { RouteStateProvider } from "@/themes/argon/components/route-state";
import { ReaderDataProvider, ViewMetric } from "@/themes/argon/components/reader-data";
import { BackendStatus } from "@/themes/argon/components/backend-status";
import BlogError from "./src/app/(blog)/error";

class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    return this.state.error
      ? <BlogError error={this.state.error} reset={() => this.setState({error:null})} />
      : this.props.children;
  }
}
function Fault() {
  throw Object.assign(new Error("Fixture render failed"), { digest: "fixture-digest" });
}
function Language() {
  const {locale, preferred, uiLocale, change} = useLocale();
  return <>
    <output data-language>{locale}:{preferred}:{uiLocale}</output>
    <button onClick={() => change("en", "en")}>Change language</button>
  </>;
}
function Home() {
  const [failed, setFailed] = useState(false);
  const cdn = new URLSearchParams(location.search).has("cdn");
  const font = selectedMediaFont({
    font_media_id: "media:${id}",
    font_url: location.origin + (cdn ? "/cdn-fonts/" : "/uploads/") + "${fontKey}",
    font_info: {family: "Fixture", style: "normal", weight_min: 400, weight_max: 400, format: "woff2"},
  });
  return <Boundary>{failed ? <Fault /> : <>
    <BackendStatus />
    <main>
      <h1>公开首页首屏</h1>
      <Language />
      <style>{selectedFontFace(font, location.origin, cdn ? location.origin + "/cdn-fonts" : undefined)}</style>
      <p data-font-sample style={{fontFamily: font.stack}}>Font sample</p>
      <ViewMetric contentId="${id}" />
      <button onClick={() => setFailed(true)}>Trigger render error</button>
    </main>
  </>}</Boundary>;
}
const root = createRoot(document.getElementById("root"));
const query = new URLSearchParams(location.search);
if (window.parent !== window) {
  root.render(<LocaleProvider initial="zh-CN" privateUI><Language /></LocaleProvider>);
} else if (query.has("sandbox")) {
  root.render(<iframe title="remote" sandbox="allow-scripts"
    srcDoc={'<div id="root"></div><script src="/fixture.js"></script>'} />);
} else {
  root.render(
    <AppRouterContext.Provider value={{push() {}, replace() {}, prefetch() {}}}>
      <PathnameContext.Provider value="/">
        <SearchParamsContext.Provider value={query}>
          <LocaleProvider initial="zh-CN" privateUI={false}>
            <NavigationProvider>
              <RouteStateProvider site={{name:"Fixture", locale:"zh-CN"}}>
                <ReaderDataProvider baseUrl={location.origin}><Home /></ReaderDataProvider>
              </RouteStateProvider>
            </NavigationProvider>
          </LocaleProvider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  );
}
`);

async function testHome({ signedIn, failedMetrics = false, cdn = false }) {
  const page = await fixture.browser.newPage({
    viewport: { width: signedIn ? 390 : 1200, height: 780 },
    reducedMotion: signedIn ? "reduce" : "no-preference",
  });
  const paths = [];
  const errors = [];
  let documents = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    paths.push(new URL(request.url()).pathname);
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents++;
  });
  await page.route("**/v1/**", async (route) => {
    const metrics =
      new URL(route.request().url()).pathname === "/v1/reader/metrics";
    // The initial content must be usable while the cloud status is still updating.
    await new Promise((resolve) => setTimeout(resolve, metrics ? 350 : 200));
    const data = metrics
      ? { items: [{ content_id: id, views: 14 }] }
      : {
          authenticated: signedIn,
          user: signedIn
            ? {
                id,
                username: "fixture",
                display_name: "Fixture Admin",
                role: "admin",
              }
            : null,
          csrf_token: "a".repeat(40),
          expires_at: "2099-01-01T00:00:00Z",
        };
    const status = metrics && failedMetrics ? 500 : 200;
    await route.fulfill({
      status,
      headers: { "x-request-id": "test-request" },
      json:
        status === 200
          ? { success: true, code: 200, msg: "ok", data }
          : { success: false, code: 50001, msg: "Fixture metrics failure" },
    });
  });
  await page.route("**" + cdnFont, (route) => route.fulfill({ status: 404 }));
  await page.route("**" + originFont, (route) =>
    route.fulfill({ status: 200, contentType: "font/woff2", body: fontBytes }),
  );
  const apiConsole = failedMetrics
    ? page.waitForEvent("console", {
        predicate: (event) =>
          event.text().includes("[Everunfold] API 请求失败"),
      })
    : null;
  assert.equal(
    (await page.goto(fixture.origin + (cdn ? "/?cdn" : "/"))).status(),
    200,
  );
  const heading = page.getByRole("heading", { name: "公开首页首屏" });
  await heading.waitFor();
  await page.waitForFunction(
    (phase) =>
      document.querySelector(".backend-status")?.dataset.status === phase,
    failedMetrics ? "unavailable" : "ready",
  );
  assert.ok(await heading.isVisible());
  assert.equal(documents, 1);
  assert.deepEqual(errors, []);
  assert.ok(
    await page.evaluate(
      async (family) =>
        (await document.fonts.load("400 16px " + family)).some(
          (face) => face.status === "loaded",
        ),
      "ef-font-" + id,
    ),
  );
  assert.ok(paths.includes(originFont));
  assert.equal(paths.includes(cdnFont), cdn);
  assert.ok(!paths.some((path) => path.startsWith("/uploads/")));

  if (apiConsole) {
    const log = await apiConsole;
    const fields = await log.args()[1].jsonValue();
    assert.equal(fields.reason, "Fixture metrics failure");
    assert.equal(fields.requestId, "test-request");
    assert.match(fields.stack, /RequestError/);
  } else {
    await page.getByLabel("浏览量：14", { exact: true }).waitFor();
    await page.getByRole("button", { name: "云端同步与账号" }).click();
    await page
      .getByRole("link", { name: signedIn ? "进入账号中心" : "登录账号" })
      .waitFor();
    await page.keyboard.press("Escape");
  }

  if (!signedIn) {
    await page.getByRole("button", { name: "Change language" }).click();
    await page
      .locator("[data-language]")
      .getByText("zh-CN:en:zh-CN", { exact: true })
      .waitFor();
    assert.ok(
      (await page.context().cookies()).some(
        ({ name, value }) => name === "everunfold-locale" && value === "en",
      ),
    );
    const rendered = page.waitForEvent("console", {
      predicate: (event) => event.text().includes("[Everunfold] 页面显示出错"),
    });
    await page.getByRole("button", { name: "Trigger render error" }).click();
    const details = await (await rendered).args()[2].jsonValue();
    assert.equal(details.boundary, "public");
    assert.equal(details.digest, "fixture-digest");
    assert.equal(details.reason, "Fixture render failed");
    assert.match(details.stack, /Fault/);
  }
  await page.close();
}

try {
  await testHome({ signedIn: false });
  await testHome({ signedIn: true, cdn: true });
  await testHome({ signedIn: true, failedMetrics: true });

  const page = await fixture.browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(fixture.origin + "/?sandbox");
  const frame = page.frameLocator('iframe[title="remote"]');
  await frame.getByText("zh-CN:zh-CN:zh-CN", { exact: true }).waitFor();
  await frame.getByRole("button", { name: "Change language" }).click();
  await frame.getByText("en:en:en", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.context().cookies(), []);
  await page.close();
  console.log(
    "Passed delayed homepage sync, HTTP and render logs, font fallback, and opaque-frame language changes.",
  );
} finally {
  await fixture.close();
}

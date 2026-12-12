import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const fixture = await openBrowserFixture(`
  import { createRoot } from "react-dom/client";
  import { ImageViewer } from "./src/themes/argon/components/reader/image-viewer";
  import { MediaPreview } from "./src/themes/argon/admin/media/media-preview";
  import { mediaLibraryAdapter } from "./src/core/media/media-library";
  import "./src/themes/argon/styles/reader.css";
  import "./src/themes/argon/styles/reader-tools.css";
  import "./src/themes/argon/admin/styles/media.css";
  const items = Array.from({length: 12}, (_, i) => ({src: "/image/" + i, caption: String(i)}));
  const root = createRoot(document.querySelector("#root"));
  window.findPdfs = query => mediaLibraryAdapter.read(
    location.origin, query, 1, "pdf:active", "fixture", new AbortController().signal
  );
  if (location.search === "?gallery") {
    root.render(<ImageViewer items={items} initialIndex={8} onDismiss={() => {}} />);
  } else {
    root.render(<><input aria-label="标题" defaultValue="原名" />
      <MediaPreview url="/preview" kind="image" label="附件图片" playable /></>);
  }
`);

try {
  const page = await fixture.browser.newPage({
    viewport: { width: 375, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const image = {
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
  };
  await page.route("**/image/*", (route) => route.fulfill(image));
  await page.goto(fixture.origin + "/?gallery");
  await page.getByRole("button", { name: "缩略图" }).click();
  async function selectedVisible(expected) {
    await page.waitForFunction((index) => {
      const list = document.querySelector(".viewer-thumbnails");
      const button = list.children[index];
      const box = button.getBoundingClientRect();
      const viewport = list.getBoundingClientRect();
      return (
        button.getAttribute("aria-pressed") === "true" &&
        box.left >= viewport.left - 1 &&
        box.right <= viewport.right + 1
      );
    }, expected);
  }
  await selectedVisible(8);
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
  await selectedVisible(0);
  await page.keyboard.press("ArrowLeft");
  await selectedVisible(11);

  let requests = 0;
  await page.route("**/preview", (route) =>
    ++requests === 1 ? route.abort() : route.fulfill(image),
  );
  await page.goto(fixture.origin);
  await page.getByRole("textbox").fill("未保存的资料");
  await page.getByRole("button", { name: "重新加载" }).click();
  await page.waitForFunction(
    () => document.querySelector("img")?.naturalWidth > 0,
  );
  assert.equal(requests, 2);
  assert.equal(await page.getByRole("textbox").inputValue(), "未保存的资料");
  const queries = [];
  await page.route("**/v1/admin/media/query", (route) => {
    queries.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        success: true,
        code: 200,
        msg: "",
        data: { items: [], page: 1, total: 0, page_size: 60 },
      },
    });
  });
  for (const term of ["", "模拟卷"])
    await page.evaluate((query) => window.findPdfs(query), term);
  assert.deepEqual(
    queries.map(({ query, kind }) => [query, kind]),
    [
      ["", "pdf"],
      ["模拟卷", "pdf"],
    ],
  );

  const desktop = await fixture.browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  let onlineRequests = 0;
  await desktop.route("**/preview", (route) =>
    ++onlineRequests === 1 ? route.abort() : route.fulfill(image),
  );
  await desktop.goto(fixture.origin);
  await desktop.getByRole("button", { name: "重新加载" }).waitFor();
  await desktop.evaluate(() => window.dispatchEvent(new Event("online")));
  await desktop.waitForFunction(
    () => document.querySelector("img")?.naturalWidth > 0,
  );
  assert.equal(onlineRequests, 2);
} finally {
  await fixture.close();
}

import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const {
  browser,
  origin: base,
  close,
} = await openBrowserFixture(
  `
    import {useState} from "react";
    import {MediaPreview} from "@/themes/argon/admin/media/media-preview";
    import {createRoot} from "react-dom/client";
    import {AdminAccountContext,AdminRequestContext} from "@/core/admin/account-context";
    import {FontLibraryPage} from "@/themes/argon/admin/fonts/page";
    import {IconBrowser} from "@/themes/argon/admin/icons/icon-browser";
    import {MediaBrowser} from "@/themes/argon/admin/media/media-browser";
    import "./src/app/globals.css";
    import "./src/themes/argon/shared.css";
    import "./src/themes/argon/admin/admin.css";
    const library = location.search.slice(1);
    function ReplacePreview() {
      const [url, setUrl] = useState("/missing-preview");
      return <><MediaPreview kind="image" label="图像样本" url={url} /><button onClick={() => setUrl("/replacement-preview")}>更换预览</button></>;
    }
    createRoot(document.querySelector("#root")).render(
      <AdminAccountContext.Provider value={{id:"fixture",role:"admin"}}>
        <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
          <main className="admin-root" data-surface="admin">
            {library === "replace" ? <ReplacePreview/> : library === "icons" ? <IconBrowser /> : library === "fonts" ? <FontLibraryPage /> : <MediaBrowser />}
          </main>
        </AdminRequestContext.Provider>
      </AdminAccountContext.Provider>);
  `,
);
async function tileGeometry(page, library) {
  const tiles = page.locator(
    library === "icons" ? ".admin-icon-tile" : ".admin-media-tile",
  );
  await tiles.first().waitFor();
  return tiles.evaluateAll((all) => {
    const [first, second] = all
      .slice(0, 2)
      .map((el) => el.getBoundingClientRect());
    const thumbnail = all[0].firstElementChild.getBoundingClientRect();
    return [
      first.width,
      first.height,
      second.left - first.left,
      second.top - first.top,
      thumbnail.width,
      thumbnail.height,
      thumbnail.left - first.left,
      thumbnail.top - first.top,
    ];
  });
}

async function viewGeometry(page, library) {
  const measurements = [];
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 840 });
    if (library === "media")
      await page.getByRole("button", { name: "网格视图" }).click();
    measurements.push(await tileGeometry(page, library));
    if (library === "media") {
      await page.getByRole("button", { name: "列表视图" }).click();
      measurements.push(await tileGeometry(page, library));
    }
  }
  return measurements;
}

try {
  for (const library of ["fonts", "icons", "media"]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 840 },
    });
    const errors = [];
    const requests = [];
    const indexed = new Map();
    const firstQuery = Promise.withResolvers();
    const firstSpecimen = Promise.withResolvers();
    let fail = true;
    let total = 5;
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(6000);
    await page.route("**/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path !== "/v1/admin/media/detail" && !path.endsWith("/query"))
        return route.fulfill({ status: 404 });
      const query = route.request().postDataJSON();
      if (path === "/v1/admin/media/detail") {
        const item = indexed.get(query.id);
        return route.fulfill({
          json: {
            success: true,
            code: 200,
            msg: "ok",
            data: {
              id: item.id,
              label: item.label,
              url: item.url,
              mime: item.mime,
              size: item.size,
              created_at: item.created_at,
              kind: "file",
              metadata: {
                title: item.label,
                caption: "",
                description: "",
                alt_text: "",
              },
              revision: 1,
              width: null,
              height: null,
              uploader: "admin",
              source_id: null,
              editable: false,
            },
          },
        });
      }
      const current = query?.page ?? 1;
      requests.push(current);
      if (fail) {
        await firstQuery.promise;
        fail = false;
        return route.fulfill({ status: 503 });
      }
      const start = (current - 1) * 2;
      const items = Array.from(
        { length: Math.max(0, Math.min(2, total - start)) },
        (_, i) => {
          const name = `Asset ${start + i + 1}`;
          return {
            id: `media:00000000-0000-4000-8000-00000000000${start + i + 1}`,
            label: name,
            url: "/asset",
            mime:
              library === "fonts" || (library === "media" && start + i === 0)
                ? "font/woff2"
                : "application/octet-stream",
            size: 100,
            created_at: "2026-01-01T00:00:00Z",
            ...(library === "media"
              ? { kind: "file" }
              : library === "fonts"
                ? {
                    css_family: name,
                    info: {
                      family: name,
                      format: "woff2",
                      style: "normal",
                      weight_min: 400,
                      weight_max: 400,
                    },
                  }
                : {}),
          };
        },
      );
      items.forEach((item) => indexed.set(item.id, item));
      await route.fulfill({
        json: {
          success: true,
          code: 200,
          msg: "ok",
          data: { items, total, page: current, page_size: 2 },
        },
      });
    });
    let reads = 0;
    let failSample = library === "media";
    await page.route(base + "/asset", async (route) => {
      reads++;
      if (failSample) await firstSpecimen.promise;
      return failSample
        ? route.fulfill({ status: 404 })
        : route.fulfill({
            contentType: "font/woff2",
            path: "public/content-features/katex-0.19.1/fonts/KaTeX_Main-Regular.woff2",
          });
    });
    await page.goto(base + "/?" + library);
    if (library === "icons") {
      const search = page.getByRole("searchbox", { name: "搜索图标" });
      await search.fill("下载");
      await page.getByRole("button", { name: "选择图标 下载" }).waitFor();
      await search.fill("download");
      await page.getByRole("combobox", { name: "图标分类" }).click();
      await page.getByRole("option", { name: "系统与状态" }).click();
      await page.getByText("没有匹配的图标").waitFor();
      // Allow the shared library's original query debounce to expire.
      await page.waitForTimeout(300);
      assert.deepEqual(requests, [], "built-in searches are local");
      await page.getByRole("button", { name: /我的上传/ }).click();
      assert.equal(await search.inputValue(), "");
    }
    const listPlaceholder = page.locator('[data-loading-skeleton="list"]');
    await listPlaceholder.waitFor();
    if (library === "fonts") {
      const card = listPlaceholder.locator("[data-font-placeholder]").first();
      await card.waitFor();
      assert.ok((await card.boundingBox()).height >= 140);
      assert.equal(await listPlaceholder.getByRole("button").count(), 0);
    }
    const pendingGeometry =
      library === "fonts" ? null : await viewGeometry(page, library);
    firstQuery.resolve();
    const retry = page.getByRole("button", { name: "重试", exact: true });
    await retry.waitFor();
    assert.equal(await listPlaceholder.count(), 0);
    await retry.click();
    if (pendingGeometry) {
      await page.getByRole("button", { name: /Asset 1/ }).waitFor();
      const readyGeometry = await viewGeometry(page, library);
      pendingGeometry.forEach((before, i) => {
        before.forEach((size, j) =>
          assert.ok(
            Math.abs(size - readyGeometry[i][j]) <= 1,
            `${library} layout ${i} metric ${j}: pending ${size}, ready ${readyGeometry[i][j]}`,
          ),
        );
      });
    }
    const pagination = page.getByRole("navigation", { name: "分页" });
    await pagination
      .getByRole("button", { name: "第 2 页", exact: true })
      .click();
    await page.getByText("Asset 3", { exact: true }).first().waitFor();
    assert.equal(
      await pagination.locator('[aria-current="page"]').textContent(),
      "2",
    );

    // Another user removes the last three items while the old page links are visible.
    total = 2;
    await pagination
      .getByRole("button", { name: "第 3 页", exact: true })
      .click();
    await pagination.waitFor({ state: "detached" });
    await page.getByText("Asset 1", { exact: true }).first().waitFor();
    assert.deepEqual(requests, [1, 1, 2, 3, 1]);
    if (library !== "icons") {
      if (library === "media") assert.equal(reads, 0);
      await page
        .getByRole("button", {
          name: library === "media" ? "查看附件 Asset 1" : "查看 Asset 1 资料",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog", { name: "附件详情" });
      await dialog
        .getByRole("textbox", { name: "标题", exact: true })
        .waitFor();
      const stage = dialog.getByRole("region", { name: "附件预览" });
      if (library === "media") {
        const placeholder = stage.locator("[data-loading-skeleton]");
        await placeholder.waitFor();
        assert.ok(
          (await placeholder.boundingBox()).width > 80,
          "font specimen has room for its placeholder",
        );
        firstSpecimen.resolve();
        await stage.getByText(/HTTP 404/).waitFor();
        assert.equal(await placeholder.count(), 0);
        failSample = false;
        await stage.getByRole("button", { name: "重试" }).click();
      }
      const specimen = stage.getByText(/The quick brown fox/);
      await specimen.waitFor();
      assert.ok(
        await specimen.evaluate((el) =>
          [...document.fonts].some(
            (face) =>
              face.status === "loaded" &&
              el.style.fontFamily.includes(face.family.replaceAll('"', "")),
          ),
        ),
      );
      if (library === "media") {
        await dialog.getByRole("button", { name: "下一附件" }).click();
        await page.locator(".admin-media-file-placeholder").last().waitFor();
        assert.equal(await specimen.count(), 0);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      library +
        ": retries, server page size, and recovery from a removed last page",
    );
  }
  const preview = await browser.newPage();
  await preview.route(base + "/replacement-preview", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="green"/></svg>',
    }),
  );
  await preview.goto(base + "/?replace");
  await preview.getByText("预览加载失败").waitFor();
  await preview.getByRole("button", { name: "更换预览" }).click();
  const image = preview.getByRole("img", { name: "图像样本" });
  await image.waitFor();
  assert.equal(
    await image.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    2,
  );
  await preview.close();
} finally {
  await close();
}

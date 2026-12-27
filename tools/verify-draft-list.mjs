import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const article = {
  id: "article",
  owner: "content",
  label: "文章",
  description: "",
  icon: "book",
  order: 10,
  title_required: true,
  supports_excerpt: true,
  editor: "core.markdown",
};
const note = {
  ...article,
  id: "shuoshuo",
  label: "说说",
  icon: "leaf",
  order: 20,
  title_required: false,
  supports_excerpt: false,
};
const originalTitle = "观察记录";
const notePreview = "傍晚的云慢慢散开";
const date = "2026-11-11T12:00:00Z";
const owner = "7dfab45e-3c60-4a95-98f7-5d994fa160fd";
const first = {
  id: "f381fcec-4c0f-4cc2-9de8-7e278b748a90",
  owner_id: owner,
  type_id: "article",
  title: originalTitle,
  excerpt: "文章的摘要",
  preview: "文章正文",
  author: "fixture-author",
  revision: 1,
  status: "draft",
  is_demo: false,
  language: "zh-CN",
  created_at: date,
  updated_at: date,
  published_at: date,
  published_revision: 1,
  public_path: "/published",
};
const translation = {
  ...first,
  id: "fcb41476-4c5e-4b6e-807a-6354a9b60de9",
  language: "en",
  title: "Translation",
  public_path: "/en/published",
  is_original: false,
};
const articleRows = [
  {
    ...first,
    cover_url: "/cover.png",
    categories: ["自然观察"],
    tags: ["花鸟"],
    comment_count: 4,
    translations: [{ ...first, is_original: true }, translation],
  },
  {
    ...first,
    id: "0c24919d-5d22-443b-aa28-63af9e6784ba",
    title: "无封面草稿",
    published_revision: null,
    public_path: null,
  },
];
const noteRow = {
  ...first,
  type_id: note.id,
  title: "",
  preview: notePreview,
  excerpt: "",
  published_revision: null,
  public_path: null,
};
const ok = (data) => ({ json: { success: true, code: 200, msg: "ok", data } });
const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {DraftList} from "./src/themes/argon/admin/content/draft-list";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";
  const params = new URLSearchParams(location.search);
  const role = params.has("reader") ? "reader" : "admin";
  const type = params.has("note") ? ${JSON.stringify(note)} : ${JSON.stringify(article)};
  const router = {push(href){history.pushState({}, "", href);},prefetch(){}};
  createRoot(document.querySelector("#root")).render(
    <AppRouterContext.Provider value={router}>
      <AdminRequestContext.Provider value={{baseUrl:location.origin, csrfToken:"fixture"}}>
        <AdminAccountContext.Provider value={{id:${JSON.stringify(owner)},role,permissions:{"content:read":"all"}}}>
          <main className="admin-root" style={{padding:12}}>
            <div style={{maxWidth:params.has("narrow") ? 370 : 1100}}>
              <DraftList type={type}/>
            </div>
          </main>
        </AdminAccountContext.Provider>
      </AdminRequestContext.Provider>
    </AppRouterContext.Provider>
  );
`);

async function exercise({ width, compact, narrow, reader, isNote }) {
  const page = await browser.newPage({
    viewport: { width, height: 800 },
    hasTouch: width < 400,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let query;
  let reads = 0,
    optionReads = 0;
  let releaseOptions;
  const optionsGate = new Promise((resolve) => {
    releaseOptions = resolve;
  });
  let releaseQuery;
  const initialRead = new Promise((resolve) => {
    releaseQuery = resolve;
  });
  await page.route("**/cover.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+ioAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await page.route("**/v1/admin/content/**", async (route) => {
    const operation = new URL(route.request().url()).pathname.split("/").pop();
    if (operation === "types")
      return route.fulfill(ok({ items: [article, note] }));
    if (operation === "editor-options") {
      optionReads++;
      if (optionReads === 1) {
        await optionsGate;
        return route.fulfill({
          status: 500,
          json: { success: false, code: 500, msg: "fixture", data: null },
        });
      }
      return route.fulfill(ok({ terms: [] }));
    }
    if (operation === "receipts") {
      assert.ok(!isNote);
      assert.deepEqual(route.request().postDataJSON(), { ids: [first.id] });
      return route.fulfill(
        ok({
          items: [
            {
              id: first.id,
              published_revision: 1,
              published: true,
              applied: 1,
              total: 2,
              pending: 1,
              failed: 0,
              not_configured: 0,
            },
          ],
        }),
      );
    }
    if (operation === "publication")
      return route.fulfill(
        ok({ source_epoch: owner, revision: 1, delivery: [] }),
      );
    if (operation !== "query")
      throw new Error(`Unexpected draft operation: ${operation}`);
    reads++;
    query = route.request().postDataJSON();
    await initialRead;
    const items = isNote
      ? [noteRow]
      : articleRows.filter(
          (item) => query.status !== "published" || item.published_revision,
        );
    await route.fulfill(
      ok({ items, total: 38, page: query.page, page_size: query.page_size }),
    );
  });
  const queryParams = new URLSearchParams();
  if (isNote) queryParams.set("note", "");
  if (reader) queryParams.set("reader", "");
  if (narrow) queryParams.set("narrow", "");
  try {
    await page.goto(`${origin}/?${queryParams}`);
    await page.locator('[data-loading-skeleton="list"]').waitFor();
    releaseQuery();
    const row = page
      .getByRole("row")
      .filter({ hasText: isNote ? notePreview : originalTitle })
      .first();
    await row.waitFor();
    if (!isNote) await row.getByText("1/2", { exact: true }).waitFor();
    // The rows must be usable before secondary metadata settles.
    const filters = page.getByRole("button", { name: /^筛选条件/ });
    await filters.click();
    const tag = page.getByRole("combobox", { name: "标签筛选" });
    assert.ok(await tag.isDisabled());
    releaseOptions();
    const retry = page.getByRole("button", { name: "重试", exact: true });
    await retry.waitFor();
    assert.ok(await row.isVisible());
    await retry.click();
    await page
      .locator('[role="combobox"][aria-label="标签筛选"]:enabled')
      .first()
      .waitFor();
    assert.equal(reads, 1);
    assert.equal(optionReads, 2);
    const reset = page.getByRole("button", { name: "重置筛选" });
    const refresh = page.getByRole("button", { name: "刷新列表" });
    await reset.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector(".admin-draft-list")
          ?.getAttribute("aria-busy") === "false",
    );
    await reset.click();
    assert.ok(await refresh.isEnabled());
    assert.ok(await row.isVisible());
    await filters.click();
    const action = row.getByRole("link", {
      name: reader ? "查看" : "编辑",
      exact: true,
    });
    assert.equal(await action.count(), 1);
    assert.deepEqual(
      await action.evaluate((el) => {
        const style = getComputedStyle(el);
        return { width: style.borderTopWidth, type: style.borderTopStyle };
      }),
      { width: "1px", type: "solid" },
    );
    assert.equal(
      await page.getByRole("columnheader", { name: "作者" }).isVisible(),
      !compact,
    );
    assert.equal(
      await page.getByRole("checkbox", { name: "选择本页" }).isVisible(),
      !compact && !reader,
    );
    if (!isNote && compact) {
      const image = row.locator("img").first();
      const title = row.getByRole("link", { name: originalTitle, exact: true });
      assert.ok((await image.boundingBox()).x > (await title.boundingBox()).x);
    }

    if (compact) {
      assert.equal(
        await row
          .getByRole("button", { name: /^(快速编辑|移至回收站) / })
          .count(),
        0,
      );
      const more = row.getByRole("button", { name: /^更多操作 / });
      await more.focus();
      await more.press("Enter");
      const details = row.getByRole("dialog", { name: /^更多操作 / });
      await details.getByText("fixture-author").waitFor();
      if (!isNote) {
        await details.getByText("自然观察").waitFor();
        await details.getByText("花鸟").waitFor();
        await details.getByText("语言版本").waitFor();
      }
      if (reader) {
        assert.equal(
          await details.getByRole("button", { name: "快速编辑" }).count(),
          0,
        );
        await page.keyboard.press("Escape");
        assert.ok(
          await more.evaluate((node) => document.activeElement === node),
        );
      } else {
        assert.equal(
          await page
            .getByRole("button", { name: "移至回收站", exact: true })
            .count(),
          1,
        );
        await details
          .getByRole("button", { name: "快速编辑", exact: true })
          .click();
        const quick = page.getByRole("textbox", { name: /^标题/ });
        await quick.waitFor();
        await quick.press("Escape");
        await quick.waitFor({ state: "hidden" });
        assert.ok(
          await more.evaluate((node) => document.activeElement === node),
        );
      }
    }

    if (compact && !reader) {
      const toggle = page.getByRole("button", { name: "多选", exact: true });
      await toggle.press("Space");
      await page.getByRole("checkbox", { name: "选择本页" }).check();
      assert.equal(
        await page
          .getByRole("button", { name: "批量编辑", exact: true })
          .count(),
        1,
      );
      await page.getByRole("button", { name: "完成", exact: true }).click();
      assert.equal(
        await page.getByRole("checkbox", { name: "选择本页" }).count(),
        0,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "批量编辑", exact: true })
          .count(),
        0,
      );

      await page.getByRole("button", { name: "筛选条件", exact: true }).click();
      await page
        .getByRole("combobox", { name: "内容状态", exact: true })
        .click();
      await page.getByRole("option", { name: "已发布", exact: true }).click();
      await page.waitForURL("**/*status=published*");
      await page
        .getByRole("combobox", { name: "内容语言筛选", exact: true })
        .click();
      await page.getByRole("option", { name: "简体中文", exact: true }).click();
      await page.waitForURL("**/*language=zh-CN*");
      await page.getByRole("button", { name: /^筛选条件/ }).click();
      const sort = page.getByRole("button", { name: /^排序字段/ });
      await sort.click();
      await page
        .getByRole("combobox", { name: "排序方向", exact: true })
        .click();
      await page.getByRole("option", { name: "升序", exact: true }).click();
      await page.waitForURL("**/*direction=asc*");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "下一页", exact: true }).click();
      await page.waitForURL("**/*page=2*");
      await page
        .getByRole("button", { name: "第 2 页", exact: true })
        .waitFor();
      assert.equal(query.type_id, "article");
    }

    assert.ok(
      await page
        .locator(".admin-draft-collection")
        .evaluate((list) => list.scrollWidth <= list.clientWidth + 1),
    );
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth + 1,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      `${width}px: ${compact ? "compact" : "table"} ${reader ? "read-only" : "editable"} ${isNote ? "note" : "article"} list verified`,
    );
  } finally {
    releaseOptions();
    releaseQuery();
    await page.close();
  }
}
try {
  await exercise({ width: 320, compact: true });
  await exercise({ width: 390, compact: true, isNote: true, reader: true });
  await exercise({ width: 1280, compact: true, narrow: true });
  await exercise({ width: 1280, compact: false });
} finally {
  await close();
}

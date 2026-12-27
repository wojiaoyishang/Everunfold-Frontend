import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {GlossaryAdminPage} from "./src/themes/argon/admin/glossary/page";
  import {FocusMode} from "./src/core/browser/focus-mode";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
  createRoot(document.querySelector("#root")).render(
    <AppRouterContext.Provider value={{push(href){window.fixtureDestination=href}}}>
      <FocusMode/>
      <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
        <AdminAccountContext.Provider value={{id:"tester",role:location.search === "?readonly" ? "reader" : "admin"}}>
          <ToastProvider><main className="admin-root"><a href="/other">离开测试</a><GlossaryAdminPage/></main></ToastProvider>
        </AdminAccountContext.Provider>
      </AdminRequestContext.Provider>
    </AppRouterContext.Provider>
  );
`);
const ok = (data) => ({ json: { success: true, code: 200, msg: "ok", data } });
const pageOf = (items) => ({
  items,
  total: items.length,
  page: 1,
  page_size: 100,
});
const row = (title, tags = []) => ({
  id: randomUUID(),
  language: "*",
  slug: title.toLowerCase(),
  title,
  summary: "",
  aliases: [],
  tags,
  auto_match_title: true,
  match_rules: [],
  status: "draft",
  revision: 1,
  updated_at: "2025-06-10T00:00:00Z",
  published_at: null,
});
const first = row("Alpha", ["星系"]),
  second = row("Beta");
const blocks = ["First block", "Last block"].map((content) => ({
  id: randomUUID(),
  type: "markdown",
  content,
}));
const detail = (item, body = blocks) => ({
  ...item,
  body,
  created_by: first.id,
  updated_by: first.id,
});
const api = "**/v1/plugins/everunfold.glossary/admin/";
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      hasTouch: width === 390,
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(api + "query", (route) => {
      const { tag } = route.request().postDataJSON();
      const items = [first, second].filter(
        (item) => !tag || item.tags.includes(tag),
      );
      return route.fulfill(ok({ ...pageOf(items), popular_tags: ["星系"] }));
    });
    const mention = {
      id: randomUUID(),
      language: "*",
      slug: "银河",
      title: "银河",
      summary: "",
    };
    const manual = {
      id: randomUUID(),
      language: "*",
      slug: "星河",
      title: "星河",
      summary: "",
    };
    const incoming = {
      ...mention,
      id: randomUUID(),
      slug: "彗星",
      title: "彗星",
    };
    const shared = {
      ...mention,
      id: randomUUID(),
      slug: "恒星",
      title: "恒星",
    };
    await page.route("**/v1/plugins/everunfold.glossary/index*", (route) =>
      route.fulfill(
        ok({
          revision: "1",
          terms: [mention, manual, incoming, shared].map((item) => ({
            ...item,
            aliases: [],
            path: "/glossary/" + item.slug,
          })),
        }),
      ),
    );
    const article = {
      id: randomUUID(),
      title: "星象笔记",
      language: "zh-CN",
      path: "/sky",
      reasons: ["mention"],
      shared_tags: [],
    };
    const extra = {
      ...article,
      id: randomUUID(),
      title: "银河手册",
      path: "/manual",
      reasons: ["manual"],
    };
    await page.route(api + "articles/preview", (route) => {
      const {
        term_id,
        article_relations = [],
        search,
      } = route.request().postDataJSON();
      const excluded = article_relations.some(
        (e) => e.target_id === article.id && e.mode === "exclude",
      );
      const manual = article_relations.some(
        (e) => e.target_id === extra.id && e.mode === "include",
      );
      return route.fulfill(
        ok({
          term_id,
          articles: [
            ...(manual ? [extra] : []),
            ...(excluded ? [] : [article]),
          ],
          excluded: excluded ? [article] : [],
          candidates: search === "手册" ? [extra] : [],
        }),
      );
    });
    await page.route(api + "relations/preview", (route) => {
      const {
        term_id,
        title,
        tags,
        relations = [],
      } = route.request().postDataJSON();
      const terms = [
        { ...mention, source: "auto", reasons: ["outgoing"], shared_tags: [] },
      ];
      if (title === second.title)
        terms.push({
          ...incoming,
          source: "auto",
          reasons: ["incoming"],
          shared_tags: [],
        });
      if (tags?.includes("星系"))
        terms.push({
          ...shared,
          source: "auto",
          reasons: ["tags"],
          shared_tags: ["星系"],
        });
      const excluded = new Set(
        relations
          .filter((item) => item.mode === "exclude")
          .map((item) => item.target_id),
      );
      return route.fulfill(
        ok({ term_id, terms: terms.filter((item) => !excluded.has(item.id)) }),
      );
    });
    const previewRelease = Promise.withResolvers();
    await page.route(api + "preview", async (route) => {
      await previewRelease.promise;
      await route.fulfill(ok({ hits: [] }));
    });
    const storedHooks = [];
    const hookWrites = [];
    let holdDetail = false;
    let holdTerm = false;
    const detailStarted = Promise.withResolvers(),
      detailRelease = Promise.withResolvers();
    const termStarted = Promise.withResolvers(),
      termRelease = Promise.withResolvers();
    const uploadStarted = Promise.withResolvers(),
      uploadRelease = Promise.withResolvers();
    let termUpdates = 0;
    await page.route("**/v1/admin/media/upload?*", async (route) => {
      uploadStarted.resolve();
      await uploadRelease.promise;
      await route.abort();
    });
    await page.route(api + "hooks/query", (route) =>
      route.fulfill(ok(pageOf(storedHooks))),
    );
    await page.route(api + "hooks", (route) => {
      const payload = route.request().postDataJSON();
      hookWrites.push(payload);
      const term = {
        id: payload.term_id,
        slug: "retry-me",
        title: "Retry me",
        summary: "",
        language: "*",
        aliases: [],
        path: "/glossary/retry-me",
      };
      const entry = {
        id: payload.hook_id,
        ...payload.fields,
        term,
        revision: 1,
        status: "active",
        updated_at: first.updated_at,
      };
      if (entry.selector === "body")
        return route.fulfill({ status: 422, json: { code: 422 } });
      if (!storedHooks.some((h) => h.id === entry.id)) storedHooks.push(entry);
      if (
        hookWrites.length === 2 ||
        (entry.selector === "#standalone" &&
          hookWrites.filter((h) => h.fields.selector === entry.selector)
            .length === 1)
      )
        return route.abort();
      return route.fulfill(ok(entry));
    });
    await page.route(api + "terms/*", async (route) => {
      const item = route.request().url().endsWith(first.id) ? first : second;
      if (route.request().method() === "PATCH") termUpdates++;
      if (holdDetail && item === first) {
        detailStarted.resolve();
        await detailRelease.promise;
      }
      return route.fulfill(ok(detail(item)));
    });
    const creates = [];
    await page.route(api + "terms", async (route) => {
      const payload = route.request().postDataJSON();
      creates.push(payload);
      if (holdTerm) {
        termStarted.resolve();
        await termRelease.promise;
      }
      if (creates.length === 1) return route.abort();
      if (JSON.stringify(creates[0]) !== JSON.stringify(payload))
        return route.fulfill({ status: 409, json: { code: 40937 } });
      return route.fulfill(
        ok(
          detail(
            { ...first, ...payload.fields, id: payload.term_id },
            payload.fields.body,
          ),
        ),
      );
    });
    await page.goto(origin + "/?term=" + second.id);
    const title = page.getByPlaceholder("例如：专有名词");
    const alpha = page.getByRole("button", { name: /Alpha/ });
    const beta = page.getByRole("button", { name: /Beta/ });
    const save = page.getByRole("button", { name: "保存更改", exact: true });
    const undo = page.getByRole("button", { name: "撤销修改", exact: true });
    const create = page.getByRole("button", { name: "新建术语", exact: true });
    const seeTitle = (text) =>
      page.waitForFunction(
        (title) =>
          document.querySelector('input[placeholder="例如：专有名词"]')
            ?.value === title,
        text,
      );
    const dialog = page.getByRole("alertdialog");
    const cancel = async () => {
      await dialog.getByRole("button", { name: "取消" }).click();
      await dialog.waitFor({ state: "detached" });
    };
    const discard = async () => {
      await dialog.getByRole("button", { name: "放弃并切换" }).click();
      await dialog.waitFor({ state: "detached" });
    };
    const hookSelect = page.getByPlaceholder(
      "#avatar 或 .article-header .avatar",
    );
    const hookNew = page.getByRole("button", {
      name: "新建页面触发",
      exact: true,
    });
    const hookSave = page.getByRole("button", {
      name: "保存触发",
      exact: true,
    });
    const beforeUnloadGuard = () =>
      page.evaluate(
        () =>
          !window.dispatchEvent(
            new Event("beforeunload", { cancelable: true }),
          ),
      );
    await seeTitle("Beta");
    const seo = page.locator("section#glossary-seo.admin-settings-section");
    await seo
      .getByRole("heading", { name: "搜索与分享", exact: true })
      .waitFor();
    await seo.getByRole("textbox", { name: "搜索标题", exact: true }).waitFor();
    await seo.getByRole("textbox", { name: "搜索描述", exact: true }).waitFor();

    const filter = page.getByRole("searchbox", { name: "按标签筛选" });
    await beta.waitFor();
    await filter.fill(" 星系 ");
    await filter.press("Enter");
    await beta.waitFor({ state: "detached" });
    await alpha.getByText("#星系").waitFor();
    await filter.fill("");
    await beta.waitFor();
    assert.equal(await title.inputValue(), "Beta");

    const tags = page.locator("#glossary-tags");
    const tagInput = tags.getByRole("textbox", { name: "术语标签" });
    if (width === 390) await tagInput.tap();
    else await tagInput.click();
    const outline = () =>
      tagInput.evaluate((el) => getComputedStyle(el).outlineStyle);
    assert.equal(await outline(), "none");
    await tagInput.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(
      await tagInput.evaluate((el) => el === document.activeElement),
      true,
    );
    assert.equal(await outline(), "solid");
    const articles = page.locator("#glossary-articles");
    const action = (name) =>
      articles.getByRole("button", { name, exact: true });
    await action("排除 · 星象笔记").click();
    await articles.getByText("已排除 1 条").click();
    await action("恢复 · 星象笔记").click();
    await articles.getByRole("searchbox").fill("手册");
    await action("添加 · 银河手册").click();
    await action("移除 · 银河手册").click();
    assert.ok(await save.isDisabled());
    const removeTag = (name) =>
      tags.getByRole("button", { name: "移除术语标签：" + name, exact: true });
    const relations = page.locator("#glossary-relations");
    const reason = (name) =>
      relations.getByRole("listitem").filter({ hasText: name });
    await reason("彗星").getByText("提及本词条").waitFor();
    assert.equal(await reason("恒星").count(), 0);
    await tags.getByRole("button", { name: "星系", exact: true }).click();
    await reason("恒星")
      .getByText(/共同标签.*星系/)
      .waitFor();
    const waitForExclusion = (excluded) =>
      page.waitForRequest((request) => {
        if (!request.url().endsWith("/relations/preview")) return false;
        const payload = request.postDataJSON();
        return (
          payload.term_id === second.id &&
          payload.tags?.includes("星系") &&
          payload.relations?.some(
            (edge) => edge.mode === "exclude" && edge.target_id === shared.id,
          ) === excluded
        );
      });
    const excluded = waitForExclusion(true);
    await relations.getByRole("button", { name: "排除 · 恒星" }).click();
    await excluded;
    await relations.getByText("已排除 1 条").click();
    const restored = waitForExclusion(false);
    await relations.getByRole("button", { name: "恢复 · 恒星" }).click();
    await restored;
    await reason("恒星")
      .getByText(/共同标签.*星系/)
      .waitFor();
    await removeTag("星系").click();
    await reason("恒星").waitFor({ state: "detached" });
    assert.ok(await save.isDisabled());
    await reason("银河").getByText("正文提及").waitFor();
    await relations.getByRole("button", { name: "排除 · 银河" }).click();
    await relations.getByText("已排除 1 条").click();
    await relations.getByRole("button", { name: "恢复 · 银河" }).click();
    await relations.getByRole("searchbox").fill("星河");
    await relations.getByRole("button", { name: "添加 · 星河" }).click();
    assert.ok(await save.isEnabled());
    await relations.getByRole("button", { name: "移除 · 星河" }).click();
    assert.ok(await save.isDisabled());
    await alpha.click();
    await seeTitle("Alpha");
    const sample = page.getByRole("textbox", { name: "匹配测试" });
    await sample.fill("这段话用于比较匹配结果加载前后的布局。");
    const pendingPreview = page
      .locator("[data-loading-skeleton]")
      .filter({ hasText: "正在测试匹配规则…" });
    await pendingPreview.waitFor();
    const pendingSize = await pendingPreview.boundingBox();
    assert.ok(pendingSize.height > 40);
    previewRelease.resolve();
    const readyPreview = page
      .getByRole("status")
      .filter({ hasText: "已命中 0 处" });
    await readyPreview.waitFor();
    assert.equal(await pendingPreview.count(), 0);
    const readySize = await readyPreview.boundingBox();
    assert.ok(
      Math.abs(readySize.height - pendingSize.height) <= 1,
      `matching preview height before: ${pendingSize.height}, after: ${readySize.height}`,
    );
    await sample.fill("");
    await title.fill("Unpublished title");
    assert.equal(await beforeUnloadGuard(), true);
    await beta.click();
    await cancel();
    assert.equal(await title.inputValue(), "Unpublished title");
    await page.getByRole("link", { name: "离开测试" }).click();
    await cancel();
    assert.equal(await title.inputValue(), "Unpublished title");
    await beta.click();
    await discard();
    await seeTitle("Beta");
    assert.equal(await beforeUnloadGuard(), false);

    // A late detail response must never replace the last selected term.
    holdDetail = true;
    await alpha.click();
    await detailStarted.promise;
    assert.ok(await title.isDisabled());
    await beta.click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector('input[placeholder="例如：专有名词"]')
          .matches(":disabled"),
    );
    detailRelease.resolve();
    await seeTitle("Beta");
    assert.equal(await title.isDisabled(), false);

    // Use the real keyboard drag sensor and restore the server order.
    const blockIds = () =>
      page
        .locator("[data-block-id]")
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.blockId));
    const order = await blockIds();
    const handle = page.getByRole("button", { name: "拖动第 1 块排序" });
    await title.fill("Ordering");
    await handle.focus();
    await page.keyboard.press("Space");
    await page.locator('[data-dragging="true"]').waitFor();
    assert.ok(await save.isDisabled());
    assert.ok(await alpha.isDisabled());
    await page.keyboard.press("End");
    await page.keyboard.press("Space");
    await page.waitForFunction(
      (id) => document.querySelector("[data-block-id]")?.dataset.blockId === id,
      order[1],
    );
    assert.deepEqual(await blockIds(), [...order].reverse());
    await undo.click();
    assert.deepEqual(await blockIds(), order);
    assert.equal(await title.inputValue(), "Beta");

    // Pasting an image inserts an actual queue marker before the upload resolves.
    const editable = page
      .locator('[data-block-id] [contenteditable="true"]')
      .first();
    await editable.focus();
    await editable.evaluate((node) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(
        new File([new Uint8Array([137, 80, 78, 71])], "example.png", {
          type: "image/png",
        }),
      );
      node.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await uploadStarted.promise;
    assert.ok(await save.isDisabled());
    await create.click();
    await cancel();
    assert.equal(await title.inputValue(), "Beta");
    await create.click();
    await discard();
    uploadRelease.resolve();
    await seeTitle("");
    await page
      .getByRole("region", { name: "通知" })
      .waitFor({ state: "detached" });
    assert.ok(await save.isDisabled());

    // Both a child hook draft and a staged hook participate in leave protection.
    await hookNew.click();
    await hookSelect.fill("#one");
    await alpha.click();
    await cancel();
    assert.equal(await hookSelect.inputValue(), "#one");
    await hookSave.click();
    await alpha.click();
    await cancel();
    await title.fill("Retry me");
    await tagInput.fill("星系， ＮＡＳＡ, nasa");
    await tagInput.press("Enter");
    await removeTag("NASA").waitFor();
    await hookNew.click();
    await hookSelect.fill("#two");
    assert.ok(await save.isDisabled());
    await hookSave.click();

    await hookNew.click();
    await hookSelect.fill("body");
    await hookSave.click();

    // A server write can succeed even though the browser never sees its response.
    holdTerm = true;
    await save.click();
    await termStarted.promise;
    assert.ok(await alpha.isDisabled());
    assert.ok(await create.isDisabled());
    termRelease.resolve();
    await page
      .getByRole("alert")
      .filter({ hasText: "暂时无法确认保存结果" })
      .waitFor();
    await save.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "还有 2 个页面触发等待确认" })
      .waitFor();
    assert.deepEqual(creates[1], creates[0]);
    assert.deepEqual(creates[0].fields.tags, ["星系", "NASA"]);
    await removeTag("星系").waitFor();
    await removeTag("NASA").waitFor();
    assert.equal(creates.length, 2);
    assert.deepEqual(
      hookWrites.map((h) => h.fields.selector),
      ["#one", "#two"],
    );
    assert.ok(await page.getByRole("button", { name: /#two/ }).isDisabled());
    await save.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "请修正未通过校验的页面触发" })
      .waitFor();
    const invalid = page.getByRole("button", { name: /body.*需修正/ });
    await invalid.click();
    await hookSelect.fill("#corrected");
    await hookSave.click();
    await save.click();
    await page.getByText("术语与 1 个页面触发已保存。").waitFor();
    assert.deepEqual(hookWrites[1], hookWrites[2]);
    assert.equal(termUpdates, 0);
    assert.equal(creates.length, 2);
    assert.deepEqual(
      hookWrites.map((h) => h.fields.selector),
      ["#one", "#two", "#two", "body", "#corrected"],
    );
    assert.equal(await beforeUnloadGuard(), false);
    assert.ok(await save.isDisabled());
    assert.equal(hookWrites[3].hook_id, hookWrites[4].hook_id);
    assert.notEqual(hookWrites[3].operation_id, hookWrites[4].operation_id);
    await hookNew.click();
    await hookSelect.fill("#standalone");
    await hookSave.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "当前触发输入已保留" })
      .waitFor();
    await hookSave.click();
    await page.getByText("页面触发已保存。", { exact: true }).waitFor();
    assert.deepEqual(hookWrites.at(-1), hookWrites.at(-2));
    await page.waitForFunction(() =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    );
    assert.ok(await save.isDisabled());

    await page.goto(origin + "/?readonly");
    await alpha.click();
    await seeTitle("Alpha");
    assert.ok(await title.isDisabled());
    assert.ok(await tagInput.isDisabled());
    assert.ok(await removeTag("星系").isDisabled());
    assert.ok(await save.isDisabled());
    await page
      .locator("form")
      .last()
      .evaluate((form) => form.requestSubmit());
    assert.equal(termUpdates, 0);
    assert.deepEqual(errors, []);
    console.log(
      width +
        "px: tags, relation reasons, SEO, dirty navigation, latest detail, keyboard reorder/undo, pending upload, nested drafts and idempotent retries passed.",
    );
    await page.close();
  }
} finally {
  await close();
}

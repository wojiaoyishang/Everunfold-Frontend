import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const drafts = ["星空", "海洋"].map((title, index) => ({
  id: `82b6eb93-af76-46ca-9ac3-fea8427747e${index}`,
  type_id: "article",
  title,
  excerpt: "",
  language: "zh-CN",
  status: "draft",
  revision: 3,
  collaboration_seq: 8,
  is_demo: false,
  preview: "",
  author: "editor",
  created_at: "2026-11-11T12:00:00Z",
  updated_at: "2026-11-11T12:00:00Z",
}));

const { browser, origin, close } = await openBrowserFixture(`
  import {useState} from "react";
  import {createRoot} from "react-dom/client";
  import {AdminAccountContext,AdminRequestContext} from "./src/core/admin/account-context";
  import {AdminPluginRuntimeContext} from "./src/core/plugins/runtime/context";
  import {createPluginRegistry} from "./src/core/plugins/create-registry";
  import {LocaleProvider} from "./src/core/i18n/provider";
  import writing from "./src/plugins/ai-writing/plugin";
  import components from "./src/plugins/ai-writing/components";
  import {TagAuthoringActions} from "./src/themes/argon/admin/components/tag-authoring-actions";
  import {AuthoringField} from "./src/themes/argon/admin/components/authoring-field";
  import {EditorPanels} from "./src/themes/argon/admin/content/editor-panels";
  import {PageSettings} from "./src/themes/argon/admin/pages/page-settings";
  import {BatchEditor} from "./src/themes/argon/admin/content/batch-editor";
  import {QuickEditor} from "./src/themes/argon/admin/content/quick-editor";
  import "./src/app/globals.css";
  import "./src/themes/argon/shared.css";
  import "./src/themes/argon/admin/admin.css";

  const runtime = {
    components: new Map([[writing.id,components]]),
    fieldHooks: createPluginRegistry([writing]).adminFormFieldHooks,
  };
  const mode = location.search.slice(1);
  const glossary = mode === "glossary";
  const drafts = ${JSON.stringify(drafts)};
  const binding = {
    scene: glossary ? "glossary.edit" : "content.article.edit",
    resourceKey: "draft",
    source: () => ({language:"zh-CN",title:"星空",body:"术语正文"}),
  };
  function Editor(){
    const [tags,setTags] = useState(["手选"]);
    const [excerpt,setExcerpt] = useState("");
    window.changeTags = setTags;
    window.changeExcerpt = setExcerpt;
    const callbacks = {onClose:()=>{}, onSaved:()=>{}};
    return (
      <main className="admin-root" data-admin-motion="system">
        {mode === "quick" ? <QuickEditor item={{...drafts[0],tags}} type={{id:"article"}} terms={[]} {...callbacks}/>
          : mode === "batch" ? <BatchEditor mode="edit" rows={drafts} {...callbacks}/>
          : mode === "page" ? <PageSettings compact disabled={false} value={{title:"星空",tags}}
              change={patch=>setTags(patch.tags)}
              authoring={{scene:"pages.edit",source:()=>({title:"星空",language:"zh-CN",summary:"页面说明"})}} />
          : glossary
          ? <TagAuthoringActions binding={binding} value={tags} onChange={setTags} disabled={false}/>
          : <EditorPanels type={{id:mode || "article",panels:["tags"]}} authoringLanguage="zh-CN" terms={[]}
              fields={{title:"星空",body:[{type:"markdown",content:"文章正文"}],settings:{tags}}}
              onChange={fields=>setTags(fields.settings.tags)} disabled={false} />}
        <output>{JSON.stringify(tags)}</output>
        <AuthoringField binding={{...binding,field:glossary?"summary":"excerpt"}} label="摘要" maxLength={200} value={excerpt} onChange={setExcerpt}/>
      </main>
    );
  }
  createRoot(document.getElementById("root")).render(
    <LocaleProvider initial={glossary?"en":"zh-CN"} privateUI>
      <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}>
        <AdminAccountContext value={{id:"editor",role:"editor"}}>
          <AdminPluginRuntimeContext value={runtime}><Editor/></AdminPluginRuntimeContext>
        </AdminAccountContext>
      </AdminRequestContext>
    </LocaleProvider>
  );
`);

const ok = (data) => ({ json: { success: true, code: 200, data } });
const api = "**/v1/plugins/core.ai-writing/";
try {
  for (const mode of [
    "article",
    "glossary",
    "shuoshuo",
    "page",
    "quick",
    "batch",
  ]) {
    const glossary = mode === "glossary";
    const width = ["article", "quick"].includes(mode) ? 1280 : 320;
    const scene =
      {
        glossary: "glossary.edit",
        shuoshuo: "content.shuoshuo.edit",
        page: "pages.edit",
      }[mode] ?? "content.article.edit";
    const page = await browser.newPage({
      viewport: { width, height: 820 },
      reducedMotion: glossary ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    const requests = [];
    let noSuggestions = false;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(api + "availability", (route) =>
      route.fulfill(
        ok({
          revision: 2,
          enabled: true,
          fields: { [scene]: ["tags", glossary ? "summary" : "excerpt"] },
          providers: [{ id: "one", name: "Provider", model: "model" }],
          default_provider_id: "one",
          restricted_by_default: {},
        }),
      ),
    );
    await page.route(api + "generations", (route) => {
      const request = route.request().postDataJSON();
      requests.push(request);
      const tags = request.field === "tags";
      return route.fulfill(
        ok({
          id: request.request_id,
          status: "succeeded",
          error: null,
          text: tags ? null : "文案建议",
          tags: !tags
            ? null
            : noSuggestions
              ? { existing: [], suggested: [] }
              : {
                  existing: ["星云", "星系"],
                  suggested: [
                    requests.length === 1 ? "天体" : "银河",
                    "x".repeat(60),
                  ],
                },
        }),
      );
    });
    const reads = [];
    await page.route("**/v1/admin/content/detail", (route) => {
      const { id } = route.request().postDataJSON();
      const draft = drafts.find((item) => item.id === id);
      reads.push(id);
      return route.fulfill(
        ok({
          ...draft,
          body: [
            {
              id: "8f2406ec-ffd8-4067-9e26-86453db81805",
              type: "markdown",
              content: draft.title + "正文",
            },
          ],
          settings: { tags: ["手选"] },
        }),
      );
    });
    await page.route("**/v1/admin/content/batch", (route) =>
      route.fulfill(
        ok({ items: drafts.map((draft) => ({ ...draft, body: [] })) }),
      ),
    );
    await page.goto(origin + "/?" + mode);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const checkbox = (name) =>
      page.getByRole("checkbox", { name, exact: true });
    const open = button(glossary ? "Suggest tags with AI" : "AI 自动选标签");
    const generate = button(glossary ? "Generate" : "生成");
    const add = button(glossary ? "Add selected tags" : "添加所选标签");
    const dialog = page.getByRole("dialog");
    const names = async () =>
      JSON.parse(await page.locator("output").innerText());
    if (mode === "quick" || mode === "batch") {
      const bulk = mode === "batch";
      if (!bulk) await page.getByLabel("标题", { exact: true }).fill("新标题");
      await open.first().waitFor();
      assert.deepEqual(reads, []);
      await open.nth(bulk ? 1 : 0).click();
      await generate.click();
      await add.click();
      await add.waitFor({ state: "detached" });
      const draft = drafts[bulk ? 1 : 0];
      assert.equal(requests[0].resource_id, draft.id);
      assert.equal(requests[0].title, bulk ? draft.title : "新标题");
      assert.equal(requests[0].body, draft.title + "正文");
      assert.deepEqual(requests[0].selected_tags, ["手选"]);
      if (bulk) await button("移除待添加的标签 星云").click();
      const request = page.waitForRequest("**/v1/admin/content/batch");
      await button("保存到草稿").click();
      const { items, patch } = (await request).postDataJSON();
      if (bulk) {
        assert.deepEqual(patch, {});
        assert.equal("add_tags" in items[0], false);
        assert.deepEqual(items[1].add_tags, ["星系"]);
      } else {
        assert.deepEqual(patch.tags.values, ["手选", "星云", "星系"]);
      }
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    await open.click();
    assert.equal(requests.length, 0);
    await generate.click();
    await checkbox("天体").waitFor();
    assert.equal(requests[0].scene, scene);
    if (mode === "shuoshuo" || mode === "page") {
      if (mode === "page") assert.equal(requests[0].summary, "页面说明");
      else assert.equal(requests[0].body, "文章正文");
      await add.click();
      await dialog.waitFor({ state: "detached" });
      assert.deepEqual(await names(), ["手选", "星云", "星系"]);
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    assert.equal(requests[0].body, glossary ? "术语正文" : "文章正文");
    assert.deepEqual(requests[0].selected_tags, ["手选"]);
    assert.equal(await checkbox("星系").isChecked(), true);
    assert.equal(await checkbox("天体").isChecked(), false);
    assert.ok(
      await dialog.evaluate(
        (node) =>
          node.scrollWidth <= node.clientWidth &&
          node.getBoundingClientRect().width <= window.innerWidth,
      ),
    );
    await checkbox("天体").press("Space");
    assert.equal(await checkbox("天体").isChecked(), true);
    await button(glossary ? "Regenerate" : "重新生成").click();
    await checkbox("银河").waitFor();
    assert.equal(await checkbox("银河").isChecked(), false);
    assert.deepEqual(await names(), ["手选"]);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(
      await open.evaluate((node) => node === document.activeElement),
      true,
    );
    assert.deepEqual(await names(), ["手选"]);
    await open.click();
    await generate.click();
    await checkbox("星系").click();
    await checkbox("银河").click();
    await page.evaluate(() => window.changeTags(["手选", "协同", "星云"]));
    await checkbox("星云").waitFor({ state: "detached" });
    await add.click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(await names(), ["手选", "协同", "星云", "银河"]);
    noSuggestions = true;
    await open.click();
    await generate.click();
    await page
      .getByText(
        glossary ? "No additional tags to suggest." : "暂无可添加的标签。",
      )
      .waitFor();
    assert.equal(await add.count(), 0);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const limit = glossary ? 20 : 30;
    await page.evaluate(
      (limit) =>
        window.changeTags(
          Array.from({ length: limit }, (_, index) => String(index)),
        ),
      limit,
    );
    await open.click();
    assert.equal(await generate.isDisabled(), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await button(glossary ? "Write with AI" : "AI 辅助生成").click();
    await generate.click();
    const adopt = button(glossary ? "Use suggestion" : "采用");
    await adopt.waitFor();
    assert.equal("selected_tags" in requests.at(-1), false);
    await page.evaluate(() => window.changeExcerpt("同步修改"));
    await adopt.click();
    await button(glossary ? "Replace current text" : "确认覆盖").click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByLabel(glossary ? "Excerpt" : "摘要", { exact: true })
        .inputValue(),
      "文案建议",
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await close();
}

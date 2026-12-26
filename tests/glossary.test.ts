import { snapshot } from "./fixtures";
import { contentGlossaryOptions } from "@/core/glossary/activation";
import assert from "node:assert/strict";
import test from "node:test";
import {
  mediaReferenceId,
  parseSiteMediaReference,
  siteMediaReference,
} from "../src/core/media/references";

import {
  matchGlossaryText,
  type GlossaryMatchTerm,
} from "@/core/glossary/match";
import {
  renderGlossaryContent,
  renderGlossaryPreview,
} from "@/core/glossary/content";
import {
  clearGlossaryCache,
  loadGlossaryMatches,
} from "@/core/glossary/runtime";
import { readProtectedGlossaryMatches } from "@/core/contracts/glossary";
import type { AuthUser } from "@/core/contracts/auth";
import { filterGlossaryTerms } from "@/core/glossary/search";
import {
  decodeGlossarySlug,
  glossaryEditHref,
  glossaryEditorId,
  glossarySlug,
  glossaryTermPath,
} from "@/core/glossary/routes";
import { initialCatalog } from "@/core/i18n/catalog";

test("glossary editing opens a stable term ID only for global content editors", () => {
  const id = "8dd0b709-2870-4028-b84e-806af06bc194";
  const editor: AuthUser = {
    id: "00000000-0000-0000-0000-000000000001",
    username: "editor",
    display_name: "Editor",
    role: "user",
    permissions: { "content:read": "all", "content:write": "all" },
  };
  assert.equal(glossaryEditHref(id, null), null);
  assert.equal(
    glossaryEditHref(id, { ...editor, must_change_password: true }),
    null,
  );
  assert.equal(
    glossaryEditHref(id, {
      ...editor,
      permissions: { "content:read": "all", "content:write": "own" },
    }),
    null,
  );
  assert.equal(
    glossaryEditHref(id, { ...editor, permissions: { "content:read": "all" } }),
    null,
  );
  const href = glossaryEditHref(id, editor);
  assert.equal(href, `/admin/glossary?term=${id}`);
  assert.equal(
    glossaryEditorId(
      new URL(href, "https://example.test").searchParams.get("term"),
    ),
    id,
  );
  assert.equal(glossaryEditorId(`${id}/edit`), null);
  assert.equal(glossaryEditHref("中文名", editor), null);
});

test("glossary routes decode a term once across direct and localized links", () => {
  for (const slug of ["示例词条", "campfire"]) {
    assert.equal(decodeGlossarySlug(slug), slug);
    assert.equal(decodeGlossarySlug(encodeURIComponent(slug)), slug);
    for (const language of ["*", "en"]) {
      const path = glossaryTermPath({ slug, language }, initialCatalog);
      assert.ok(path);
      assert.equal(glossarySlug(path, initialCatalog), slug);
    }
  }
  for (const segment of ["", "%E9", "%2F", "%25E9", "%2E%2E", "word%C2%A0"])
    assert.equal(decodeGlossarySlug(segment), undefined);
});

test("reader glossary enhancements follow the applied backend plugin selection", () => {
  const site = snapshot().site;
  const fields = {
    show_glossary_tooltips: false,
    show_glossary_footnotes: true,
  };
  assert.equal(contentGlossaryOptions(site, fields), undefined);
  const settings = {
    site: {
      name: site.name,
      author: site.author,
      description: site.description,
    },
    theme: {},
  };
  const id = "everunfold.glossary";
  for (const extensions of [
    { enabled_plugins: [] },
    { disabled_plugins: [id] },
  ]) {
    assert.equal(
      contentGlossaryOptions(
        { ...site, settings: { ...settings, extensions } },
        fields,
      ),
      undefined,
    );
  }
  for (const extensions of [
    { enabled_plugins: [id] },
    { disabled_plugins: [] },
    undefined,
  ]) {
    const applied = { ...site, settings: { ...settings, extensions } };
    assert.deepEqual(contentGlossaryOptions(applied, fields), {
      auto_match: true,
      max_matches_per_page: 20,
      popup_source: "content",
      show_tooltips: false,
      show_footnotes: true,
    });
  }
});

function term(
  id: string,
  title: string,
  matched_texts = [title],
): GlossaryMatchTerm {
  return {
    id,
    language: "zh-CN",
    slug: id,
    title,
    summary: title,
    aliases: [],
    path: `/glossary/${id}`,
    body: [
      {
        id: `${id}-definition`,
        type: "markdown",
        content: title,
      },
    ],
    media_urls: {},
    matched_texts,
  };
}

test("glossary matching finds Chinese terms inside prose", () => {
  assert.deepEqual(
    matchGlossaryText(
      "今天遇见了金灵，她正在看云。",
      [term("jin", "金灵")],
      20,
    ),
    [
      {
        start: 5,
        end: 7,
        text: "金灵",
        term: term("jin", "金灵"),
      },
    ],
  );
});

test("glossary matching prefers longer aliases and avoids overlapping matches", () => {
  const long = term("camp", "Campfire", ["Campfire story"]);
  const short = term("fire", "Fire", ["Campfire"]);
  const matches = matchGlossaryText(
    "A campfire story begins.",
    [short, long],
    20,
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.term.id, "camp");
  assert.equal(matches[0]?.text, "campfire story");
});

test("ASCII terms do not match inside a larger word", () => {
  const matches = matchGlossaryText(
    "JSON contains json but not JS.",
    [term("js", "JS")],
    20,
  );
  assert.equal(matches.at(-1)?.text, "JS");
  assert.equal(matches.length, 1);
});

test("glossary matching honors the page-wide limit", () => {
  const matches = matchGlossaryText("金灵 金灵 金灵", [term("jin", "金灵")], 2);
  assert.equal(matches.length, 2);
});

test("article-scoped regex results honor case, boundaries and priority", () => {
  const sensitive = {
    ...term("ai", "AI"),
    matched_patterns: [
      { text: "AI", case_sensitive: true, whole_word: true, priority: 15 },
    ],
  };
  const sensitiveHits = matchGlossaryText("AI ai AIS", [sensitive], 10);
  assert.deepEqual(
    sensitiveHits.map((match) => match.text),
    ["AI"],
  );

  const partial = {
    ...term("partial", "code"),
    matched_patterns: [
      { text: "code", case_sensitive: false, whole_word: false, priority: 1 },
    ],
  };
  assert.deepEqual(
    matchGlossaryText("encode", [partial], 10).map((match) => match.text),
    ["code"],
  );
  const high = {
    ...term("high", "AI"),
    matched_patterns: [
      { text: "AI", case_sensitive: false, whole_word: true, priority: 80 },
    ],
  };
  const long = {
    ...term("long", "AI技术"),
    matched_patterns: [
      { text: "AI技术", case_sensitive: false, whole_word: true, priority: 10 },
    ],
  };
  assert.equal(
    matchGlossaryText("AI技术", [long, high], 10)[0]?.term.id,
    "high",
  );
});

test("glossary detail content uses the article rich-text renderer", () => {
  const rendered = renderGlossaryContent(
    {
      ...term("rich", "丰富词条"),
      media_urls: {
        "00000000-0000-4000-8000-000000000002": {
          original: "https://media.example.test/diagram.png",
        },
      },
      body: [
        {
          id: "rich-markdown",
          type: "markdown",
          content:
            "## 核心说明\n\n**加粗内容**\n\n- 第一项\n- 第二项\n\n> 引用\n\n`行内代码`\n\n```ts\nconst value = 1;\n```\n\n$$\na^2+b^2=c^2\n$$\n\n![示意图](site://media/00000000-0000-4000-8000-000000000002)",
        },
      ],
    },
    [],
  );
  assert.match(rendered.html, /<h2[^>]*>核心说明<\/h2>/);
  assert.match(rendered.html, /<strong>加粗内容<\/strong>/);
  assert.match(rendered.html, /<ul>/);
  assert.match(rendered.html, /<blockquote>/);
  assert.match(rendered.html, /<code>行内代码<\/code>/);
  assert.match(rendered.html, /language-typescript/);
  assert.match(rendered.html, /diagram\.png/);
  assert.equal(rendered.features.code, true);
  assert.equal(rendered.features.math, true);
});

test("glossary preview renders only the first non-empty content block", () => {
  const rendered = renderGlossaryPreview({
    ...term("preview", "预览词条"),
    body: [
      {
        id: "opening",
        type: "markdown",
        content: "## 首段说明\n\n**只看第一个区块**",
      },
      {
        id: "later",
        type: "markdown",
        content: "第二个区块不应出现在首级提示中。",
      },
    ],
  });
  assert.ok(rendered);
  assert.match(rendered.html, /首段说明/);
  assert.match(rendered.html, /只看第一个区块/);
  assert.doesNotMatch(rendered.html, /第二个区块/);
});

test("global glossary search matches title, summary and aliases with a bounded set", () => {
  const terms = [
    { title: "代码", summary: "程序说明", aliases: ["源代码"] },
    { title: "篝火", summary: "夜的回忆", aliases: ["营火"] },
    { title: "文章", summary: "内容载体", aliases: [] },
  ];
  assert.deepEqual(
    filterGlossaryTerms(terms, "源代").map((term) => term.title),
    ["代码"],
  );
  assert.deepEqual(
    filterGlossaryTerms(terms, "回忆").map((term) => term.title),
    ["篝火"],
  );
  assert.deepEqual(
    filterGlossaryTerms([...terms, ...terms], "文", 3),
    [...terms, ...terms]
      .filter((term) => term.title === "文章" || term.summary.includes("文"))
      .slice(0, 3),
  );
  assert.deepEqual(filterGlossaryTerms(terms, "   "), []);
});

test("glossary rich content falls back to a safe summary when the body is blank", () => {
  const rendered = renderGlossaryContent({
    ...term("fallback", "回退词条"),
    summary: "**简短提示**",
    body: [
      {
        id: "blank",
        type: "html",
        content: "   ",
      },
    ],
  });
  assert.match(rendered.html, /<strong>简短提示<\/strong>/);

  const sanitized = renderGlossaryContent({
    ...term("safe", "安全词条"),
    body: [
      {
        id: "unsafe",
        type: "html",
        content: "<script>alert(1)</script><p>保留安全正文</p>",
      },
    ],
  });
  assert.doesNotMatch(sanitized.html, /<script|alert\(1\)/);
  assert.match(sanitized.html, /保留安全正文/);
});

test("empty article matches are cached alongside the article revision", async () => {
  clearGlossaryCache();
  const contentId = "00000000-0000-4000-8000-000000000001";
  let requests = 0;
  const fetcher = (() => {
    requests += 1;
    return Promise.resolve(
      new Response(
        JSON.stringify({
          success: true,
          code: 200,
          msg: "OK",
          data: {
            content_id: contentId,
            revision: "revision-1",
            terms: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  }) as typeof fetch;

  const first = await loadGlossaryMatches(
    "https://api.example.test",
    contentId,
    "revision-1",
    { fetcher },
  );
  const second = await loadGlossaryMatches(
    "https://api.example.test",
    contentId,
    "revision-1",
    { fetcher },
  );

  assert.deepEqual(first.terms, []);
  assert.strictEqual(second, first);
  assert.equal(requests, 1);
  clearGlossaryCache();
});

test("protected glossary reads carry a scoped receipt and bypass public caches", async () => {
  const contentId = "00000000-0000-4000-8000-000000000001";
  const receipts: string[] = [];
  const fetcher: typeof fetch = async (url, options) => {
    const target = new URL(String(url));
    assert.equal(
      target.pathname,
      `/v1/plugins/everunfold.glossary/for-content/${contentId}`,
    );
    assert.equal(target.search, "");
    assert.equal(options?.method, "POST");
    assert.equal(options?.cache, "no-store");
    assert.equal(options?.credentials, "omit");
    assert.equal(options?.body, undefined);
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-Everunfold-Read-Target"), contentId);
    receipts.push(headers.get("X-Everunfold-Read-Receipt") ?? "");
    return Response.json({
      success: true,
      code: 200,
      msg: "OK",
      data: { content_id: contentId, revision: "revision-1", terms: [] },
    });
  };
  for (const receipt of ["reader-one", "reader-two"]) {
    await readProtectedGlossaryMatches(
      "https://api.example.test",
      contentId,
      receipt,
      { fetcher },
    );
  }
  assert.deepEqual(receipts, ["reader-one", "reader-two"]);
});

test("media references normalize to the shared virtual address form", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(mediaReferenceId(`media:${id}`), id);
  assert.equal(mediaReferenceId(`site://media/${id}`), id);
  assert.equal(siteMediaReference(`media:${id}`), `site://media/${id}`);
  assert.equal(siteMediaReference(`site://media/${id}`), `site://media/${id}`);
  assert.equal(siteMediaReference(""), "");
  assert.equal(parseSiteMediaReference(`site://media/${id}`), id);
  assert.equal(
    parseSiteMediaReference(` SITE://media/${id.toUpperCase()} `),
    id,
  );
  assert.equal(parseSiteMediaReference("site://media/not-a-media-id"), null);
  assert.equal(parseSiteMediaReference(`https://example.com/${id}`), null);
});

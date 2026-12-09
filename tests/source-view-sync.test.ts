import assert from "node:assert/strict";
import test from "node:test";
import {
  hasUploadMarkers,
  replaceUploadMarker,
  uploadMarker,
  uploadMarkers,
} from "../src/core/editor/upload-placeholders";
import { EditorState } from "@codemirror/state";
import {
  EditorState as RichEditorState,
  TextSelection,
} from "@tiptap/pm/state";
import { splitBlock } from "@tiptap/pm/commands";
import { splitListItem } from "@tiptap/pm/schema-list";
import { getSchema } from "@tiptap/core";
import { richExtensions } from "../src/core/editor/rich-extensions";
import { sourceDocument, renderRichNode } from "../src/core/editor/rich-text";
import {
  htmlBlockRichSource,
  htmlRichSource,
} from "../src/core/editor/visual-document";
import { materializeHtmlProseBreaks } from "../src/core/editor/html-prose-breaks";
import { patchVisualHtml } from "../src/core/editor/patch-visual-html";
import { richSourceSelection } from "../src/core/editor/source-positions";
import {
  markdownRichSource,
  patchVisualMarkdown,
  richMarkdownSelection,
} from "../src/core/editor/visual-markdown";
import {
  applySourceChanges,
  normalizedSourceOffset,
  rawSourceOffset,
  sourceSplice,
} from "../src/core/editor/source-lines";
import {
  blockSourcePatches,
  bufferBlockSource,
  withBlockSources,
} from "../src/core/content-management/block-sources";
import {
  renderContent,
  renderMarkdownSource,
} from "../src/core/rendering/content";

const schema = getSchema(richExtensions(false));

test("visual HTML materializes unwrapped prose breaks and preserves explicit markup", () => {
  const source =
    '首段 &amp; 英文。\r\n\r\n第二段。\r第三行 <span title="a\nb">行内</span>' +
    "\r\n<p>排版换行\n保留源码</p>\n<pre>代码\r\n下一行</pre>\n";
  const html = source
    .replace("\r\n\r\n", "<br><br>")
    .replace("\r第三", "<br>第三");
  assert.equal(materializeHtmlProseBreaks(source), html);
  assert.equal(materializeHtmlProseBreaks(html), html);
  const visual = renderRichNode(htmlBlockRichSource(source));
  assert.match(visual, /首段 &amp; 英文。<br><br>第二段。<br>第三行/);
  const edited = html.replace("第二段", "修改第二段");
  assert.equal(
    patchVisualHtml(html, visual, visual.replace("第二段", "修改第二段")),
    edited,
  );
});

test("visual HTML leaves indentation, standalone elements, and shortcode bodies intact", () => {
  const source =
    "第一行\r\n  缩进\r\n\t缩进\r\n<p>已分段</p>\r\n" +
    "{{< note >}}第一行\r\n\r\n第二行{{< /note >}}\n" +
    '<script>const content = "a";\r\nconst next = "b";</script>';
  assert.equal(materializeHtmlProseBreaks(source), source);
});

test("Enter can split an implicit HTML paragraph without rewriting its markup", () => {
  const source = "甲。<br><br>乙。<span class=note>保留</span>\r\n<p>尾段</p>";
  const doc = schema.nodeFromJSON(htmlBlockRichSource(source));
  const state = RichEditorState.create({
    doc,
    selection: TextSelection.create(doc, 2),
  });
  let after = "";
  assert.equal(
    splitBlock(state, ({ doc }) => {
      after = renderRichNode(doc.toJSON());
    }),
    true,
  );
  assert.equal(
    patchVisualHtml(source, renderRichNode(doc.toJSON()), after),
    "<p>甲</p>\r\n<p>。<br><br>乙。<span class=note>保留</span></p>\r\n<p>尾段</p>",
  );
});

test("HTML patches preserve raw spelling, mixed quoting, entities, and surrounding whitespace", () => {
  const raw = "<P>开头 &amp; 原样</P>\r\n\r\n<p><b>原样</b>  结束</p>\r\n";
  const base = "<p>开头 &amp; 原样</p><p><strong>原样</strong>  结束</p>";
  assert.equal(patchVisualHtml(raw, base, base), raw);
  assert.equal(
    patchVisualHtml(raw, base, base.replace("结束", "更新")),
    raw.replace("结束", "更新"),
  );
  assert.equal(
    patchVisualHtml(raw, base, base.replace("开头", "<em>开头</em>")),
    raw.replace("开头", "<em>开头</em>"),
  );
  const doc = schema.nodeFromJSON(sourceDocument(raw));
  const second = doc.child(0).nodeSize + 1;
  const mapped = richSourceSelection(doc, raw, {
    start: second,
    end: second + 2,
  })!;
  assert.equal(mapped.start, raw.lastIndexOf("原样"));
  assert.equal(raw.slice(mapped.start, mapped.end), "原样");
  assert.deepEqual(richSourceSelection(doc, raw, mapped, true), {
    start: second,
    end: second + 2,
  });
});

test("Markdown visual typing patches a repeated occurrence and preserves Markdown spelling", () => {
  const raw =
    "## 标题\n\n第一处 __重复__ &amp; 两个空格  \n继续\n\n第二处 重复。\n";
  const md = (source: string) =>
    schema.nodeFromJSON(markdownRichSource(source));
  const before = md(raw);
  const edited = raw.replace("第二处 重复。", "第二处 重复！");
  assert.equal(patchVisualMarkdown(raw, before, md(edited)), edited);
  const styled = raw.replace("第二处 重复。", "第二处 **重复**。");
  assert.equal(patchVisualMarkdown(raw, before, md(styled)), styled);
  const at = raw.lastIndexOf("重复");
  const mapped = richMarkdownSelection(
    before,
    raw,
    { start: at, end: at + 2 },
    true,
  )!;
  assert.deepEqual(richMarkdownSelection(before, raw, mapped), {
    start: at,
    end: at + 2,
  });
});

test("Markdown visual typing after a line break preserves the caret's source line", () => {
  for (const lineBreak of ["\n", "  \n", "\\\n", "\r\n"]) {
    const raw = `开头\n\n第一行${lineBreak}第二行正文\n\n结尾`;
    const before = schema.nodeFromJSON(markdownRichSource(raw));
    const paragraph = before.child(1);
    const hard = lineBreak.startsWith(" ") || lineBreak.startsWith("\\");
    if (hard) assert.equal(paragraph.child(1).type.name, "hardBreak");
    else assert.equal(paragraph.textContent, "第一行 第二行正文");

    const lineStart = before.child(0).nodeSize + 1 + "第一行".length + 1;
    const after = RichEditorState.create({ doc: before }).tr.insertText(
      "修改",
      lineStart + "第二".length,
    ).doc;
    assert.equal(
      patchVisualMarkdown(raw, before, after),
      raw.replace("第二行正文", "第二修改行正文"),
    );
    assert.ok(
      renderMarkdownSource(raw).includes(
        hard ? "第一行<br>\n第二行正文" : "第一行 第二行正文",
      ),
    );
  }
});

test("Markdown paragraph breaks round trip as source blank lines while typing", () => {
  const read = (raw: string) => schema.nodeFromJSON(markdownRichSource(raw));
  for (const [raw, pos, split, typed] of [
    ["正文", 3, "正文\n\n", "正文\n\n续"],
    ["正文", 1, "\n\n正文", "\n\n续正文"],
    ["", 1, "\n\n", "\n\n续"],
    ["前\n文末", 4, "前\n文\n\n末", "前\n文\n\n续末"],
    ["甲\r\n\r\n乙", 2, "甲\r\n\r\n\r\n\r\n乙", "甲\r\n\r\n续\r\n\r\n乙"],
    ["甲\n\n", 4, "甲\n\n\n\n", "甲\n\n\n\n续"],
  ] as const) {
    const before = read(raw);
    const state = RichEditorState.create({
      doc: before,
      selection: TextSelection.create(before, pos),
    });
    assert.ok(
      splitBlock(state, (transaction) => {
        const next = state.apply(transaction);
        assert.equal(patchVisualMarkdown(raw, before, next.doc), split);
        assert.ok(read(split).eq(next.doc));
        assert.equal(
          patchVisualMarkdown(split, next.doc, next.tr.insertText("续").doc),
          typed,
        );
        assert.equal(patchVisualMarkdown(split, next.doc, before), raw);
      }),
    );
  }
  const end = "正文\n\n",
    caret = read(end).content.size - 1;
  assert.deepEqual(
    richMarkdownSelection(read(end), end, { start: caret, end: caret }),
    { start: end.length, end: end.length },
  );
  assert.deepEqual(
    richMarkdownSelection(
      read(end),
      end,
      { start: end.length, end: end.length },
      true,
    ),
    { start: caret, end: caret },
  );
  assert.equal(
    renderMarkdownSource("前\n文\n\n末\n\n"),
    "<p>前 文</p>\n<p>末</p>\n",
  );
  assert.equal(renderMarkdownSource("前\\\n文"), "<p>前<br>\n文</p>\n");
  assert.equal(renderMarkdownSource("前<br>文"), "<p>前<br>文</p>\n");
});

test("Markdown Enter keeps spaces at a split and preserves surrounding separators", () => {
  const raw = "开头 __原样__\r\n\r\n前文 后文\r\n\r\n结尾";
  const doc = schema.nodeFromJSON(markdownRichSource(raw));
  const start = doc.child(0).nodeSize + 1;
  for (const [offset, first, second] of [
    [2, "前文", "&#32;后文"],
    [3, "前文&#32;", "后文"],
  ] as const) {
    const state = RichEditorState.create({
      doc,
      selection: TextSelection.create(doc, start + offset),
    });
    assert.ok(
      splitBlock(state, ({ doc: after }) => {
        assert.equal(
          patchVisualMarkdown(raw, doc, after),
          raw.replace("前文 后文", first + "\r\n\r\n" + second),
        );
      }),
    );
  }
});

test("Markdown Enter distinguishes visible Unicode spaces from source-only reference definitions", () => {
  for (const [raw, expected] of [
    ["\u3000", "\n\n\u3000"],
    ["\u00a0", "\n\n\u00a0"],
    ["[ref]: https://example.com", "[ref]: https://example.com\n\n\n\n"],
  ]) {
    const doc = schema.nodeFromJSON(markdownRichSource(raw));
    const state = RichEditorState.create({
      doc,
      selection: TextSelection.create(doc, 1),
    });
    assert.ok(
      splitBlock(state, ({ doc: after }) => {
        assert.equal(patchVisualMarkdown(raw, doc, after), expected);
      }),
    );
  }
});

test("Markdown Shift+Enter round-trips in empty paragraphs and next to existing line breaks", () => {
  for (const [raw, offset, expected] of [
    ["", 0, "<br>"],
    ["正文", 0, "<br>正文"],
    ["正文", 2, "正文<br>"],
    ["第一行\\\n第二行", 4, "第一行<br><br>第二行"],
    ["## 标题", 1, "## 标<br>题"],
  ] as const) {
    const doc = schema.nodeFromJSON(markdownRichSource(raw));
    const state = RichEditorState.create({
      doc,
      selection: TextSelection.create(doc, 1 + offset),
    });
    const after = state.tr.replaceSelectionWith(
      schema.nodes.hardBreak.create(),
    ).doc;
    assert.equal(patchVisualMarkdown(raw, doc, after), expected);
  }
});

test("Markdown splits inside a nested list without importing its formatting newline", () => {
  const raw = "- 一级\n  - 前文后文\n  - 二级\n\n结尾原样";
  const doc = schema.nodeFromJSON(markdownRichSource(raw));
  assert.equal(doc.child(0).child(0).child(0).textContent, "一级");
  const at = raw.indexOf("后文");
  const range = richMarkdownSelection(doc, raw, { start: at, end: at }, true)!;
  const state = RichEditorState.create({
    doc,
    selection: TextSelection.create(doc, range.start),
  });
  assert.ok(
    splitListItem(schema.nodes.listItem)(state, ({ doc: after }) => {
      const updated = patchVisualMarkdown(raw, doc, after);
      assert.ok(updated);
      assert.ok(updated.endsWith("\n\n结尾原样"));
      assert.ok(schema.nodeFromJSON(markdownRichSource(updated)).eq(after));
    }),
  );
  schema.nodeFromJSON(markdownRichSource("- ## 列表内标题")).check();
});

test("Markdown splits after and inside compact HTML without rewriting neighboring nodes", () => {
  const html = "<P class='note'>前文后文</P>\n<P  class=keep>旁段</P>";
  const raw = html + "\n\n原样文字";
  const doc = schema.nodeFromJSON(markdownRichSource(raw));
  for (const target of ["后文", "文字"]) {
    const at = raw.indexOf(target);
    const selection = richMarkdownSelection(
      doc,
      raw,
      { start: at, end: at },
      true,
    )!;
    const state = RichEditorState.create({
      doc,
      selection: TextSelection.create(doc, selection.start),
    });
    assert.ok(
      splitBlock(state, ({ doc: after }) => {
        const updated = patchVisualMarkdown(raw, doc, after);
        assert.ok(updated);
        if (target === "文字") assert.equal(updated, html + "\n\n原样\n\n文字");
        else assert.ok(updated.endsWith("<P  class=keep>旁段</P>\n\n原样文字"));
        assert.equal(
          renderRichNode(markdownRichSource(updated), true),
          renderRichNode(after.toJSON(), true),
        );
      }),
    );
  }
});

test("code-editor positions and partial changes retain mixed original newline sequences", () => {
  const raw = "甲\r\n乙\n😀丙\r\n丁";
  const state = EditorState.create({ doc: raw });
  const offset = raw.indexOf("😀");
  assert.equal(
    rawSourceOffset(raw, normalizedSourceOffset(raw, offset)),
    offset,
  );
  const first = state.doc.line(2).from,
    last = state.doc.line(4).from;
  const changes = state.changes([
    { from: first, to: first + 1, insert: "变" },
    { from: last, to: last + 1, insert: "末" },
  ]);
  assert.equal(applySourceChanges(raw, changes), "甲\r\n变\n😀丙\r\n末");
  assert.deepEqual(sourceSplice("😀 tail", "😄 tail"), {
    from: 0,
    to: 2,
    insert: "😄",
  });
});

test("buffered patches use the actual initial editor source even after later shared input", async () => {
  const id = crypto.randomUUID();
  const shared = {
    body: [{ id, type: "html" as const, content: "shared latest" }],
  };
  const first = bufferBlockSource({}, shared.body[0], "first", "initial view");
  const second = bufferBlockSource(first, shared.body[0], "second", "first");
  assert.equal(shared.body[0].content, "shared latest");
  assert.equal(withBlockSources(shared, second).body[0].content, "second");
  const patch = (await blockSourcePatches(second))[0];
  assert.equal(patch.base_hash, (await blockSourcePatches(first))[0].base_hash);
  assert.notEqual(
    patch.base_hash,
    (
      await blockSourcePatches(
        bufferBlockSource({}, shared.body[0], "second", "shared latest"),
      )
    )[0].base_hash,
  );
});

test("HTML view changes preserve the exact text caret and selection instead of selecting its wrapper", () => {
  const source =
    "<section class='keep'><p>正文 <b>选中文字</b> 结尾</p></section>";
  const doc = schema.nodeFromJSON(htmlRichSource(source));
  const start = source.indexOf("中文字");
  for (const range of [
    { start, end: start },
    { start, end: start + 2 },
  ]) {
    const mapped = richSourceSelection(doc, source, range, true)!;
    assert.deepEqual(richSourceSelection(doc, source, mapped), range);
  }
});

test("Markdown alignment changes only the selected image and survives a source round trip", () => {
  const imageSchema = getSchema(richExtensions(false, true));
  const read = (source: string) =>
    imageSchema.nodeFromJSON(markdownRichSource(source));
  const originalImage = '![说明](https://example.com/a.png "标题")';
  const original = `## 图片\r\n\r\n前面 __原样__ ${originalImage} 后面 ![另一张](/b.png)。\r\n\r\n下一段。\r\n`;
  let source = original;
  for (const alignment of ["center", "right", "left"]) {
    const before = read(source);
    const value = structuredClone(before.toJSON());
    const images = value.content[1].content.filter(
      (node: { type: string }) => node.type === "image",
    );
    assert.equal(images.length, 2);
    images[0].attrs.alignment = alignment;
    const after = imageSchema.nodeFromJSON(value);
    const result = patchVisualMarkdown(source, before, after);
    const expected = original.replace(
      originalImage,
      `<img src="https://example.com/a.png" alt="说明" title="标题" data-image-align="${alignment}">`,
    );
    assert.equal(result, expected);
    assert.ok(read(expected).eq(after));
    const html = renderContent({
      id: "aligned-image",
      content: [{ id: "body", type: "markdown", content: expected }],
      media_urls: {},
    }).html;
    assert.ok(html.includes(`data-image-align="${alignment}"`));
    assert.ok(!html.includes("text-align"));
    source = expected;
  }
});

test("Markdown can align a legacy image left without changing an authored paragraph alignment", () => {
  const imageSchema = getSchema(richExtensions(false, true));
  const source =
    '\n<p style="text-align:center">原文 <img src="/a.png" alt="旧图" loading="eager"> 原样</p>\n\n下一段。\n';
  const before = imageSchema.nodeFromJSON(markdownRichSource(source));
  const value = structuredClone(before.toJSON());
  value.content[0].content[1].attrs.alignment = "left";
  const result = patchVisualMarkdown(
    source,
    before,
    imageSchema.nodeFromJSON(value),
  );
  const expected = source.replace(
    'loading="eager"',
    'loading="eager" data-image-align="left"',
  );
  assert.equal(result, expected);
  const reopened = imageSchema.nodeFromJSON(markdownRichSource(expected));
  assert.equal(reopened.child(0).child(1).attrs.alignment, "left");
});

test("Markdown visual lists and blockquotes import as schema-valid block content", () => {
  const md = (source: string) =>
    schema.nodeFromJSON(markdownRichSource(source));
  const raw = "前一段原样。\n\n目标段落\n\n后一段原样。\n";
  const before = md(raw);
  for (const inserted of ["- 目标段落", "1. 目标段落", "> 目标段落"]) {
    const expected = raw.replace("目标段落", inserted);
    const after = md(expected);
    after.check();
    assert.equal(patchVisualMarkdown(raw, before, after), expected);
  }
});

test("HTML cells and compact lists import as editable blocks while source patches preserve layout", () => {
  const raw =
    "<p>前文</p>\r\n<table>\n<tbody>\n<tr><th>标题</th><td>单元格 &amp; 文本</td><td></td></tr>\n</tbody>\n</table>\r\n";
  const doc = schema.nodeFromJSON(htmlRichSource(raw));
  doc.check();
  const before = renderRichNode(doc.toJSON());
  assert.equal(patchVisualHtml(raw, before, before), raw);
  assert.equal(
    patchVisualHtml(raw, before, before.replace("单元格", "已修改")),
    raw.replace("单元格", "已修改"),
  );
  for (const source of [
    "<ul>\n<li>第一项</li><li></li>\n</ul>",
    "<blockquote>直接引用文字</blockquote>",
  ])
    schema.nodeFromJSON(htmlRichSource(source)).check();
});

test("table merges and splits preserve the surrounding source with implicit cell paragraphs", () => {
  const prefix = "<P>原文 &amp;  空白</P>\r\n\r\n",
    suffix = "\r\n<p>后文</p>\r\n";
  const raw =
    prefix + "<table><tr><td>甲</td><td>乙</td></tr></table>" + suffix;
  const normalize = (html: string) => renderRichNode(htmlRichSource(html));
  const merged = normalize(raw).replace(
    "<td><p>甲</p></td><td><p>乙</p></td>",
    '<td colspan="2"><p>甲</p><p>乙</p></td>',
  );
  const result = patchVisualHtml(raw, normalize(raw), merged);
  assert.ok(result);
  assert.ok(result.startsWith(prefix));
  assert.ok(result.endsWith(suffix));
  assert.equal(normalize(result), merged);
  const split = merged.replace(
    '<td colspan="2"><p>甲</p><p>乙</p></td>',
    "<td><p>甲</p><p>乙</p></td><td><p></p></td>",
  );
  const restored = patchVisualHtml(result, merged, split);
  assert.ok(restored);
  assert.equal(normalize(restored), split);
  assert.ok(restored.startsWith(prefix));
  assert.ok(restored.endsWith(suffix));
});

test("visual Enter creates independent HTML lines using the surrounding newline and indentation", () => {
  assert.equal(
    patchVisualHtml("<p>甲乙</p>", "<p>甲乙</p>", "<p>甲</p><p>乙</p>"),
    "<p>甲</p>\n<p>乙</p>",
  );
  const raw = "<P>旧 &amp; 原样</P>\r\n  <p>甲</p>";
  assert.equal(
    patchVisualHtml(
      raw,
      "<p>旧 &amp; 原样</p><p>甲</p>",
      "<p>旧 &amp; 原样</p><p>甲</p><p>乙</p>",
    ),
    raw + "\r\n  <p>乙</p>",
  );
});

test("new HTML containers receive lines while inline marks and preformatted text retain whitespace", () => {
  const source = "<p>原文</p>";
  const inserted = "<blockquote><p>引用</p></blockquote>";
  assert.equal(
    patchVisualHtml(source, source, source + inserted),
    "<p>原文</p>\n<blockquote>\n  <p>引用</p>\n</blockquote>",
  );
  assert.equal(
    patchVisualHtml("", "<p></p>", "<p>甲</p><p>乙</p>"),
    "<p>甲</p>\n<p>乙</p>",
  );
  assert.equal(
    patchVisualHtml(source, source, "<p><strong>原文</strong></p>"),
    "<p><strong>原文</strong></p>",
  );
  const code = "<pre><code>  a\n    b</code></pre>";
  assert.equal(
    patchVisualHtml(source, source, source + code),
    source + "\n" + code,
  );
  const list = "<ul><li><p>甲</p></li></ul>";
  assert.equal(
    patchVisualHtml(
      list,
      list,
      "<ul><li><p>甲</p></li><li><p>乙</p></li></ul>",
    ),
    "<ul><li><p>甲</p></li>\n  <li>\n    <p>乙</p>\n  </li>\n</ul>",
  );
});

test("upload placeholders replace independently without replacing user edits", () => {
  const first = crypto.randomUUID(),
    second = crypto.randomUUID();
  const a = uploadMarker(first, 'a "quoted".png');
  const b = uploadMarker(second, "b.png");
  let source = "<p>原文</p>\n" + a + "\n" + b + "\n<p>上传期间继续输入</p>";
  assert.equal(uploadMarkers(source).length, 2);
  source = replaceUploadMarker(
    source,
    second,
    '<img src="site://media/00000000-0000-4000-8000-000000000001">',
  );
  source = replaceUploadMarker(
    source,
    first,
    '<img src="site://media/00000000-0000-4000-8000-000000000002">',
  );
  assert.ok(source.endsWith("<p>上传期间继续输入</p>"));
  assert.equal(uploadMarkers(source).length, 0);
  assert.equal(
    hasUploadMarkers([{ id: crypto.randomUUID(), type: "html", content: a }]),
    true,
  );
  assert.equal(
    uploadMarkers('&lt;img src="everunfold-upload://example"&gt;').length,
    0,
  );
  assert.equal(
    replaceUploadMarker("用户已删除占位", first, "完成"),
    "用户已删除占位",
  );
});

test("Markdown visual uploads preserve surrounding source and placeholder positions", () => {
  const imageSchema = getSchema(richExtensions(false, true));
  const source = "前文 后文\n\n__下一段__。";
  const marker = uploadMarker("first", "a.png");
  const second = uploadMarker("second", "b.png");
  const doc = (value: string) =>
    imageSchema.nodeFromJSON(markdownRichSource(value));
  const before = doc(source);
  const images = doc(marker + "\n" + second).firstChild!.content;
  const after = RichEditorState.create({ doc: before }).tr.insert(
    3,
    images,
  ).doc;
  const patched = patchVisualMarkdown(source, before, after);
  assert.equal(patched, "前文" + marker + second + " 后文\n\n__下一段__。");
  assert.equal(
    replaceUploadMarker(
      replaceUploadMarker(patched!, "first", ""),
      "second",
      "",
    ),
    source,
  );
});

test("HTML visual image insertion keeps the exact caret in paragraphs and compact lists", () => {
  const marker = uploadMarker("first", "a.png");
  for (const source of [
    '<p class="keep">前文 后文</p>\n<p>下一段。</p>',
    '<ul><li>前文 后文</li><li class="keep">下一个</li></ul>',
    "<p><strong>前文 后文</strong></p>",
  ]) {
    const before = schema.nodeFromJSON(htmlRichSource(source));
    let caret: number | undefined;
    before.descendants((node, position) => {
      if (node.isText && node.text === "前文 后文") caret = position + 2;
    });
    assert.notEqual(caret, undefined);
    const after = RichEditorState.create({ doc: before }).tr.insert(
      caret!,
      schema.nodeFromJSON(htmlRichSource(marker)).content,
    ).doc;
    const raw = source.replace("前文 后文", "前文" + marker + " 后文");
    const from = renderRichNode(before.toJSON());
    const to = renderRichNode(after.toJSON());
    const patched = patchVisualHtml(source, from, to, undefined, raw);
    assert.equal(patched, raw);
    assert.ok(schema.nodeFromJSON(htmlRichSource(raw)).eq(after));
    assert.equal(replaceUploadMarker(patched!, "first", ""), source);

    const misplaced = source.replace("前文 后文", "前文 后文" + marker);
    assert.notEqual(
      patchVisualHtml(source, from, to, undefined, misplaced),
      misplaced,
    );
  }
});

test("HTML visual image replacement includes whitespace at the ends of the selection", () => {
  const raw = "<p>前文 后文</p>";
  const marker = uploadMarker("first", "a.png");
  const before = schema.nodeFromJSON(htmlRichSource(raw));
  const from = 2;
  const to = 4;
  const selected = richSourceSelection(
    before,
    raw,
    { start: from, end: to },
    false,
    true,
  )!;
  assert.equal(raw.slice(selected.start, selected.end), "文 ");
  const after = RichEditorState.create({ doc: before }).tr.replaceWith(
    from,
    to,
    schema.nodeFromJSON(htmlRichSource(marker)).content,
  ).doc;
  const preferred =
    raw.slice(0, selected.start) + marker + raw.slice(selected.end);
  assert.equal(
    patchVisualHtml(
      raw,
      renderRichNode(before.toJSON()),
      renderRichNode(after.toJSON()),
      undefined,
      preferred,
    ),
    "<p>前" + marker + "后文</p>",
  );
});

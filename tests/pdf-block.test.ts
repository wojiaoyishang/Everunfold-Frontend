import assert from "node:assert/strict";
import test from "node:test";
import { DomUtils, parseDocument } from "htmlparser2";
import { compilePdfShortcode, parsePdfShortcode } from "@/core/pdf/shortcode";
import { renderContent } from "@/core/rendering/content";

const mediaId = "646efdd6-2b1a-43f3-a32a-29a79ab60506";
const src = `site://media/${mediaId}`;
const title = '资料 <图表> "第二版"';
const call = compilePdfShortcode({ src, title, pages: "2-4" });
const original = "/uploads/original.pdf?version=1&preview=1";

function render(source: string, type: "html" | "markdown", url = original) {
  return renderContent({
    id: "pdf-test",
    content: [{ id: "first", type, content: source }],
    media_urls: { [mediaId]: { original: url, webp: "/uploads/image.webp" } },
  });
}

test("PDF block keeps its media reference and range through Markdown and HTML rendering", () => {
  assert.deepEqual(parsePdfShortcode(call), { src, title, pages: "2-4" });
  for (const type of ["markdown", "html"] as const) {
    const rendered = render(`前文\n\n${call}\n\n后文`, type);
    assert.deepEqual(rendered.diagnostics, []);
    assert.match(
      rendered.html,
      /前文[\s\S]*<figure[\s\S]*<\/figure>[\s\S]*后文/,
    );
    const document = parseDocument(rendered.html);
    const figure = DomUtils.findOne(
      (node) => node.name === "figure",
      document.children,
    );
    assert.equal(figure?.attribs["data-pdf-src"], original);
    assert.equal(figure?.attribs["data-pdf-title"], title);
    assert.equal(figure?.attribs["data-pdf-pages"], "2-4");
    assert.equal(figure?.attribs["data-pdf-margin"], undefined);
    assert.equal(figure?.attribs["data-pdf-background"], undefined);
    const progress = DomUtils.findOne(
      (node) => node.name === "progress",
      figure?.children ?? [],
    );
    assert.equal(progress?.attribs.max, "100");
    assert.equal(progress?.attribs.value, undefined);
    assert.equal(
      DomUtils.findOne((node) => node.name === "a", figure?.children ?? [])
        ?.attribs.href,
      original,
    );
  }
});

test("PDF appearance round trips and remains confined to the trusted figure", () => {
  const styled = compilePdfShortcode({ src, margin: 4, background: "#F6F0E6" });
  const options = parsePdfShortcode(styled);
  assert.equal(options?.margin, 4);
  assert.equal(options?.background, "#F6F0E6");
  const bounds = parsePdfShortcode(
    `{{< pdf src="${src}" margin="15" background="#f6f0e6" >}}`,
  );
  assert.equal(bounds?.margin, 15);
  assert.equal(bounds?.background, "#F6F0E6");
  assert.equal(
    parsePdfShortcode(`{{< pdf src="${src}" margin="0" >}}`)?.margin,
    undefined,
  );
  const rendered = render(styled, "html");
  assert.deepEqual(rendered.diagnostics, []);
  assert.match(rendered.html, /data-pdf-margin="4"/);
  assert.match(rendered.html, /data-pdf-background="#F6F0E6"/);
  assert.match(rendered.html, /class="ef-pdf-source-action"/);
  for (const appearance of [
    'margin="16"',
    'margin="-1"',
    'margin="1.5"',
    'background="url(https://example.com/paper.png)"',
  ]) {
    const invalid = render(`{{< pdf src="${src}" ${appearance} >}}`, "html");
    assert.equal(invalid.diagnostics.length, 1);
    assert.doesNotMatch(invalid.html, /data-inline-pdf/);
  }
});

test("PDF reading layout preserves zero gaps, normalizes defaults, and places the original link", () => {
  const configured = compilePdfShortcode({
    src,
    gap: 0,
    width: 85,
    align: "right",
    link: "top",
  });
  assert.match(configured, /gap="0"/);
  const pdf = parsePdfShortcode(configured);
  assert.equal(pdf?.gap, 0);
  assert.equal(pdf?.width, 85);
  assert.equal(pdf?.align, "right");
  assert.equal(pdf?.link, "top");
  const html = render(configured, "html").html;
  assert.match(html, /data-pdf-align="right"/);
  assert.match(html, /data-pdf-link="top"/);
  assert.match(html, /style="--pdf-page-gap:0px;--pdf-reading-width:85%"/);
  assert.match(html, /<figcaption[\s\S]*<div class="ef-pdf-loading"/);

  const defaults = parsePdfShortcode(
    `{{< pdf src="${src}" gap="" width="100" align="center" link="bottom" >}}`,
  );
  assert.deepEqual(defaults, parsePdfShortcode(compilePdfShortcode({ src })));
  const hidden = render(compilePdfShortcode({ src, link: "hidden" }), "html");
  assert.match(hidden.html, /data-pdf-link="hidden"/);
  assert.match(
    hidden.html,
    /data-pdf-loading[\s\S]*<figcaption[\s\S]*original\.pdf/,
  );
  for (const layout of [
    'gap="49"',
    'gap="-1"',
    'gap="1.1"',
    'width="59"',
    'width="101"',
    'align="stretch"',
    'link="always"',
  ]) {
    const invalid = render(`{{< pdf src="${src}" ${layout} >}}`, "html");
    assert.equal(invalid.diagnostics.length, 1);
    assert.doesNotMatch(invalid.html, /data-inline-pdf/);
  }
});

test("only approved media references can create a PDF viewer mount", () => {
  const authored =
    '<figure data-inline-pdf data-pdf-src="https://example.com/spoof.pdf"></figure>';
  const output = render(authored + call, "html", "javascript:alert(1)").html;
  assert.doesNotMatch(output, /data-inline-pdf|data-pdf-src|spoof\.pdf/);
  assert.match(output, /PDF 附件暂不可用/);
  const remote = render(
    '{{< pdf src="https://example.com/file.pdf" >}}',
    "html",
  );
  assert.equal(remote.diagnostics.length, 1);
  assert.doesNotMatch(remote.html, /data-inline-pdf/);
  assert.equal(parsePdfShortcode(`{{< pdf src="${src}" pages="5-2" >}}`), null);
});

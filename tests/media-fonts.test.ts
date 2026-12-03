import assert from "node:assert/strict";
import test from "node:test";
import { fontMediaPath } from "@/core/fonts/media";
import {
  selectedFontFace,
  selectedMediaFont,
} from "@/core/fonts/media-selection";

const id = "5e4e3539-5110-4864-b9ee-a88061d8400b";
const key = `2026/11/${id}/original.woff2`;
const backend = "https://api.example.test";
const cdn = "https://cdn.example.test/fonts";
const fontOrigin = `${backend}/_cdn/origin/media/${key}`;

function selection(url: string) {
  const result = selectedMediaFont({
    font_media_id: `media:${id}`,
    font_url: url,
    font_info: {
      family: "Fixture",
      style: "normal",
      weight_min: 400,
      weight_max: 700,
      format: "woff2",
    },
  });
  assert.ok(result);
  return result;
}

test("a synchronized upload URL uses the backend original unless it comes from the configured font CDN", () => {
  const css = selectedFontFace(selection(`/uploads/${key}?v=1`), backend);
  assert.ok(css.includes(fontOrigin));
  assert.ok(!css.includes("/uploads/"));

  const cdnUrl = `${cdn}/${key}`;
  const cdnCss = selectedFontFace(selection(cdnUrl), backend, cdn + "/");
  assert.ok(
    cdnCss.includes(`url("${cdnUrl}") format("woff2"),url("${fontOrigin}")`),
  );
  assert.ok(
    !selectedFontFace(selection(cdnUrl), backend, `${cdn}-other`).includes(
      cdnUrl,
    ),
  );
});

test("a source for a different media identity cannot be turned into a backend path", () => {
  assert.equal(fontMediaPath("media:invalid", `/uploads/${key}`), undefined);
  const custom = selection("https://external.example.test/custom.woff2");
  assert.equal(custom.preview_path, undefined);
  assert.ok(selectedFontFace(custom, backend).includes(custom.url));
});

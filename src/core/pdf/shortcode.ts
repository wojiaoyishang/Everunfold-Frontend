import type { PublicShortcode } from "@/core/contracts/settings";
import {
  parseSiteMediaReference,
  siteMediaReference,
} from "@/core/media/references";
import { parseShortcodes } from "@/core/shortcodes/parser";
import { shortcodeCall } from "@/core/shortcodes/source";

export const maxPdfMargin = 15;
export const maxPdfGap = 48;
export const minPdfWidth = 60;
export const pdfAlignments = ["left", "center", "right"] as const;
export const pdfLinkPositions = ["top", "bottom", "hidden"] as const;

export const pdfShortcode: PublicShortcode = {
  id: "a4ef29a3-fadd-48e0-9e7e-3fd6a6800e31",
  name: "pdf",
  title: "PDF 区块",
  description: "将媒体库中的 PDF 嵌入正文。",
  kind: "leaf",
  parameters: [
    { name: "src", label: "PDF 文件", type: "url", required: true },
    { name: "title", label: "标题", type: "text" },
    { name: "pages", label: "页码范围", type: "text" },
    { name: "margin", label: "页边距裁切", type: "number", default: "0" },
    { name: "background", label: "PDF 背景", type: "text" },
    { name: "gap", label: "页间距（px）", type: "text" },
    { name: "width", label: "桌面宽度", type: "number", default: "100" },
    {
      name: "align",
      label: "桌面对齐",
      type: "select",
      default: "center",
      options: [...pdfAlignments],
    },
    {
      name: "link",
      label: "原件链接位置",
      type: "select",
      default: "bottom",
      options: [...pdfLinkPositions],
    },
  ],
  html: "",
  css: "",
  scope: "ef-sc-a4ef29a3fadd48e09e7e3fd6a6800e31",
  revision: 3,
};

export type PdfEmbed = {
  src: string;
  title?: string;
  pages?: string;
  margin?: number;
  background?: string;
  gap?: number;
  width?: number;
  align?: (typeof pdfAlignments)[number];
  link?: (typeof pdfLinkPositions)[number];
};

function integerInRange(value: string, min: number, max: number) {
  const number = Number(value);
  return /^\d+$/.test(value) && number >= min && number <= max ? number : null;
}

export function parsePdfGap(value: string) {
  return integerInRange(value.trim(), 0, maxPdfGap);
}

export function parsePdfPageRange(value: string) {
  const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2] ?? match[1]);
  return Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start > 0 &&
    start <= end
    ? { start, end }
    : null;
}

export function normalizePdfEmbed(
  attributes: Readonly<Record<string, string | undefined>>,
): PdfEmbed | null {
  if (
    Object.keys(attributes).some(
      (key) => !pdfShortcode.parameters.some(({ name }) => name === key),
    )
  )
    return null;
  const src = parseSiteMediaReference(attributes.src ?? "");
  if (!src) return null;
  const title = attributes.title?.trim() || undefined;
  if (title && title.length > 200) return null;
  let pages: string | undefined;
  if (attributes.pages?.trim()) {
    const range = parsePdfPageRange(attributes.pages);
    if (!range) return null;
    pages =
      range.start === range.end
        ? String(range.start)
        : `${range.start}-${range.end}`;
  }
  const margin = integerInRange(
    attributes.margin?.trim() || "0",
    0,
    maxPdfMargin,
  );
  if (margin === null) return null;
  const background = attributes.background?.trim();
  if (background && !/^#[\da-f]{6}$/i.test(background)) return null;
  const gapSource = attributes.gap?.trim();
  const gap = gapSource ? parsePdfGap(gapSource) : null;
  if (gapSource && gap === null) return null;
  const width = integerInRange(
    attributes.width?.trim() ?? "100",
    minPdfWidth,
    100,
  );
  if (width === null) return null;
  const alignment = attributes.align ?? "center";
  const align = pdfAlignments.find((value) => value === alignment);
  const position = attributes.link ?? "bottom";
  const link = pdfLinkPositions.find((value) => value === position);
  if (!align || !link) return null;
  return {
    src: siteMediaReference(src),
    title,
    pages,
    ...(margin ? { margin } : {}),
    ...(background ? { background: background.toUpperCase() } : {}),
    ...(gap !== null ? { gap } : {}),
    ...(width < 100 ? { width } : {}),
    ...(align !== "center" ? { align } : {}),
    ...(link !== "bottom" ? { link } : {}),
  };
}

export function parsePdfShortcode(source: string): PdfEmbed | null {
  const value = source.trim();
  if (!/^\{\{<\s*pdf\s/.test(value)) return null;
  const { nodes, diagnostics } = parseShortcodes(value, [pdfShortcode]);
  const [node] = nodes;
  if (
    nodes.length !== 1 ||
    diagnostics.length ||
    node.from !== 0 ||
    node.to !== value.length
  )
    return null;
  return normalizePdfEmbed(node.attributes);
}

export function compilePdfShortcode({
  src,
  title,
  pages,
  margin,
  background,
  gap,
  width,
  align,
  link,
}: PdfEmbed) {
  const values: Record<string, string> = {
    src,
    ...(title ? { title } : {}),
    ...(pages ? { pages } : {}),
    ...(margin ? { margin: String(margin) } : {}),
    ...(background ? { background } : {}),
    ...(gap !== undefined ? { gap: String(gap) } : {}),
    ...(width !== undefined && width !== 100 ? { width: String(width) } : {}),
    ...(align && align !== "center" ? { align } : {}),
    ...(link && link !== "bottom" ? { link } : {}),
  };
  const parameters = pdfShortcode.parameters.filter(({ name }) =>
    Object.hasOwn(values, name),
  );
  return shortcodeCall({ ...pdfShortcode, parameters }, values);
}

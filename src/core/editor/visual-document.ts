import type { JSONContent } from "@tiptap/core";
import { isInlineVisualNode } from "./html-tags";
import { preservedHtmlDocument } from "./preserved-html";
import { protectVisualShortcodes } from "./shortcode-source";

// These nodes can contain blocks only. Wrap consecutive inline children in a paragraph.
const blockContainers = new Set([
  "doc",
  "htmlContainer",
  "listItem",
  "tableCell",
  "tableHeader",
  "blockquote",
]);
const structuralContainers = new Set([
  "bulletList",
  "orderedList",
  "table",
  "tableRow",
]);
/** Adapt HTML's inline cell/list content to the visual schema without rewriting its source. */
export function normalizeVisualDocument(
  node: JSONContent,
  inlineImages = false,
): JSONContent {
  let content = node.content?.map((part) =>
    normalizeVisualDocument(part, inlineImages),
  );
  const type = node.type ?? "";
  if (content && (blockContainers.has(type) || structuralContainers.has(type)))
    content = content.filter(
      (part) => part.type !== "text" || part.text?.trim(),
    );
  if (blockContainers.has(type)) {
    const blocks: JSONContent[] = [];
    let inline: JSONContent[] = [];
    const flush = () => {
      if (inline.length) blocks.push({ type: "paragraph", content: inline });
      inline = [];
    };
    for (const child of content ?? []) {
      if (isInlineVisualNode(child.type, inlineImages)) inline.push(child);
      else {
        flush();
        blocks.push(child);
      }
    }
    flush();
    content = blocks.length ? blocks : [{ type: "paragraph" }];
  }
  return content ? { ...node, content } : node;
}

export function htmlRichSource(source: string, inlineImages = false) {
  return normalizeVisualDocument(
    preservedHtmlDocument(protectVisualShortcodes(source), inlineImages),
    inlineImages,
  );
}

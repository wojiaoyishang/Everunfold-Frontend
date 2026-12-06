import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import type { Node } from "@tiptap/pm/model";
import {
  markdownSourceTokens,
  renderMarkdownSource,
} from "@/core/rendering/content";
import { markdownUnits } from "./markdown-selection";
import { patchVisualHtml } from "./patch-visual-html";
import { renderRichNode } from "./rich-text";
import { htmlRichSource } from "./visual-document";
import { protectVisualShortcodes } from "./shortcode-source";
import { codeInfo } from "@/core/rendering/features/code-options";
import {
  richTextUnits,
  transferRange,
  type SourceRange,
} from "./source-positions";

export const markdownSourceLanguage = markdown({ base: markdownLanguage });
const escape = (text: string) => text.replace(/[\\`*_~\[\]<>#!|]/g, "\\$&");
const children = (node: Node) =>
  Array.from({ length: node.childCount }, (_, index) => node.child(index));
const renderMarkdownNode = (node: Node) => renderRichNode(node.toJSON(), true);

export function markdownRichSource(source: string) {
  return htmlRichSource(
    renderMarkdownSource(protectVisualShortcodes(source, true), true),
    true,
  );
}

export function richMarkdownSelection(
  doc: Node,
  source: string,
  range: SourceRange,
  reverse = false,
  includeWhitespace = false,
) {
  if (doc.childCount === 1 && doc.firstChild?.type.name === "rawHtml")
    return reverse ? { start: 0, end: 1 } : { start: 0, end: source.length };
  const raw = markdownUnits(markdownSourceLanguage.language.parser, source);
  const rich = richTextUnits(doc);
  return reverse
    ? transferRange(raw, rich, range, includeWhitespace)
    : transferRange(rich, raw, range, includeWhitespace);
}

const spaceEntities = (spaces: string) =>
  spaces.replace(/[ \t]/g, (space) => (space === " " ? "&#32;" : "&#9;"));

function serialize(node: Node, lineStart = false, lineEnd = false): string {
  if (node.isText) {
    let text = escape(node.text ?? "");
    if (lineStart) text = text.replace(/^[ \t]+/, spaceEntities);
    if (lineEnd) text = text.replace(/[ \t]+$/, spaceEntities);
    for (const mark of node.marks) {
      const kind = mark.type.name;
      const marker = { bold: "**", italic: "*", strike: "~~" }[kind];
      if (marker)
        text = text.replace(
          /^(\s*)([\s\S]*?)(\s*)$/,
          `$1${marker}$2${marker}$3`,
        );
      else if (kind === "code") {
        const raw = node.text ?? "";
        const fence = "`".repeat(
          1 + Math.max(0, ...(raw.match(/`+/g) ?? []).map((run) => run.length)),
        );
        const padded = /^[` ]|[` ]$/.test(raw) ? " " + raw + " " : raw;
        text = fence + padded + fence;
      } else if (kind === "link" && typeof mark.attrs.href === "string") {
        const target = mark.attrs.href.replaceAll(">", "%3E");
        const title = mark.attrs.title
          ? " " + JSON.stringify(mark.attrs.title)
          : "";
        text = `[${text}](<${target}>${title})`;
      } else return renderMarkdownNode(node);
    }
    return text;
  }
  const nodes = children(node);
  const parts = nodes.map((child, index) => {
    if (!node.isTextblock || node.type.name === "codeBlock")
      return serialize(child);
    const before = nodes[index - 1],
      after = nodes[index + 1];
    const start = !before || before.type.name === "hardBreak";
    const end = !after || after.type.name === "hardBreak";
    // Markdown cannot express an edge break or a run of breaks with line endings.
    if (
      child.type.name === "hardBreak" &&
      (start || end || node.type.name === "heading" || child.attrs.sourceAttrs)
    )
      return renderMarkdownNode(child);
    return serialize(child, start, end);
  });
  const content = parts.join("");
  switch (node.type.name) {
    case "nativeShortcode":
      return String(node.attrs.source);
    case "localVideo": {
      const label = String(node.attrs.title ?? "").replace(/[\\\[\]]/g, "\\$&");
      return (
        `![${label}](<${String(node.attrs.src).replaceAll(">", "%3E")}>)` +
        "{type=video}"
      );
    }
    case "paragraph":
      if (node.attrs.textAlign || node.attrs.sourceAttrs)
        return renderMarkdownNode(node);
      return content || "<p></p>";
    case "heading":
      if (node.attrs.textAlign || node.attrs.sourceAttrs)
        return renderMarkdownNode(node);
      return "#".repeat(Number(node.attrs.level)) + " " + content;
    case "blockquote":
      return parts
        .join("\n\n")
        .split("\n")
        .map((line) => "> " + line)
        .join("\n");
    case "listItem":
      return parts.join("\n\n");
    case "bulletList":
    case "orderedList":
      return parts
        .map((item, index) => {
          const prefix =
            node.type.name === "bulletList"
              ? "- "
              : `${Number(node.attrs.start) + index}. `;
          return (
            prefix + item.replaceAll("\n", "\n" + " ".repeat(prefix.length))
          );
        })
        .join("\n");
    case "horizontalRule":
      return "---";
    case "codeBlock": {
      const code = node.textContent;
      const fence = "`".repeat(
        Math.max(
          3,
          ...Array.from(code.matchAll(/`+/g), (match) => match[0].length + 1),
        ),
      );
      return (
        fence +
        codeInfo(String(node.attrs.language ?? ""), node.attrs.codeOptions) +
        "\n" +
        code +
        "\n" +
        fence
      );
    }
    case "inlineMath":
      return "$" + String(node.attrs.latex).replace(/\r?\n/g, " ") + "$";
    case "blockMath":
      return "$$\n" + String(node.attrs.latex) + "\n$$";
    case "hardBreak":
      return "  \n";
    default:
      return renderMarkdownNode(node);
  }
}

function lineGap(left: string, right: string, newline: string) {
  if (!left || !right) return "";
  const trailing = left.match(/[\r\n]+$/)?.[0] ?? "";
  const leading = right.match(/^[\r\n]+/)?.[0] ?? "";
  const count = (trailing + leading).match(/\r\n|[\r\n]/g)?.length ?? 0;
  return newline.repeat(Math.max(0, 2 - count));
}

/** First try a text splice, then regenerate only the affected Markdown blocks. */
export function patchVisualMarkdown(
  source: string,
  before: Node,
  after: Node,
): string | undefined {
  if (before.eq(after)) return source;
  const expected = renderMarkdownNode(after);
  const matches = (value: string) =>
    renderRichNode(markdownRichSource(value), true) === expected;
  const start = before.content.findDiffStart(after.content);
  const end = before.content.findDiffEnd(after.content);
  if (start !== null && end && end.a >= start && end.b >= start) {
    const inserted = after.slice(start, end.b);
    const nodes = inserted.content.content;
    const inlineEmbeds =
      nodes.length > 0 &&
      !inserted.openStart &&
      !inserted.openEnd &&
      nodes.every((node) =>
        ["image", "nativeShortcode", "localVideo"].includes(node.type.name),
      );
    const mapped = richMarkdownSelection(
      before,
      source,
      { start, end: end.a },
      false,
      inlineEmbeds,
    );
    if (mapped) {
      const replacement =
        inlineEmbeds && (start === end.a || mapped.start < mapped.end)
          ? nodes
              .map((node) =>
                node.type.name === "image"
                  ? renderRichNode({ ...node.toJSON(), marks: undefined }, true)
                  : serialize(node),
              )
              .join("")
          : escape(after.textBetween(start, end.b));
      const candidate =
        source.slice(0, mapped.start) + replacement + source.slice(mapped.end);
      if (matches(candidate)) return candidate;
    }
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  if (
    before.childCount === 1 &&
    before.firstChild?.type.name === "paragraph" &&
    !before.firstChild.content.size
  ) {
    const content = children(after)
      .map((node) => serialize(node))
      .join(newline + newline);
    const candidate = source + lineGap(source, content, newline) + content;
    if (matches(candidate)) return candidate;
  }
  const spans = markdownSourceTokens(source).filter(
    (token) => token.level === 0 && token.map,
  );
  const offsets = [
    0,
    ...Array.from(
      source.matchAll(/\r\n|\n|\r/g),
      (match) => match.index + match[0].length,
    ),
  ];
  const lineStart = (index: number) => offsets[index] ?? source.length;
  let projected = 0;
  const blocks = spans.map(({ type, map }) => {
    const low = lineStart(map![0]),
      high = lineStart(map![1]);
    const html = type === "html_block";
    const first = projected;
    // One Markdown HTML token may supply several sibling editor nodes.
    projected += html
      ? (markdownRichSource(source.slice(low, high)).content?.length ?? 0)
      : 1;
    return { low, high, first, last: projected, html };
  });
  if (projected !== before.childCount) return;
  let first = 0,
    suffix = 0;
  while (
    first < Math.min(before.childCount, after.childCount) &&
    before.child(first).eq(after.child(first))
  )
    first++;
  while (
    suffix < Math.min(before.childCount, after.childCount) - first &&
    before
      .child(before.childCount - 1 - suffix)
      .eq(after.child(after.childCount - 1 - suffix))
  )
    suffix++;
  const last = before.childCount - suffix;
  const affected = blocks.filter(
    (block) => block.last > first && block.first < last,
  );
  const from = affected[0],
    to = affected.at(-1);
  const low =
    from?.low ??
    blocks.find((block) => block.first === first)?.low ??
    source.length;
  const high = to?.high ?? low;
  const prefix = source.slice(0, low);
  const raw = source.slice(low, high);
  const rest = source.slice(high);
  const updated = children(after).slice(
    from?.first ?? first,
    after.childCount - (before.childCount - (to?.last ?? last)),
  );
  if (from?.html && from === to) {
    const original = children(before).slice(from.first, from.last);
    const patched = patchVisualHtml(
      raw,
      original.map(renderMarkdownNode).join(""),
      updated.map(renderMarkdownNode).join(""),
      (html) => renderRichNode(htmlRichSource(html, true), true),
    );
    if (patched !== undefined) {
      const candidate = prefix + patched + rest;
      if (matches(candidate)) return candidate;
    }
  }
  const trailing = /[\r\n]+$/.exec(raw)?.[0] ?? "";
  const splice = (parts: string[]) => {
    const body = parts.join("\n\n").replaceAll("\n", newline);
    if (!body) return prefix + rest;
    const content = body + trailing;
    return (
      prefix +
      lineGap(prefix, content, newline) +
      content +
      lineGap(content, rest, newline) +
      rest
    );
  };
  if (!from?.html || from !== to) {
    const candidate = splice(updated.map((node) => serialize(node)));
    if (matches(candidate)) return candidate;
  }
  // Keep unusual valid editor structure local when Markdown has no equivalent.
  const html = splice(updated.map(renderMarkdownNode));
  return matches(html) ? html : undefined;
}

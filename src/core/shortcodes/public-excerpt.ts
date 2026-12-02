import { DomUtils, parseDocument } from "htmlparser2";
import { builderEntries } from "@/core/builder/document";
import type { Content } from "@/core/content/types";
import type { PublicSettings } from "@/core/contracts/settings";
import { siteShortcodes } from "./configuration";
import { parseShortcodes, replaceShortcodeRanges } from "./parser";
import { shortcodeDefinitions, shortcodeSyntax } from "./registry";

type Block = { type: string; content: string };

function excerptBlocks(item: Content): Block[] {
  if (item.edit_mode !== "components" || !item.component_document)
    return item.content;
  return builderEntries(item.component_document.nodes)
    .filter((node) => node.type !== "core.comment")
    .flatMap((node) =>
      ["source", "text", "title", "subtitle", "label"].flatMap((key) => {
        const content = node.props[key];
        return typeof content === "string"
          ? [{ content, type: node.type === "core.html" ? "html" : "markdown" }]
          : [];
      }),
    );
}

/** Match the publisher's existing plain-text excerpt before projecting any historical text. */
function publishedPreview(blocks: string[], limit: number) {
  let text = blocks
    .join("\n\n")
    .replace(
      /{{< (reply-only|password-area) region="[a-f0-9-]{36}" >}}{{< \/\1 >}}/g,
      "",
    );
  let hidden = 0;
  let cursor = 0;
  let visible = "";
  for (const match of text.matchAll(
    /(?<!\\){{<\s*(\/?)\s*(glossary(?:-popup)?)(?=\s|>)(?:[^">]|"(?:[^"\\]|\\.)*")*>}}/g,
  )) {
    if (!hidden) visible += text.slice(cursor, match.index);
    if (match[2] === "glossary-popup")
      hidden = Math.max(0, hidden + (match[1] ? -1 : 1));
    cursor = match.index + match[0].length;
  }
  text = (visible + (hidden ? "" : text.slice(cursor)))
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>]/g, "");
  const decoded = DomUtils.textContent(
    parseDocument(text.replaceAll("<", "&lt;")),
  );
  return Array.from(decoded.trim().replace(/\s+/gu, " "))
    .slice(0, limit)
    .join("");
}

export function publicExcerptText(
  source: string,
  settings?: PublicSettings | null,
  locale?: string,
  markdown = true,
) {
  if (!source.includes("{{<")) return source;
  const config = siteShortcodes(settings, locale);
  const definitions = shortcodeSyntax(shortcodeDefinitions(config.definitions));
  const { missingTemplates } = parseShortcodes(
    source,
    definitions,
    markdown,
    config.maxDepth,
    true,
  );
  return replaceShortcodeRanges(
    source,
    missingTemplates,
    config.missingTemplateLabel,
  );
}

export function publicShortcodeExcerpt(
  item: Content,
  settings?: PublicSettings | null,
) {
  const excerpt = item.excerpt;
  if (!excerpt.includes("{{")) return excerpt;
  if (excerpt.includes("{{<"))
    return publicExcerptText(excerpt, settings, item.language);
  if (
    !excerpt.includes("{{ }}") ||
    excerpt === settings?.site.writing?.default_excerpt
  )
    return excerpt;
  // Older auto-excerpts turn native markers into "{{ }}". Only replace an
  // exact recreation of the published excerpt; manual summaries remain intact.
  const blocks = excerptBlocks(item);
  if (!blocks.some((block) => block.content.includes("{{<"))) return excerpt;
  const limit =
    item.kind === "article"
      ? (settings?.site.writing?.excerpt_length ?? 180)
      : 180;
  const sources = blocks.map((block) => block.content);
  if (publishedPreview(sources, limit) !== excerpt) return excerpt;
  const projected = blocks.map((block) =>
    publicExcerptText(
      block.content,
      settings,
      item.language,
      block.type === "markdown",
    ),
  );
  return projected.some((value, index) => value !== sources[index])
    ? publishedPreview(projected, limit)
    : excerpt;
}

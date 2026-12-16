import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { DomUtils, parseDocument } from "htmlparser2";

import type { Content } from "@/core/content/types";
import { publicHref, resourceUrl } from "@/core/content/urls";
import { renderNativeShortcodes } from "./native-shortcodes";
import {
  shortcodeConfiguration,
  type RenderShortcodes,
} from "@/core/shortcodes/configuration";
import {
  glossaryPopupAttribute,
  glossaryPopupData,
  type GlossaryPopup,
} from "@/core/shortcodes/glossary";
import type { ShortcodeDiagnostic } from "@/core/shortcodes/parser";
import { fontFamily, referencedFontFaces } from "@/core/fonts/media";
import { markdownMath } from "./features/markdown-math";
import { markdownVideo } from "./features/markdown-video";
import { inspectContentFeatures } from "./features/content-features";
import type { ContentFeatures } from "./features/model";
import { codeHtml, parseCodeInfo } from "./features/code-options";
import { frameCodeHtml } from "./features/code-frame";
import { pluginRegistry } from "@/core/plugins/registry";
import { literalUnicodeEntities } from "./literal-unicode";
import { scaleFontSize } from "@/core/themes/font-sizing";

export interface TableOfContentsItem {
  id: string;
  text: string;
  level: number;
}
type ContentShortcodeDiagnostic = ShortcodeDiagnostic & { block: number };

const markdown = new MarkdownIt({ html: true, linkify: true });
markdown.use(markdownMath);
markdown.use(markdownVideo);
markdown.renderer.rules.softbreak = () => " ";
markdown.renderer.rules.hardbreak = (_tokens, _index, _options, env) =>
  env?.visualEditor ? "<br>" : "<br>\n";

// Ordinary Markdown omits empty paragraphs. In the editor a pair of newlines
// also has to hold a caret until the author types the next paragraph.
markdown.core.ruler.push("editor_blank_paragraphs", (state) => {
  if (!state.env?.visualEditor) return;
  const lines = state.src.split("\n");
  const tokens: typeof state.tokens = [];
  let previousEnd = 0;
  const gap = (end: number, final: boolean) => {
    let first = end;
    while (first > previousEnd && /^[ \t]*$/.test(lines[first - 1])) first--;
    const start = first > 0 ? first + 1 : 0;
    const last = final ? end - 1 : end - 2;
    for (let line = start; line <= last; line += 2) {
      const open = new state.Token("paragraph_open", "p", 1);
      open.map = [line, line];
      tokens.push(open, new state.Token("paragraph_close", "p", -1));
    }
  };
  for (const token of state.tokens) {
    if (token.level === 0 && token.map) {
      gap(token.map[0], false);
      previousEnd = token.map[1];
    }
    tokens.push(token);
  }
  gap(lines.length, true);
  state.tokens = tokens;
});
for (const name of ["paragraph_open", "paragraph_close"]) {
  markdown.renderer.rules[name] = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    // Tight list paragraphs still need explicit editor boundaries. Otherwise
    // the formatting newline before a nested block becomes part of the text.
    if (env?.visualEditor && token.hidden)
      return token.nesting === 1 ? "<p>" : "</p>";
    return renderer.renderToken(tokens, index, options);
  };
}
markdown.renderer.rules.fence = (tokens, index, _options, env) => {
  const token = tokens[index],
    info = parseCodeInfo(token.info);
  return (
    codeHtml(
      env?.visualEditor ? token.content.replace(/\n$/, "") : token.content,
      info.language,
      info.options,
    ) + "\n"
  );
};
const defaultValidateLink = markdown.validateLink;
markdown.validateLink = (url: string) =>
  /^site:\/\/media\/[^\s]+$/.test(url) || defaultValidateLink(url);

export const renderMarkdownSource = (source: string, visualEditor = false) =>
  markdown.render(source, { visualEditor });
export const markdownSourceTokens = (source: string, visualEditor = false) =>
  markdown.parse(source, { visualEditor });

const options: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "hr",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "blockquote",
    "pre",
    "code",
    "a",
    "img",
    "figure",
    "figcaption",
    "strong",
    "b",
    "em",
    "i",
    "s",
    "del",
    "u",
    "mark",
    "sup",
    "sub",
    "kbd",
    "abbr",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "div",
    "span",
    "details",
    "summary",
    "audio",
    "video",
    "source",
    "section",
    "article",
    "aside",
    "header",
    "footer",
    "small",
    "time",
  ],
  allowedAttributes: {
    "*": [
      "class",
      "data-variant",
      "title",
      "aria-label",
      "role",
      "lang",
      "dir",
    ],
    time: ["datetime"],
    p: ["style"],
    figure: ["style"],
    a: ["href", "title", "target", "rel", "id", "class", "aria-label"],
    img: [
      "src",
      "alt",
      "title",
      "width",
      "height",
      "loading",
      "decoding",
      { name: "data-image-align", values: ["left", "center", "right"] },
    ],
    code: ["class"],
    pre: ["class", "data-code"],
    ol: ["start"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    h1: ["id", "style"],
    h2: ["id", "style"],
    h3: ["id", "style"],
    h4: ["id", "style"],
    h5: ["id", "style"],
    h6: ["id", "style"],
    details: ["open", "class"],
    div: [
      "class",
      glossaryPopupAttribute,
      "data-math",
      "data-latex",
      "data-shortcode-instance",
      "data-shortcode-region",
      "data-shortcode-region-kind",
      "data-ef-embed",
    ],
    strong: ["class"],
    span: [
      "class",
      glossaryPopupAttribute,
      "title",
      "tabindex",
      "data-font",
      "style",
      "data-math",
      "data-latex",
    ],
    abbr: ["title"],
    audio: ["src", "controls", "preload"],
    video: ["src", "poster", "controls", "preload", "title"],
    source: ["src", "type"],
  },
  allowedClasses: {
    "*": [
      "ef-shortcode",
      "ef-shortcode-region",
      "ef-shortcode-offline",
      /^ef-sc-[a-f0-9]{32}(?:-[a-zA-Z_][a-zA-Z0-9_-]{0,63})?$/,
    ],
    code: [/^language-[a-zA-Z0-9_-]+$/, "hljs"],
    pre: [/^language-[a-zA-Z0-9_-]+$/],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedStyles: {
    "*": { "text-align": [/^(left|center|right|justify)$/] },
    span: {
      "font-family": [/^ef-font-[0-9a-f-]{36}$/],
      "font-size": [
        /^(?:[8-9]|[1-6][0-9]|7[0-2])px$/,
        /^calc\((?:[8-9]|[1-6][0-9]|7[0-2])px \* var\(--public-font-scale, 1\)\)$/,
      ],
      color: [/^(?:#[a-fA-F0-9]{6}|transparent)$/i],
    },
  },
  allowProtocolRelative: false,
  nestingLimit: 100,
  disallowedTagsMode: "discard",
};

type ParsedNode = ReturnType<typeof parseDocument>["children"][number];

function mappedUrl(value: string, media: Content["media_urls"]): string | null {
  if (value.startsWith("site://media/")) {
    const entry = media[value.slice("site://media/".length)];
    return resourceUrl(entry?.webp) ?? resourceUrl(entry?.original);
  }
  return resourceUrl(value);
}

export function renderContent(
  content: Pick<Content, "id" | "content" | "media_urls">,
  shortcodes: RenderShortcodes = [],
  rendering: {
    shortcodePreview?: boolean;
    disableShortcodeScripts?: boolean;
    omitGlossaryPopups?: boolean;
    videoPreview?: boolean;
  } = {},
): {
  html: string;
  toc: TableOfContentsItem[];
  features: ContentFeatures;
  diagnostics: ContentShortcodeDiagnostic[];
} {
  // Packages can arrive after this module was imported, or be replaced/disabled.
  // Derive the allowlist from the same active registry as this render.
  const baseClasses = options.allowedClasses?.["*"];
  const sanitizeOptions: sanitizeHtml.IOptions = {
    ...options,
    allowedClasses: {
      ...options.allowedClasses,
      "*": [
        ...(Array.isArray(baseClasses) ? baseClasses : []),
        ...pluginRegistry.classNames,
      ],
    },
  };
  const toc: TableOfContentsItem[] = [];
  const seenHeadings = new Map<string, number>();
  const shortcodeStyles = new Set<string>();
  const scripts: Record<
    string,
    { javascript: string; title: string; css: string }
  > = {};
  const popups = new Map<string, GlossaryPopup>();
  let instancePrefix = "ef-shortcode-hole";
  while (
    content.content.some((block) => block.content.includes(instancePrefix))
  )
    instancePrefix += "x";
  const diagnostics: ContentShortcodeDiagnostic[] = [];
  const configuration = shortcodeConfiguration(shortcodes);
  const html = content.content
    .map((block, index) => {
      const expanded = renderNativeShortcodes(
        block.content,
        block.type === "markdown",
        configuration.definitions,
        block.type === "markdown" ? renderMarkdownSource : (source) => source,
        content.media_urls,
        rendering.shortcodePreview,
        `${instancePrefix}-${index}`,
        {
          maxDepth: configuration.maxDepth,
          missingTemplateLabel: configuration.missingTemplateLabel,
          pdfLabels: configuration.pdfLabels,
          formatMarkdown: renderMarkdownSource,
          videoPreview: rendering.videoPreview,
        },
      );
      const raw = expanded.html;
      if (!rendering.disableShortcodeScripts)
        Object.assign(scripts, Object.fromEntries(expanded.scripts));
      if (expanded.css) shortcodeStyles.add(expanded.css);
      for (const issue of expanded.diagnostics)
        diagnostics.push({ ...issue, block: index });
      const media = {
        ...Object.fromEntries(
          Object.entries(expanded.mediaURLs).map(([id, original]) => [
            id,
            { original },
          ]),
        ),
        ...content.media_urls,
      };
      const blockOptions = expanded.hasShortcodes
        ? { ...sanitizeOptions, nestingLimit: 384 }
        : sanitizeOptions;
      function cleanMarkup(raw: string, main: boolean) {
        // Permit the storage-only scheme in this intermediate tree, then resolve actual nodes.
        // Code text never participates in URL replacement.
        const clean = sanitizeHtml(raw, {
          ...blockOptions,
          allowedSchemes: ["http", "https", "mailto", "site"],
        });
        const document = parseDocument(clean);
        function visit(nodes: ParsedNode[]): void {
          for (const node of nodes) {
            if ("attribs" in node) {
              if (rendering.omitGlossaryPopups)
                delete node.attribs[glossaryPopupAttribute];
              if (node.name === "span" && node.attribs["data-font"]) {
                const reference = node.attribs["data-font"];
                const id = reference.startsWith("site://media/")
                  ? reference.slice(13)
                  : "";
                const family = fontFamily(id);
                const style = (node.attribs.style ?? "")
                  .replace(/(?:^|;)\s*font-family\s*:[^;]*/gi, "")
                  .replace(/^;|;$/g, "");
                if (family && content.media_urls?.[id]?.font)
                  node.attribs.style = [style, `font-family:${family}`]
                    .filter(Boolean)
                    .join(";");
                else {
                  delete node.attribs["data-font"];
                  if (style) node.attribs.style = style;
                  else delete node.attribs.style;
                }
              }
              if (node.name === "span" && node.attribs.style) {
                node.attribs.style = node.attribs.style.replace(
                  /(^|;)font-size:(\d+px)(?=;|$)/gi,
                  (_, start: string, size: string) =>
                    `${start}font-size:${scaleFontSize(size)}`,
                );
              }
              // Authored links must not impersonate heading or page-control IDs.
              if (node.name === "a") delete node.attribs.id;
              if (["img", "audio", "video", "source"].includes(node.name)) {
                const source = mappedUrl(node.attribs.src ?? "", media);
                if (source) node.attribs.src = source;
                else delete node.attribs.src;
                if (node.name === "img") {
                  node.attribs.loading = "lazy";
                  node.attribs.decoding = "async";
                } else if (["audio", "video"].includes(node.name)) {
                  node.attribs.controls = "";
                  node.attribs.preload = "none";
                  if (node.attribs.poster) {
                    const poster = mappedUrl(node.attribs.poster, media);
                    if (poster) node.attribs.poster = poster;
                    else delete node.attribs.poster;
                  }
                }
              }
              if (node.name === "a") {
                const href = node.attribs.href?.startsWith("site://media/")
                  ? mappedUrl(node.attribs.href, media)
                  : publicHref(node.attribs.href ?? "");
                if (href) node.attribs.href = href;
                else delete node.attribs.href;
                if (href?.startsWith("http")) {
                  node.attribs.target = "_blank";
                  node.attribs.rel = "noopener noreferrer";
                } else {
                  delete node.attribs.target;
                  delete node.attribs.rel;
                }
              }
              if (main && /^h[1-6]$/.test(node.name)) {
                const text = DomUtils.textContent(node).trim();
                const base = `heading-${
                  text
                    .normalize("NFKC")
                    .toLocaleLowerCase()
                    .replace(/[^\p{L}\p{N}]+/gu, "-")
                    .replace(/^-|-$/g, "")
                    .slice(0, 80) || toc.length + 1
                }`;
                const count = (seenHeadings.get(base) ?? 0) + 1;
                seenHeadings.set(base, count);
                const id = count === 1 ? base : `${base}-${count}`;
                node.attribs.id = id;
                if (text) toc.push({ id, text, level: Number(node.name[1]) });
              }
            }
            if ("children" in node) visit(node.children);
          }
        }
        visit(document.children);
        const sanitized = frameCodeHtml(
          sanitizeHtml(
            literalUnicodeEntities(DomUtils.getOuterHTML(document)),
            blockOptions,
          ),
        );
        // Interactive embed markup is generated only by registered native renderers.
        return sanitized.replace(
          /<div data-ef-embed="([\w-]+)"><\/div>/g,
          (_, id: string) => expanded.embeds.get(id) ?? "",
        );
      }
      if (!rendering.omitGlossaryPopups) {
        for (const [id, popup] of expanded.popups) {
          if (popup.kind === "markup") {
            const html = cleanMarkup(popup.html, false);
            const fonts = referencedFontFaces(html, media);
            popups.set(id, {
              ...popup,
              html: fonts
                ? `<style data-content-fonts>${fonts}</style>${html}`
                : html,
            });
          } else popups.set(id, popup);
        }
      }
      return cleanMarkup(raw, true);
    })
    .join("\n");
  const faces = referencedFontFaces(html, content.media_urls);
  return {
    html:
      (faces ? `<style data-content-fonts>${faces}</style>` : "") +
      (shortcodeStyles.size
        ? `<style data-shortcodes>${[...shortcodeStyles].join("\n")}</style>`
        : "") +
      html +
      (Object.keys(scripts).length
        ? `<script type="application/json" data-shortcode-scripts>${JSON.stringify(scripts).replaceAll("<", "\\u003c")}</script>`
        : "") +
      (popups.size
        ? `<script type="application/json" ${glossaryPopupData}>${JSON.stringify(Object.fromEntries(popups)).replaceAll("<", "\\u003c")}</script>`
        : ""),
    toc,
    features: inspectContentFeatures(html),
    diagnostics,
  };
}

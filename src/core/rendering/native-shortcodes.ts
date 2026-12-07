import type { PublicShortcode } from "@/core/contracts/settings";
import { DomUtils, parseDocument } from "htmlparser2";
import { assetUrl } from "@/core/plugins/asset-urls";
import { runtimeStore } from "@/core/plugins/runtime/store";
import type { Content } from "@/core/content/types";
import { resourceUrl } from "@/core/content/urls";
import { defaultPdfLabels } from "@/core/shortcodes/configuration";
import {
  normalizePdfEmbed,
  pdfShortcode,
  type PdfEmbed,
} from "@/core/pdf/shortcode";
import {
  parseShortcodes,
  type ShortcodeNode,
  type ShortcodeDiagnostic,
  replaceShortcodeRanges,
} from "@/core/shortcodes/parser";
import {
  regionKind,
  shortcodeDefinitions,
  shortcodeSyntax,
} from "@/core/shortcodes/registry";
import { pluginRegistry } from "@/core/plugins/registry";
import { videoMarkup, videoOptions, videoSource } from "@/core/video/player";
import { videoShortcode } from "@/core/video/shortcode";
import {
  glossaryPopupAttribute,
  glossaryPopupName,
  glossaryShortcode,
  glossaryTriggerMarkup,
  validGlossarySlug,
  type GlossaryPopup,
} from "@/core/shortcodes/glossary";

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function pdfMarkup(
  pdf: PdfEmbed,
  media: Content["media_urls"],
  labels = defaultPdfLabels,
) {
  const url = resourceUrl(
    media?.[pdf.src.slice("site://media/".length)]?.original,
  );
  const title = escape(pdf.title || "PDF");
  if (!url)
    return `<figure class="ef-inline-pdf"><figcaption>${title} · ${escape(labels.missing)}</figcaption></figure>`;
  const source = escape(url);
  const pages = pdf.pages ? ` data-pdf-pages="${escape(pdf.pages)}"` : "";
  const margin = pdf.margin ? ` data-pdf-margin="${pdf.margin}"` : "";
  const background = pdf.background
    ? ` data-pdf-background="${escape(pdf.background)}"`
    : "";
  const layout = [
    pdf.gap !== undefined && `--pdf-page-gap:${pdf.gap}px`,
    pdf.width && `--pdf-reading-width:${pdf.width}%`,
  ]
    .filter(Boolean)
    .join(";");
  const align = pdf.align ? ` data-pdf-align="${pdf.align}"` : "";
  const link = pdf.link ? ` data-pdf-link="${pdf.link}"` : "";
  const linkTitle = pdf.title
    ? `<span class="ef-pdf-source-title">${title}</span>`
    : "";
  const loading = escape(labels.loading);
  const placeholder = `<div class="ef-pdf-loading" data-pdf-loading><div class="ef-pdf-loading-indicator"><span role="status">${loading}</span><progress aria-label="${loading}" max="100"></progress></div></div>`;
  const caption = `<figcaption class="ef-pdf-source"><a href="${source}" target="_blank" rel="noopener noreferrer">${linkTitle}<span class="ef-pdf-source-action">${escape(labels.open)} <span aria-hidden="true" class="ef-pdf-source-arrow">↗</span></span></a></figcaption>`;
  return (
    `<figure class="ef-inline-pdf" data-inline-pdf data-pdf-src="${source}" data-pdf-title="${title}"${pages}${margin}${background}${align}${link}${layout ? ` style="${layout}"` : ""}>` +
    (pdf.link === "top" ? caption + placeholder : placeholder + caption) +
    "</figure>"
  );
}
function projectPluginMarkup(
  html: string,
  resolve: (reference: string) => string | null,
) {
  if (!html.includes("@assets/") && !html.includes("@plugin-assets/"))
    return html;
  const document = parseDocument(html);
  for (const tag of DomUtils.findAll(() => true, document.children)) {
    for (const name of ["src", "href", "poster"]) {
      const value = tag.attribs[name];
      if (
        value?.startsWith("@assets/") ||
        value?.startsWith("@plugin-assets/")
      ) {
        const url = resolve(value);
        if (url) tag.attribs[name] = url;
        else delete tag.attribs[name];
      }
    }
  }
  return DomUtils.getInnerHTML(document);
}

function safeURL(value: string) {
  if (/[\u0000-\u001f\\]/.test(value) || value.startsWith("//")) return false;
  if (/^site:\/\/media\/[0-9a-f-]{36}$/.test(value)) return true;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return true;
  try {
    const url = new URL(value);
    return (
      ["http:", "https:", "mailto:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function values(
  definition: PublicShortcode,
  attributes: Record<string, string>,
) {
  const names = new Set(
    definition.parameters.map((parameter) => parameter.name),
  );
  if (Object.keys(attributes).some((name) => !names.has(name)))
    throw new Error("存在未定义的参数");
  const result: Record<string, string> = {};
  for (const parameter of definition.parameters) {
    const value = attributes[parameter.name] ?? parameter.default ?? "";
    if (value.length > 1000 || (parameter.required && !value.trim()))
      throw new Error(`请填写${parameter.label}`);
    if (parameter.type === "select" && !parameter.options?.includes(value))
      throw new Error(`${parameter.label}不在可选范围`);
    if (parameter.type === "boolean" && !["true", "false"].includes(value))
      throw new Error(`${parameter.label}需要 true 或 false`);
    if (
      parameter.type === "number" &&
      (!value.trim() || !Number.isFinite(Number(value)))
    )
      throw new Error(`${parameter.label}需要有限数字`);
    if (parameter.type === "url" && value && !safeURL(value))
      throw new Error(`${parameter.label}需要有效的链接`);
    result[parameter.name] = value;
  }
  return result;
}

function visibleShortcodeSource(source: string, root: ShortcodeNode) {
  const pending = [root];
  const omitted: [number, number][] = [];
  while (pending.length) {
    const node = pending.pop()!;
    if (regionKind(node.name) || node.name === glossaryPopupName)
      omitted.push([node.from, node.to]);
    else {
      omitted.push([node.from, node.bodyFrom], [node.bodyTo, node.to]);
      for (const child of node.children) pending.push(child);
    }
  }
  let at = root.from;
  let text = "";
  for (const [from, to] of omitted.sort(([left], [right]) => left - right)) {
    text += source.slice(at, from);
    at = to;
  }
  return text + source.slice(at, root.to);
}

export function renderNativeShortcodes(
  source: string,
  isMarkdown: boolean,
  custom: readonly PublicShortcode[],
  format: (source: string) => string,
  media: Content["media_urls"] = {},
  preview = false,
  instancePrefix = "ef-shortcode-hole",
  options: {
    maxDepth?: number;
    missingTemplateLabel?: string;
    formatMarkdown?: (source: string) => string;
    videoPreview?: boolean;
    pdfLabels?: typeof defaultPdfLabels;
  } = {},
) {
  const definitions = new Map(
    shortcodeDefinitions(custom).map((item) => [item.name, item]),
  );
  // Recognize the saved marker protocol even with an older replicated settings snapshot.
  const syntax = shortcodeSyntax([...definitions.values()]);
  let parsed = parseShortcodes(
    source,
    syntax,
    isMarkdown,
    options.maxDepth,
    Boolean(options.missingTemplateLabel),
  );
  const diagnostics: ShortcodeDiagnostic[] = [...parsed.diagnostics];
  const missingTemplates = parsed.missingTemplates;
  const placeholder = `<span class="ef-shortcode-offline" role="note">${escape(options.missingTemplateLabel ?? "")}</span>`;
  if (missingTemplates.length) {
    // Remove the complete unavailable body before its children, headings,
    // scripts or assets can enter the reading surface, including error paths.
    source = replaceShortcodeRanges(source, missingTemplates, placeholder);
    parsed = parseShortcodes(source, syntax, isMarkdown, options.maxDepth);
  }
  const originalOffset = (position: number) => {
    let offset = position;
    for (const range of missingTemplates) {
      if (offset <= range.from) break;
      offset += range.to - range.from - placeholder.length;
    }
    return offset;
  };
  const css = new Map<string, string>(),
    mediaURLs: Record<string, string> = {};
  const scripts = new Map<
    string,
    { javascript: string; title: string; css: string }
  >();
  const popups = new Map<string, GlossaryPopup>();
  const embeds = new Map<string, string>();
  let prefix = instancePrefix;
  while (source.includes(prefix)) prefix += "x";
  let counter = 0;
  const render = (
    from: number,
    to: number,
    nodes: ShortcodeNode[],
    markdown: boolean,
    omitted?: ShortcodeNode,
  ): string => {
    let cursor = from,
      text = "";
    const holes = new Map<string, { html: string; inline?: boolean }>();
    for (const node of nodes) {
      text += source.slice(cursor, node.from);
      cursor = node.to;
      if (node === omitted) continue;
      try {
        if (node.overLimit) {
          text += visibleShortcodeSource(source, node);
          continue;
        }
        if (regionKind(node.name)) {
          const id = node.attributes.region;
          const label =
            node.name === "reply-only" ? "回复可见区域" : "密码保护区域";
          const key = `<!--${prefix}-${counter++}-->`;
          const region =
            !preview &&
            /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id ?? "")
              ? ` data-shortcode-region="${id}" data-shortcode-region-kind="${node.name}"`
              : "";
          holes.set(key, {
            html: `<div class="ef-shortcode-region"${region}><p>${label}</p></div>`,
          });
          text += key;
          continue;
        }
        if (node.name === glossaryPopupName)
          throw new Error("弹窗内容区须直接放在术语弹窗中");
        const definition = definitions.get(node.name)!;
        if (node.error) throw new Error(node.error);
        if (
          definition.id === videoShortcode.id ||
          definition.id === pdfShortcode.id
        ) {
          const params = values(definition, node.attributes);
          let markup: string;
          if (definition.id === pdfShortcode.id) {
            const pdf = normalizePdfEmbed(params);
            if (!pdf) throw new Error("请检查 PDF 文件、页码或页面样式");
            markup = pdfMarkup(pdf, media, options.pdfLabels);
          } else {
            const settings = videoOptions(params);
            if (!videoSource(settings.source))
              throw new Error("请输入有效的视频地址");
            if (!settings.max_width && Number(params.max_width) !== 0)
              throw new Error("视频最大宽度超出范围");
            markup = videoMarkup(
              settings,
              media,
              preview || options.videoPreview,
            );
          }
          const instance = `${prefix}-${counter++}`;
          const key = `<!--${instance}-->`;
          embeds.set(instance, markup);
          holes.set(key, {
            html: `<div data-ef-embed="${instance}"></div>`,
          });
          text += key;
          continue;
        }
        if (definition.id === glossaryShortcode.id) {
          const params = values(definition, node.attributes);
          const slots = node.children.filter(
            (child) => child.name === glossaryPopupName,
          );
          const slot = slots[0];
          const slug = params.term.trim();
          const title = params.title.trim();
          const explanation = params.text.trim();
          const modeCount =
            Number(Boolean(slug)) + Number(Boolean(explanation)) + slots.length;
          if ((!preview || modeCount) && modeCount !== 1)
            throw new Error("请选择一种弹窗内容：词条、纯文本或弹窗内容区");
          if (slug && !validGlossarySlug(slug))
            throw new Error("词条路径片段无效");
          if (
            slot &&
            (slot.error ||
              Object.keys(slot.attributes).some((name) => name !== "format") ||
              (slot.attributes.format !== undefined &&
                !["html", "markdown"].includes(slot.attributes.format)))
          )
            throw new Error("弹窗内容区只支持 html 或 markdown 格式");
          if (slot && !source.slice(slot.bodyFrom, slot.bodyTo).trim())
            throw new Error("请填写弹窗内容");

          const bodyHtml = render(
            node.bodyFrom,
            node.bodyTo,
            node.children,
            markdown,
            slot,
          );
          const { content, inline } = glossaryTriggerMarkup(bodyHtml, markdown);
          if (!content.trim()) throw new Error("请填写术语触发文字");
          const instance = `${prefix}-${counter++}`;
          const key = inline
            ? `<span data-ef-shortcode-hole="${instance}"></span>`
            : `<!--${instance}-->`;
          const tag = inline ? "span" : "div";
          const enabled = !slot?.overLimit;
          if (enabled) {
            popups.set(
              instance,
              slug
                ? { kind: "term", slug }
                : slot
                  ? {
                      kind: "markup",
                      title,
                      html: render(
                        slot.bodyFrom,
                        slot.bodyTo,
                        slot.children,
                        slot.attributes.format === undefined
                          ? markdown
                          : slot.attributes.format === "markdown",
                      ),
                    }
                  : {
                      kind: "text",
                      title,
                      text: explanation || "按年份查阅已发布的日记。",
                    },
            );
          }
          holes.set(key, {
            html: enabled
              ? `<${tag} ${glossaryPopupAttribute}="${instance}">${content}</${tag}>`
              : content,
            inline,
          });
          text += key;
          continue;
        }
        const body =
          definition.kind === "container"
            ? render(node.bodyFrom, node.bodyTo, node.children, markdown)
            : "";
        const plugin = custom.some((item) => item.id === definition.id)
          ? undefined
          : pluginRegistry.shortcode(definition);
        const resolveAsset = (ref: string) =>
          plugin
            ? assetUrl(
                ref,
                { id: plugin.pluginId, side: "frontend" },
                runtimeStore().assetOrigins,
              )
            : null;
        const sample = preview
          ? plugin?.preview?.({
              parameters: node.attributes,
              body,
              media,
              escape,
              assetUrl: resolveAsset,
            })
          : null;
        const params =
          sample == null
            ? values(definition, node.attributes)
            : node.attributes;
        const html =
          sample ??
          (plugin
            ? plugin.render({
                parameters: params,
                body,
                media,
                escape,
                assetUrl: resolveAsset,
              })
            : definition.html.replace(
                /{{([a-z][a-z0-9_]*)}}/g,
                (_, name: string) =>
                  name === "content" ? body : escape(params[name] ?? ""),
              ));
        if (definition.css) css.set(definition.id, definition.css);
        Object.assign(mediaURLs, definition.media_urls);
        const instance = `${prefix}-${counter++}`;
        const key = `<!--${instance}-->`;
        const javascript = (
          definition as PublicShortcode & { javascript?: string }
        ).javascript;
        if (javascript)
          scripts.set(instance, {
            javascript,
            title: definition.title,
            css: definition.css,
          });
        holes.set(key, {
          html: `<div class="ef-shortcode"${javascript ? ` data-shortcode-instance="${instance}"` : ""}><div class="${definition.scope}">${plugin ? projectPluginMarkup(html, resolveAsset) : html}</div></div>`,
        });
        text += key;
      } catch (error) {
        diagnostics.push({
          from: originalOffset(node.from),
          to: originalOffset(node.to),
          message: error instanceof Error ? error.message : "短代码无法渲染",
        });
        text +=
          node.name === glossaryShortcode.name ||
          node.name === glossaryPopupName
            ? visibleShortcodeSource(source, node)
            : source.slice(node.from, node.to);
      }
    }
    text += source.slice(cursor, to);
    let html = markdown
      ? (options.formatMarkdown ?? format)(text)
      : isMarkdown
        ? text
        : format(text);
    for (const [key, value] of holes) {
      if (!value.inline)
        html = html.replaceAll(`<p>${key}</p>`, () => value.html);
      html = html.replaceAll(key, () => value.html);
    }
    return html;
  };
  const html = render(0, source.length, parsed.nodes, isMarkdown);
  return {
    html,
    css: [...css.values()].join("\n"),
    mediaURLs,
    diagnostics,
    scripts,
    popups,
    embeds,
    hasShortcodes: counter > 0,
  };
}

/** Excerpts recognize only the new delimiter; old bracketed text is ordinary authored text. */
export function shortcodeExcerpt(text: string) {
  return text
    .replace(
      /{{<\s*\/?[a-z][a-z0-9:-]*(?:\s+(?:[^"'>]|"(?:[^"\\]|\\.)*")*)?\s*>}}/g,
      "",
    )
    .trim();
}

import type { JSONContent } from "@tiptap/core";
import { parseDocument, DomUtils } from "htmlparser2";
import { richDocumentFromHtmlNodes } from "./rich-text";
import { blockTypeByTag, markTypeByTag, isInlineVisualNode } from "./html-tags";

type HtmlNode = ReturnType<typeof parseDocument>["children"][number];
const inlineTags = new Set([
  "span",
  "abbr",
  "small",
  "sub",
  "sup",
  "kbd",
  "samp",
  "var",
  "time",
  "mark",
  "q",
  "cite",
  "label",
]);
const containers = new Set([
  "div",
  "section",
  "article",
  "aside",
  "header",
  "footer",
  "main",
  "nav",
  "figure",
  "details",
  "dl",
]);
const opaque = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "template",
]);

/** Local visual projection only. The shared draft continues to store the original source. */
export function preservedHtmlDocument(
  source: string,
  inlineImages = false,
): JSONContent {
  const root = parseDocument(source, {
    withStartIndices: true,
    withEndIndices: true,
  });
  const strictDocument = richDocumentFromHtmlNodes(root.children, true);
  if (strictDocument) return strictDocument;

  const literal = (node: HtmlNode) =>
    source.slice(
      node.startIndex ?? 0,
      (node.endIndex ?? source.length - 1) + 1,
    );
  const convert = (node: HtmlNode, inlineContext: boolean): JSONContent[] => {
    if (node.type === "text")
      return node.data ? [{ type: "text", text: node.data }] : [];
    if (!("name" in node) || !("attribs" in node) || opaque.has(node.name))
      return [{ type: "htmlOpaque", attrs: { html: literal(node) } }];
    if (["thead", "tbody", "tfoot"].includes(node.name))
      return node.children.flatMap((child) => convert(child, false));
    const markType = markTypeByTag.get(node.name);
    const strict = richDocumentFromHtmlNodes([node], true);
    if (strict) {
      if (
        (markType || inlineTags.has(node.name)) &&
        strict.content?.[0]?.type === "paragraph"
      )
        return strict.content[0].content ?? [];
      return strict.content ?? [];
    }
    const tag = node.name,
      props = node.attribs;
    const heading = /^h([1-6])$/.exec(tag);
    const acceptsInline =
      inlineContext ||
      tag === "p" ||
      Boolean(heading) ||
      inlineTags.has(tag) ||
      Boolean(markType);
    const content = node.children.flatMap((child) =>
      convert(child, acceptsInline),
    );
    const attrs: Record<string, unknown> = { sourceAttrs: props };
    if (inlineTags.has(tag)) {
      return content.map((child) => {
        const existing = child.marks?.find(
          (mark) => mark.type === "preservedInline",
        );
        return {
          ...child,
          marks: [
            ...(child.marks ?? []).filter(
              (mark) => mark.type !== "preservedInline",
            ),
            {
              type: "preservedInline",
              attrs: {
                shells: [
                  { tag, sourceAttrs: props },
                  ...(existing?.attrs?.shells ?? []),
                ],
              },
            },
          ],
        };
      });
    }
    if (markType) {
      if (tag === "a") Object.assign(attrs, props);
      return content.map((child) => ({
        ...child,
        marks: [...(child.marks ?? []), { type: markType, attrs }],
      }));
    }
    if (tag === "pre") {
      const text = DomUtils.textContent(node);
      return [
        {
          type: "codeBlock",
          attrs,
          ...(text ? { content: [{ type: "text", text }] } : {}),
        },
      ];
    }
    const type = heading ? "heading" : blockTypeByTag.get(tag);
    if (type) {
      if (heading) attrs.level = Number(heading[1]);
      const align =
        /(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i.exec(
          props.style ?? "",
        )?.[1];
      if (align) attrs.textAlign = align.toLowerCase();
      const imageAlignment = props["data-image-align"];
      if (
        type === "image" &&
        ["left", "center", "right"].includes(imageAlignment)
      )
        attrs.alignment = imageAlignment;
      for (const key of [
        "src",
        "alt",
        "title",
        "width",
        "height",
        "start",
        "colspan",
        "rowspan",
      ])
        if (key in props)
          attrs[key] = [
            "width",
            "height",
            "start",
            "colspan",
            "rowspan",
          ].includes(key)
            ? Number(props[key]) || null
            : props[key];
      return [{ type, attrs, ...(content.length ? { content } : {}) }];
    }
    const hasBlocks = content.some(
      (child) => !isInlineVisualNode(child.type, inlineImages),
    );
    if (inlineContext && hasBlocks)
      return [{ type: "htmlOpaque", attrs: { html: literal(node) } }];
    return [
      {
        type: inlineContext
          ? "htmlInline"
          : containers.has(tag) || hasBlocks
            ? "htmlContainer"
            : "htmlTextblock",
        attrs: { tag, sourceAttrs: props },
        content,
      },
    ];
  };
  return {
    type: "doc",
    content: root.children.flatMap((child) => convert(child, false)),
  };
}

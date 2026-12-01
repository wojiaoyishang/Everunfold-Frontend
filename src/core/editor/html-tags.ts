export const blockTypeByTag = new Map(
  Object.entries({
    p: "paragraph",
    blockquote: "blockquote",
    ul: "bulletList",
    ol: "orderedList",
    li: "listItem",
    pre: "codeBlock",
    hr: "horizontalRule",
    br: "hardBreak",
    img: "image",
    table: "table",
    tr: "tableRow",
    td: "tableCell",
    th: "tableHeader",
  }),
);
export const blockTagByType = new Map(
  Array.from(blockTypeByTag, ([tag, type]) => [type, tag]),
);

export const markTagByType = new Map(
  Object.entries({
    bold: "strong",
    italic: "em",
    strike: "s",
    underline: "u",
    code: "code",
    link: "a",
    textStyle: "span",
  }),
);
export const markTypeByTag = new Map([
  ...Array.from(markTagByType, ([type, tag]): [string, string] => [tag, type]),
  ["b", "bold"],
  ["i", "italic"],
  ["del", "strike"],
]);

const inlineTypes = new Set([
  "text",
  "hardBreak",
  "inlineMath",
  "htmlInline",
  "htmlOpaque",
  "nativeShortcode",
  "localVideo",
]);

export function isInlineVisualNode(
  type: string | undefined,
  inlineImages: boolean,
) {
  return inlineTypes.has(type ?? "") || (inlineImages && type === "image");
}

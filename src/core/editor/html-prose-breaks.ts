import { parseDocument } from "htmlparser2";
import { shortcodeSourceRanges } from "./shortcode-source";

/** Make line breaks in unwrapped prose visible in published HTML. */
export function materializeHtmlProseBreaks(source: string) {
  if (!/[\r\n]/.test(source)) return source;

  const { children } = parseDocument(source, {
    decodeEntities: false,
    withStartIndices: true,
    withEndIndices: true,
  });
  const shortcodes = shortcodeSourceRanges(source);
  let result = source;
  for (const node of children.reverse()) {
    if (
      node.type !== "text" ||
      node.startIndex === null ||
      node.endIndex === null
    )
      continue;

    const start = node.startIndex;
    const end = node.endIndex + 1;
    if (shortcodes.some(({ from, to }) => from < end && to > start)) continue;

    const raw = source.slice(start, end);
    // Only handle consecutive prose lines. Indentation, surrounding whitespace,
    // and text inside explicit HTML elements remain part of the authored source.
    const html = raw.replace(
      /(\S)(\s+)(?=\S)/g,
      (match, previous: string, gap: string) => {
        if (!/[\r\n]$/.test(gap)) return match;
        const breaks = gap.match(/\r\n|[\r\n]/g) ?? [];
        return previous + "<br>".repeat(breaks.length);
      },
    );
    if (html !== raw)
      result = result.slice(0, start) + html + result.slice(end);
  }
  return result;
}

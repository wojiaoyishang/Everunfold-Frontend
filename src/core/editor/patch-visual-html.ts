import { alignUnits, htmlUnits } from "./source-positions";
import { renderRichNode } from "./rich-text";
import { htmlRichSource } from "./visual-document";
import { parseDocument } from "htmlparser2";
import { formatHtmlAddition } from "./format-html-addition";
import { UPLOAD_SCHEME, uploadMarkers } from "./upload-placeholders";

type Change = { from: number; to: number; start: number; end: number };

function containsNewUpload(before: string, after: string) {
  return (
    after.includes(UPLOAD_SCHEME) &&
    uploadMarkers(after).some(({ id }) => !before.includes(UPLOAD_SCHEME + id))
  );
}

/** Produce token-level splices so a wrapping mark can retain the spelling of the selected text. */
function changes(before: string[], after: string[]): Change[] {
  let start = 0,
    end = 0;
  while (start < before.length && before[start] === after[start]) start++;
  while (
    end < Math.min(before.length, after.length) - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const oldEnd = before.length - end,
    newEnd = after.length - end;
  const result = [];
  let a = start,
    b = start;
  // Most editor transactions are a single insertion, deletion or small mark
  // change. Bound the diff matrix for large paste and replacement operations.
  const rows = oldEnd - start + 1,
    cols = newEnd - start + 1;
  if (rows * cols > 200_000)
    return [{ from: start, to: oldEnd, start, end: newEnd }];
  const scores = new Uint32Array(rows * cols);
  for (let i = rows - 2; i >= 0; i--)
    for (let j = cols - 2; j >= 0; j--)
      scores[i * cols + j] =
        before[i + start] === after[j + start]
          ? 1 + scores[(i + 1) * cols + j + 1]
          : Math.max(scores[(i + 1) * cols + j], scores[i * cols + j + 1]);
  while (a < oldEnd || b < newEnd) {
    const from = a,
      begin = b;
    while (a < oldEnd || b < newEnd) {
      if (a < oldEnd && b < newEnd && before[a] === after[b]) break;
      const pos = (a - start) * cols + b - start;
      if (a < oldEnd && (b === newEnd || scores[pos + cols] >= scores[pos + 1]))
        a++;
      else b++;
    }
    if (from !== a || begin !== b)
      result.push({ from, to: a, start: begin, end: b });
    a++;
    b++;
  }
  return result;
}

export function patchVisualHtml(
  source: string,
  before: string,
  after: string,
  normalize = (value: string) => renderRichNode(htmlRichSource(value)),
  preferred?: string,
): string | undefined {
  return patchHtmlSource(source, before, after, normalize, preferred, true);
}

function patchHtmlSource(
  source: string,
  before: string,
  after: string,
  normalize: (value: string) => string,
  preferred: string | undefined,
  allowImplicitParagraph: boolean,
): string | undefined {
  if (before === after) return source;
  const expected = normalize(after);
  if (preferred !== undefined && normalize(preferred) === expected)
    return preferred;
  if (!source.trim())
    return (
      source +
      formatHtmlAddition(
        source,
        source.length,
        source.length,
        [],
        htmlUnits(after),
        after,
      )
    );
  const raw = htmlUnits(source),
    old = htmlUnits(before),
    next = htmlUnits(after);
  const rawText = (text: string, units: typeof raw) =>
    units.map(({ start, end }) => text.slice(start, end));
  const right = rawText(after, next);
  const edits = changes(rawText(before, old), right);
  const map = alignUnits(old, raw);
  const fallback = () => {
    const container = patchChangedContainer(source, before, after, normalize);
    if (container !== undefined || !allowImplicitParagraph) return container;
    const paragraphTag = ({ key }: (typeof old)[number]) =>
      key === "<p>" || key === "</p>";
    if (
      !edits.some(
        ({ from, to, start, end }) =>
          old.slice(from, to).some(paragraphTag) ||
          next.slice(start, end).some(paragraphTag),
      )
    )
      return;

    // Enter can split a visual paragraph whose outer tags were implicit in
    // the source. Add only the wrappers touched by the structural edit.
    let wrapped = source;
    const root = parseDocument(before, {
      withStartIndices: true,
      withEndIndices: true,
    });
    for (const node of root.children.reverse()) {
      if (!("name" in node) || node.name !== "p" || node.endIndex === null)
        continue;
      const open = old.findIndex(
        (unit) => unit.start === node.startIndex && unit.key === "<p>",
      );
      const endIndex = node.endIndex + 1;
      const close = old.findIndex(
        (unit) => unit.end === endIndex && unit.key === "</p>",
      );
      if (open < 0 || close <= open + 1 || map.has(open) || map.has(close))
        continue;
      if (!edits.some((edit) => edit.from <= close && edit.to > open)) continue;
      const first = map.get(open + 1);
      const last = map.get(close - 1);
      if (first === undefined || last === undefined || first > last) continue;
      const start = raw[first].start;
      const end = raw[last].end;
      wrapped =
        wrapped.slice(0, start) +
        "<p>" +
        wrapped.slice(start, end) +
        "</p>" +
        wrapped.slice(end);
    }
    if (wrapped !== source && normalize(wrapped) === normalize(before))
      return patchHtmlSource(
        wrapped,
        before,
        after,
        normalize,
        undefined,
        false,
      );
  };
  let result = source,
    formatted = source,
    limit = source.length;
  for (const edit of edits.toReversed()) {
    const first = map.get(edit.from);
    const last = map.get(edit.to - 1);
    const prior = map.get(edit.from - 1);
    // For inserts prefer the following token; an added sibling remains after
    // the original whitespace. At the end insert before any trailing space.
    const start =
      first !== undefined
        ? raw[first].start
        : prior !== undefined
          ? raw[prior].end
          : edit.from === 0
            ? 0
            : undefined;
    const end =
      edit.from === edit.to
        ? start
        : last !== undefined
          ? raw[last].end
          : undefined;
    if (start === undefined || end === undefined || end > limit || end < start)
      return fallback();
    result =
      result.slice(0, start) +
      right.slice(edit.start, edit.end).join("") +
      result.slice(end);
    formatted =
      formatted.slice(0, start) +
      formatHtmlAddition(
        source,
        start,
        end,
        old.slice(edit.from, edit.to),
        next.slice(edit.start, edit.end),
        after,
      ) +
      formatted.slice(end);
    limit = start;
  }
  // The visual model can normalize constructs it cannot round-trip. Do not
  // write a misleading splice if its new projection is different.
  // A temporary image should be removable without keeping added whitespace.
  if (containsNewUpload(before, after) && normalize(result) === expected)
    return result;
  if (normalize(formatted) === expected) return formatted;
  if (normalize(result) === expected) return result;
  return fallback();
}

/** Implicit paragraphs may be absent from the raw HTML for table edits and
 * image insertion into a list or container. Verify the entire projection
 * while replacing only the affected top-level element.
 */
function patchChangedContainer(
  source: string,
  before: string,
  after: string,
  normalize: (value: string) => string,
) {
  if (normalize(source) !== normalize(before)) return;
  const parts = (html: string) =>
    parseDocument(html, { withStartIndices: true, withEndIndices: true })
      .children.filter((node) => node.type !== "text" || node.data.trim())
      .map((node) => ({
        tag: "name" in node ? node.name : "",
        start: node.startIndex ?? 0,
        end: (node.endIndex ?? -1) + 1,
      }));
  const old = parts(before),
    next = parts(after),
    raw = parts(source);
  if (old.length !== next.length || old.length !== raw.length) return;
  const changed = old
    .map((part, index) =>
      before.slice(part.start, part.end) ===
      after.slice(next[index].start, next[index].end)
        ? -1
        : index,
    )
    .filter((index) => index >= 0);
  if (changed.length !== 1) return;
  const index = changed[0];
  const tag = raw[index].tag;
  if (!tag || old[index].tag !== tag || next[index].tag !== tag) return;
  const updated = after.slice(next[index].start, next[index].end);
  if (tag !== "table" && !containsNewUpload(before, updated)) return;
  const result =
    source.slice(0, raw[index].start) + updated + source.slice(raw[index].end);
  if (normalize(result) === normalize(after)) return result;
}

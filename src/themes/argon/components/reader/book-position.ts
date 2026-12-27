// Cache text offsets for one mounted article. Rectangles are always read live:
// fonts, resize and the reader controls can all change column geometry.
type Entry = { node: Text; start: number };
export function bookTextIndex(body: HTMLElement) {
  const entries: Entry[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let start = 0,
    current;
  while ((current = walker.nextNode())) {
    const node = current as Text;
    if (node.length) entries.push({ node, start });
    start += node.length;
  }
  return entries;
}

export function textOffset(
  entries: readonly Entry[],
  top: number,
  left: number,
  width: number,
  height: number,
  scroll: boolean,
) {
  // Use ranges, not hit testing: a settings panel may cover the page.
  // Narrow the search along the flow axis before measuring visible lines.
  const range = document.createRange();
  let first = 0,
    last = entries.length;
  while (first < last) {
    const mid = (first + last) >>> 1;
    range.selectNodeContents(entries[mid].node);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height) break;
    if (scroll ? rect.bottom <= top + 1 : rect.right <= left) first = mid + 1;
    else last = mid;
  }
  for (let i = first; i < entries.length; i++) {
    const { node, start } = entries[i];
    const length = node.length;
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    const visible = Array.from(range.getClientRects()).find(
      (rect) =>
        rect.width > 0 &&
        rect.bottom > top + 1 &&
        rect.top < top + height &&
        rect.right > left &&
        rect.left < left + width,
    );
    if (!visible) continue;
    let lo = 0,
      hi = length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      range.setStart(node, mid);
      range.setEnd(node, mid + 1);
      const r = range.getBoundingClientRect();
      if (r.right <= left || r.bottom <= top + 1) lo = mid + 1;
      else hi = mid;
    }
    return start + lo;
  }
  return null;
}

export function offsetRect(entries: readonly Entry[], offset: number) {
  let lo = 0,
    hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const { node, start } = entries[mid];
    if (offset < start) hi = mid;
    else if (offset >= start + node.length) lo = mid + 1;
    else {
      const range = document.createRange();
      range.setStart(node, offset - start);
      range.setEnd(node, offset - start + 1);
      return range.getClientRects()[0];
    }
  }
  return undefined;
}

export function readMark(key: string) {
  try {
    const offset = Number(localStorage.getItem(key));
    return Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  } catch {
    return 0;
  }
}
export function storeValue(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Optional on private browsers. */
  }
}

export type BookOptions = {
  paper: "cream" | "white" | "sage" | "night";
  font: "system" | "serif" | "sans";
  size: number;
  leading: number;
  paragraph: number;
  margin: number;
  mode: "slide" | "instant" | "scroll";
  spread: boolean;
};
export const bookKey = "everunfold.reader.v1";
const defaults: BookOptions = {
  paper: "cream",
  font: "serif",
  size: 18,
  leading: 1.9,
  paragraph: 0.75,
  margin: 24,
  mode: "slide",
  spread: false,
};
export function readBookOptions(): BookOptions {
  try {
    const data = JSON.parse(localStorage.getItem(bookKey) ?? "null");
    if (!data) return defaults;
    const number = (
      value: number,
      min: number,
      max: number,
      fallback: number,
    ) =>
      Number.isFinite(value) && value >= min && value <= max ? value : fallback;
    return {
      paper: ["cream", "white", "sage", "night"].includes(data.paper)
        ? data.paper
        : defaults.paper,
      font: ["system", "serif", "sans"].includes(data.font)
        ? data.font
        : defaults.font,
      mode: ["slide", "instant", "scroll"].includes(data.mode)
        ? data.mode
        : defaults.mode,
      spread: data.spread === true,
      size: number(data.size, 14, 30, defaults.size),
      margin: number(data.margin, 12, 48, defaults.margin),
      leading: number(data.leading, 1.4, 2.4, defaults.leading),
      paragraph: number(data.paragraph, 0, 2, defaults.paragraph),
    };
  } catch {
    return defaults;
  }
}

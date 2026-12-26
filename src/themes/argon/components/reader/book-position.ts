// Persist a character offset, never article text or a device-specific page number.
export function textOffset(
  body: HTMLElement,
  top: number,
  left: number,
  width: number,
  height: number,
) {
  // Use layout ranges instead of hit testing. An open contents/settings panel can
  // cover the entire page, and a paragraph can run across many columns.
  const range = document.createRange();
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let node;
  while ((node = walker.nextNode())) {
    const length = node.textContent?.length ?? 0;
    const start = pos;
    pos += length;
    if (!length || !node.textContent?.trim()) continue;
    const parent = node.parentElement?.getBoundingClientRect();
    if (
      parent &&
      (parent.right < left ||
        parent.bottom <= top ||
        parent.left >= left + width ||
        parent.top >= top + height)
    )
      continue;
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

export function offsetRect(body: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const length = node.textContent?.length ?? 0;
    if (offset < length) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return range.getClientRects()[0];
    }
    offset -= length;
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

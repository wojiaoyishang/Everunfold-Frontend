"use client";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DraftBlock } from "@/core/contracts/content-admin";
import { watchWritingViewport } from "../../components/ui/reveal-editor-selection";

export function useBlockWriting(
  surface: RefObject<HTMLDivElement | null>,
  body: DraftBlock[],
  available: boolean,
) {
  const [selected, select] = useState<string | null>(null);
  const id =
    available && body.some((block) => block.id === selected) ? selected : null;
  if (selected && !id) select(null);
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    const root = surface.current;
    if (!root) return;
    const previous = last.current;
    last.current = id;
    if (!id && previous) {
      const block = root.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(previous)}"]`,
      );
      if (!block) return;
      const selection = window.getSelection();
      const range =
        selection?.rangeCount &&
        block
          .querySelector("[data-writing-content]")
          ?.contains(selection.focusNode)
          ? selection.getRangeAt(0)
          : null;
      const caret = range?.getBoundingClientRect();
      const header =
        root
          .closest(".admin-shell")
          ?.querySelector(".admin-header")
          ?.getBoundingClientRect().bottom ?? 0;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const top = block.getBoundingClientRect().top - header - 12;
      // The focused block scrolls internally. In normal mode the document owns scroll.
      const delta = caret?.height
        ? Math.max(top, caret.top - (height + header) / 2)
        : top;
      block
        .querySelector<HTMLElement>("[data-enter-writing]")
        ?.focus({ preventScroll: true });
      window.scrollBy({ top: delta, behavior: "instant" });
      return;
    }
    if (!id) return;
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector("dialog[open],:popover-open")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const search = root.querySelector<HTMLButtonElement>(
        '[data-writing-block] [data-editor-local-control][data-open="true"] [data-close-search]',
      );
      if (search) search.click();
      else select(null);
    };
    // Both rich text and source editors can consume Escape before it bubbles.
    root.addEventListener("keydown", escape, true);
    const target = root.querySelector<HTMLElement>("[data-writing-block]");
    const input =
      target?.querySelector<HTMLElement>(
        "[data-writing-content] [contenteditable=true]:not([inert] *)",
      ) ?? target?.querySelector<HTMLElement>("[data-block-settings]");
    input?.focus({ preventScroll: true });
    return () => root.removeEventListener("keydown", escape, true);
  }, [id, surface]);
  useLayoutEffect(() => {
    if (surface.current) return watchWritingViewport(surface.current);
  }, [surface]);
  return { id, select };
}

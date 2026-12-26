"use client";
import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { adminPreferencesKey } from "@/core/admin/preferences";
import type { DraftBlock } from "@/core/contracts/content-admin";
import { watchWritingViewport } from "../../components/ui/reveal-editor-selection";

const narrowScreen = "(max-width: 800px)";
function subscribeViewport(changed: () => void) {
  const media = matchMedia(narrowScreen);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}
export function useNarrowEditor() {
  return useSyncExternalStore(
    subscribeViewport,
    () => matchMedia(narrowScreen).matches,
    () => false,
  );
}

export function useBlockWriting(
  surface: RefObject<HTMLDivElement | null>,
  body: DraftBlock[],
  available: boolean,
) {
  const [selected, select] = useState<string | null>(null);
  const narrow = useNarrowEditor();
  const account = useAdminAccount();
  const { baseUrl } = useAdminRequest();
  const key = adminPreferencesKey(baseUrl, account.id) + ":writing-lines";
  const [lines, setLines] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const showLines = (next: boolean) => {
    setLines(next);
    try {
      localStorage.setItem(key, next ? "1" : "0");
    } catch {
      // The choice still applies to this editor when storage is blocked.
    }
  };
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
      const sheet = root.querySelector<HTMLButtonElement>(
        "[data-writing-block] [data-close-format]",
      );
      if (sheet) sheet.click();
      else if (search) search.click();
      else select(null);
    };
    // Both rich text and source editors can consume Escape before it bubbles.
    root.addEventListener("keydown", escape, true);
    const target = root.querySelector<HTMLElement>("[data-writing-block]");
    const input =
      target?.querySelector<HTMLElement>(
        "[data-writing-content] [contenteditable=true]:not([inert] *)",
      ) ?? target?.querySelector<HTMLElement>("[data-block-settings]");
    // Opening a note is a navigation gesture. Let the first tap in the
    // text choose the caret and open the IME.
    if (window.matchMedia(narrowScreen).matches)
      target?.focus({ preventScroll: true });
    else input?.focus({ preventScroll: true });
    return () => root.removeEventListener("keydown", escape, true);
  }, [id, surface]);
  useLayoutEffect(() => {
    if (surface.current) return watchWritingViewport(surface.current, narrow);
  }, [surface, id, lines, narrow]);
  return { id, select, narrow, lines, showLines };
}

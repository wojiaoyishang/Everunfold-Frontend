// The scrollable canvas extends behind the IME. Only caret and selection
// placement should be limited to the measured keyboard edge.
export function writingBottom(area: HTMLElement) {
  const block = area.closest<HTMLElement>("[data-writing-block]");
  const workspace = block?.closest<HTMLElement>("[data-keyboard-open]");
  const height = parseFloat(
    workspace?.style.getPropertyValue("--writing-height") ?? "",
  );
  return Math.min(
    area.getBoundingClientRect().bottom,
    block && height > 0 ? block.getBoundingClientRect().top + height : Infinity,
  );
}

function keepVisible(root: HTMLElement, rect: { top: number; bottom: number }) {
  const block = root.closest("[data-block-id]");
  const focused = block?.hasAttribute("data-writing-block");
  const scroller = focused
    ? block?.querySelector<HTMLElement>("[data-writing-content]")
    : null;
  const view = window.visualViewport;
  const bounds = scroller?.getBoundingClientRect();
  const header = root.closest(".admin-shell");
  const bottomOf = (el?: Element | null) =>
    el?.getBoundingClientRect().bottom ?? 0;
  const top = Math.max(
    view?.offsetTop ?? 0,
    bounds?.top ?? 0,
    bottomOf(header?.querySelector(".admin-header")),
    bottomOf(header?.querySelector("[data-admin-header-dock]")),
    focused
      ? 0
      : bottomOf(
          block?.querySelector("[data-format-tools]") ??
            block?.querySelector("[data-editor-block-toolbar]"),
        ),
  );
  const bottom = Math.min(
    scroller ? writingBottom(scroller) : Infinity,
    view ? view.offsetTop + view.height : window.innerHeight,
  );
  const margin = Math.min(
    48,
    Math.max(0, (bottom - top - rect.bottom + rect.top) / 3),
  );
  if (bottom <= top || (rect.top >= top + 8 && rect.bottom <= bottom - 12))
    return;
  (scroller ?? window).scrollBy({
    top:
      rect.top < top + 8
        ? rect.top - top - margin
        : rect.bottom - bottom + margin,
    behavior: "instant",
  });
}

/** Check the caret only after the view and its own scroller have settled. */
export function revealEditorSelection(
  root: HTMLElement,
  caret: () => { top: number; bottom: number } | null,
  requireFocus = true,
) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (
        !root.isConnected ||
        (requireFocus && !root.contains(document.activeElement))
      )
        return;
      const rect = caret();
      if (rect) keepVisible(root, rect);
    }),
  );
}

type WritingKeyboard = EventTarget & {
  overlaysContent: boolean;
  readonly boundingRect: DOMRectReadOnly;
};

function dockedKeyboardTop(
  keyboard: WritingKeyboard | undefined,
  offset: number,
) {
  if (!keyboard?.overlaysContent) return null;
  const rect = keyboard.boundingRect;
  // Ignore hidden and floating keyboards. Allow CSS pixel rounding at the edge.
  if (
    !rect.height ||
    rect.top <= offset ||
    rect.top >= window.innerHeight ||
    rect.bottom < window.innerHeight - 1
  )
    return null;
  return rect.top;
}

export function watchWritingViewport(root: HTMLElement, narrow: boolean) {
  const viewport = window.visualViewport;
  const writing = root.querySelector<HTMLElement>("[data-writing-block]");
  const area = writing?.querySelector<HTMLElement>("[data-writing-content]");
  const keyboard =
    narrow && writing && window.top === window
      ? (navigator as Navigator & { virtualKeyboard?: WritingKeyboard })
          .virtualKeyboard
      : undefined;
  const manageOverlay = keyboard?.overlaysContent === false;
  // Overlay mode affects the whole document. Leave dialogs and other inputs
  // under browser control, even when they open above a focused block.
  const syncOverlay = () => {
    if (!keyboard || !manageOverlay) return;
    const active = document.activeElement;
    const overlay =
      !!active &&
      !!writing?.contains(active) &&
      !active.closest('dialog, [role="dialog"], [popover]');
    if (keyboard.overlaysContent !== overlay)
      keyboard.overlaysContent = overlay;
  };
  let layoutWidth = window.innerWidth;
  let layoutHeight = window.innerHeight;
  let frame = 0;
  let settle = 0;
  let composing = false;
  const measure = () => {
    // On Android the visual viewport can still exclude a hidden browser
    // toolbar on the second opening. A docked keyboard reports its own edge
    // in layout coordinates, even if the editor never lost focus.
    const offset = viewport?.offsetTop ?? 0;
    const visualHeight = viewport?.height ?? window.innerHeight;
    const edge = dockedKeyboardTop(keyboard, offset);
    let height = edge === null ? visualHeight : edge - offset;
    // A zoomed page can end before the keyboard even in overlay mode.
    if (viewport && viewport.width < window.innerWidth - 1)
      height = Math.min(height, visualHeight);
    if (height <= 0) return;
    // Some browsers shrink both viewports together. Remember the unoccluded
    // height for this width so the dock doesn't also reserve a gesture inset.
    if (layoutWidth !== window.innerWidth) {
      layoutWidth = window.innerWidth;
      layoutHeight = window.innerHeight;
    }
    layoutHeight = Math.max(layoutHeight, window.innerHeight);
    root.style.setProperty("--writing-height", height + "px");
    root.style.setProperty("--writing-offset", offset + "px");
    const covered = Math.max(0, window.innerHeight - height - offset);
    root.style.setProperty("--keyboard-space", covered + "px");
    root.toggleAttribute(
      "data-keyboard-open",
      edge !== null || layoutHeight - height > 100,
    );
  };
  const align = () => {
    frame = 0;
    if (composing) return;
    const active = document.activeElement;
    const editingFormat = active
      ?.closest("[data-format-tools]")
      ?.querySelector("[data-close-format]");
    const input = editingFormat ? area : active;
    if (
      !(input instanceof HTMLElement) ||
      !root.contains(input) ||
      !input.closest("[data-writing-content]")
    )
      return;
    const selection = window.getSelection();
    if (
      !selection?.isCollapsed ||
      !selection.rangeCount ||
      !input.contains(selection.anchorNode)
    )
      return;
    const range = selection.getRangeAt(0);
    const caret = range.getBoundingClientRect();
    if (caret.height) keepVisible(input, caret);
    else if (range.startContainer instanceof Element) {
      const line = range.startContainer.closest("p,.cm-line");
      if (line && line.clientHeight < 64)
        keepVisible(input, line.getBoundingClientRect());
    }
  };
  const schedule = () => {
    if (!frame && !composing) frame = requestAnimationFrame(align);
  };
  const observer = new ResizeObserver(schedule);
  if (area) observer.observe(area);
  const resize = () => {
    measure();
    schedule();
    // Some mobile browsers report an intermediate height on the last
    // resize event. Re-read after the keyboard / navigation bar settles.
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      measure();
      schedule();
    }, 300);
  };
  const start = () => {
    composing = true;
  };
  const end = () => {
    composing = false;
    schedule();
  };
  root.addEventListener("compositionstart", start);
  root.addEventListener("compositionend", end);
  if (keyboard) {
    syncOverlay();
    document.addEventListener("focusin", syncOverlay, true);
    keyboard.addEventListener("geometrychange", resize);
  }
  // Android Back can dismiss the keyboard without blurring the editable.
  if (narrow) area?.addEventListener("pointerup", resize);
  root.addEventListener("focusout", end);
  root.addEventListener("focusin", resize);
  root.addEventListener("focusout", resize);
  root.addEventListener("input", schedule);
  viewport?.addEventListener("resize", resize);
  viewport?.addEventListener("scroll", resize);
  window.addEventListener("resize", resize);
  window.addEventListener("pageshow", resize);
  resize();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.clearTimeout(settle);
    area?.removeEventListener("pointerup", resize);
    if (keyboard) {
      document.removeEventListener("focusin", syncOverlay, true);
      keyboard.removeEventListener("geometrychange", resize);
      if (manageOverlay && keyboard.overlaysContent)
        keyboard.overlaysContent = false;
    }
    root.removeEventListener("compositionstart", start);
    root.removeEventListener("compositionend", end);
    root.removeEventListener("focusout", end);
    root.removeEventListener("focusin", resize);
    root.removeEventListener("focusout", resize);
    root.removeEventListener("input", schedule);
    viewport?.removeEventListener("resize", resize);
    viewport?.removeEventListener("scroll", resize);
    window.removeEventListener("resize", resize);
    window.removeEventListener("pageshow", resize);
  };
}

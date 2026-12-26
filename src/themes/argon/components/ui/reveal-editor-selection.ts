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
    bounds?.bottom ?? Infinity,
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

export function watchWritingViewport(root: HTMLElement) {
  const viewport = window.visualViewport;
  let frame = 0;
  let composing = false;
  const align = () => {
    frame = 0;
    if (composing) return;
    const input = document.activeElement;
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
  const resize = () => {
    if (viewport && viewport.scale === 1) {
      root.style.setProperty("--writing-height", viewport.height + "px");
      root.style.setProperty("--writing-offset", viewport.offsetTop + "px");
      root.style.setProperty(
        "--keyboard-space",
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) +
          "px",
      );
    }
    schedule();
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
  root.addEventListener("focusout", end);
  root.addEventListener("focusin", schedule);
  root.addEventListener("input", schedule);
  viewport?.addEventListener("resize", resize);
  viewport?.addEventListener("scroll", resize);
  window.addEventListener("resize", resize);
  resize();
  return () => {
    cancelAnimationFrame(frame);
    root.removeEventListener("compositionstart", start);
    root.removeEventListener("compositionend", end);
    root.removeEventListener("focusout", end);
    root.removeEventListener("focusin", schedule);
    root.removeEventListener("input", schedule);
    viewport?.removeEventListener("resize", resize);
    viewport?.removeEventListener("scroll", resize);
    window.removeEventListener("resize", resize);
  };
}

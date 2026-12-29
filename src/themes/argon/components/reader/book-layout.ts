import {
  bookTextIndex,
  offsetRect,
  readMark,
  storeValue,
  textOffset,
  type BookOptions,
} from "./book-position";

export type Progress = { index: number; last: number; scroll: boolean };
const interactive =
  'a,button,input,select,textarea,summary,video,audio,img,pre,.rich-table-scroll,[role="button"],[data-glossary-term],[data-glossary-popup],[data-glossary-interactive],[contenteditable]';
const selected = () => window.getSelection()?.isCollapsed === false;

export function mountBook(
  root: HTMLElement,
  key: string,
  report: (progress: Progress) => void,
  toggle: () => void,
) {
  const viewport = root.querySelector<HTMLElement>(".reader-viewport")!;
  const pages = root.querySelector<HTMLElement>(".reader-pages")!;
  const body = pages.querySelector<HTMLElement>(".article-content")!;
  let cached: ReturnType<typeof bookTextIndex> | undefined;
  const entries = () => (cached ??= bookTextIndex(body));
  const header =
    document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
  const start = body.getBoundingClientRect();
  let mark =
    start.top < header - 10 && start.bottom > header
      ? (textOffset(
          entries(),
          header,
          start.left,
          start.width,
          window.innerHeight - header,
          true,
        ) ?? 0)
      : readMark(key);
  let last = 0,
    index = 0,
    stride = 0,
    scroll = false;
  let options: BookOptions;
  let frame = 0,
    saveTimer = 0;
  let animation: Animation | undefined;
  let shift = 0;
  const sliding = () =>
    options.mode === "slide" &&
    document.documentElement.dataset.motion !== "reduced" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const translate = (x: number) => "translate3d(" + x + "px,0,0)";

  let unsaved = false;
  function remember() {
    if (!unsaved) return;
    unsaved = false;
    clearTimeout(saveTimer);
    saveTimer = 0;
    const v = viewport.getBoundingClientRect();
    const offset =
      index === 0
        ? 0
        : textOffset(entries(), v.top, v.left, v.width, v.height, scroll);
    if (offset !== null) {
      mark = offset;
      storeValue(key, String(offset));
    }
  }
  function finishMotion() {
    animation?.cancel();
    animation = undefined;
    pages.style.removeProperty("transform");
    remember();
  }
  function move(next: number, record = true, animate = false) {
    const before = index;
    down = null;
    index = Math.max(0, Math.min(last, next));
    animation?.cancel();
    animation = undefined;
    // Commit the new column before measuring the reading position. Animate
    // only the remaining distance from the finger to the committed page.
    const remaining = shift + (index - before) * stride;
    shift = 0;
    pages.style.removeProperty("transform");
    viewport.scrollTo({
      left: scroll ? 0 : index * stride,
      top: scroll ? index : 0,
      behavior: "instant",
    });
    report({ index, last, scroll });
    if (record) unsaved = true;
    if (animate && remaining && sliding()) {
      animation = pages.animate(
        [{ transform: translate(remaining) }, { transform: translate(0) }],
        {
          duration: Math.min(235, 125 + Math.abs(remaining) * 0.32),
          easing: "cubic-bezier(.2,.75,.21,1)",
        },
      );
      const running = animation;
      running.onfinish = () => {
        if (animation === running) {
          animation = undefined;
          remember();
        }
      };
    } else remember();
  }
  function turn(delta: number) {
    move(
      index + delta * (scroll ? Math.max(1, viewport.clientHeight - 36) : 1),
      true,
      true,
    );
  }
  function position(rect: DOMRect) {
    const v = viewport.getBoundingClientRect();
    return scroll
      ? Math.round(rect.top - v.top + viewport.scrollTop)
      : Math.floor((rect.left - v.left + viewport.scrollLeft + 2) / stride);
  }
  function jump(element: HTMLElement) {
    const rect = element.getClientRects()[0];
    if (rect) move(position(rect));
  }
  function layout() {
    if (!viewport.clientWidth || !options) return;
    finishMotion();
    const gap = parseFloat(getComputedStyle(pages).columnGap) || 0;
    const width = pages.getBoundingClientRect().width;
    stride = width + gap;
    last = scroll
      ? Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      : Math.max(0, Math.ceil((pages.scrollWidth - width - 1) / stride));
    viewport.style.setProperty("--book-end", last * stride + "px");
    const rect = mark > 0 ? offsetRect(entries(), mark) : null;
    move(rect ? position(rect) : 0, false);
  }
  function apply(value: BookOptions) {
    finishMotion();
    options = value;
    scroll = options.mode === "scroll";
    root.dataset.paper = options.paper;
    root.dataset.typeface = options.font;
    root.dataset.paging = scroll
      ? "scroll"
      : options.spread
        ? "spread"
        : "single";
    root.style.setProperty("--book-font", options.size + "px");
    root.style.setProperty("--book-leading", String(options.leading));
    root.style.setProperty("--book-spacing", options.paragraph + "em");
    root.style.setProperty("--book-margin", options.margin + "px");
    layout();
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(layout);
  }
  function onScroll() {
    if (!scroll) {
      // Paged gestures move the contents only. Native focus/scroll anchoring
      // must not leave the viewport between two committed columns.
      const left = index * stride;
      if (Math.abs(viewport.scrollLeft - left) > 1)
        viewport.scrollTo({ left, behavior: "instant" });
      return;
    }
    index = Math.max(0, Math.min(last, Math.round(viewport.scrollTop)));
    report({ index, last, scroll });
    clearTimeout(saveTimer);
    unsaved = true;
    saveTimer = window.setTimeout(remember, 140);
  }
  let down: {
    id: number;
    x: number;
    y: number;
    time: number;
    lastX: number;
    lastTime: number;
    velocity: number;
    dragging: boolean;
  } | null = null;
  let skipClick = false;
  function begin(event: PointerEvent) {
    if (down) cancel();
    skipClick = selected();
    down =
      !event.isPrimary ||
      event.button !== 0 ||
      selected() ||
      (event.target as Element).closest(interactive)
        ? null
        : {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
            lastX: event.clientX,
            lastTime: event.timeStamp,
            velocity: 0,
            dragging: false,
          };
  }
  function cancel() {
    skipClick = true;
    down = null;
    if (shift) move(index, false, true);
  }
  function drag(event: PointerEvent) {
    if (
      !down ||
      event.pointerId !== down.id ||
      scroll ||
      event.pointerType === "mouse"
    )
      return;
    if (selected()) return cancel();
    const dx = event.clientX - down.x,
      dy = event.clientY - down.y;
    if (!down.dragging) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.35) return cancel();
      down.dragging = true;
      viewport.setPointerCapture(event.pointerId);
      animation?.cancel();
    }
    const elapsed = event.timeStamp - down.lastTime;
    if (elapsed > 0 && event.clientX !== down.lastX) {
      down.velocity = (event.clientX - down.lastX) / elapsed;
      down.lastTime = event.timeStamp;
      down.lastX = event.clientX;
    }
    if (!sliding()) return;
    const edge = (index === 0 && dx > 0) || (index === last && dx < 0);
    shift = edge
      ? Math.sign(dx) * Math.min(26, Math.abs(dx) * 0.12)
      : Math.max(-stride, Math.min(stride, dx));
    pages.style.transform = translate(shift);
  }
  function end(event: PointerEvent) {
    if (!down || down.id !== event.pointerId) return;
    const dx = event.clientX - down.x,
      dy = event.clientY - down.y;
    const held = event.timeStamp - down.time > 480;
    if (down.dragging) {
      const speed =
        event.timeStamp - down.lastTime < 90
          ? down.velocity * Math.sign(dx)
          : 0;
      const distance = Math.abs(dx);
      const commit =
        !selected() &&
        speed > -0.45 &&
        (distance > viewport.clientWidth / 3 || (distance > 24 && speed > 0.5));
      if (!commit) return cancel();
      skipClick = true;
      turn(dx < 0 ? 1 : -1);
      return;
    }
    down = null;
    skipClick = held || Math.hypot(dx, dy) > 10 || selected();
    if (
      !scroll &&
      !held &&
      !selected() &&
      Math.abs(dx) > 40 &&
      Math.abs(dx) > Math.abs(dy) * 1.4
    )
      turn(dx < 0 ? 1 : -1);
  }
  function interrupted(event: PointerEvent) {
    // The initial touch target loses implicit capture when the viewport
    // takes over a swipe. That transfer is not a cancellation.
    if (event.type === "lostpointercapture" && event.target !== viewport)
      return;
    if (down?.id === event.pointerId) cancel();
  }
  function click(event: MouseEvent) {
    const target = event.target as Element;
    if (
      target.closest(
        "[data-glossary-term],[data-glossary-popup],[data-glossary-interactive]",
      ) ||
      root.querySelector(".glossary-tooltip")
    )
      return;
    const link = target.closest("a");
    if (
      link?.hash &&
      link.origin === location.origin &&
      link.pathname === location.pathname &&
      link.search === location.search
    ) {
      let id;
      try {
        id = decodeURIComponent(link.hash.slice(1));
      } catch {
        return;
      }
      const node = document.getElementById(id);
      if (node && body.contains(node)) {
        event.preventDefault();
        event.stopPropagation();
        jump(node);
      }
      return;
    }
    if (
      skipClick ||
      selected() ||
      event.defaultPrevented ||
      target.closest(interactive)
    )
      return;
    const relative =
      (event.clientX - viewport.getBoundingClientRect().left) /
      viewport.clientWidth;
    if (scroll || (relative > 0.27 && relative < 0.73)) toggle();
    else turn(relative < 0.5 ? -1 : 1);
  }
  let wheelLast = -Infinity,
    wheelDelta = 0,
    wheelLocked = false;
  function wheel(event: WheelEvent) {
    if (
      scroll ||
      down ||
      selected() ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      root.querySelector(".glossary-tooltip,[aria-expanded=true]") ||
      (event.target as Element).closest(
        "pre,textarea,input,select,.rich-table-scroll,[contenteditable],video,audio",
      )
    )
      return;
    const raw =
      Math.abs(event.deltaY) >= Math.abs(event.deltaX)
        ? event.deltaY
        : event.deltaX;
    if (!raw) return;
    event.preventDefault();
    const delta =
      raw *
      (event.deltaMode === 1
        ? 18
        : event.deltaMode === 2
          ? viewport.clientHeight
          : 1);
    if (
      event.timeStamp - wheelLast > 160 ||
      (Math.sign(delta) !== Math.sign(wheelDelta) && Math.abs(delta) > 16)
    ) {
      wheelDelta = 0;
      wheelLocked = false;
    }
    wheelLast = event.timeStamp;
    if (wheelLocked) return;
    wheelDelta += delta;
    if (Math.abs(wheelDelta) >= 42) {
      wheelLocked = true;
      turn(Math.sign(wheelDelta));
    }
  }
  function onFocus(e: FocusEvent) {
    if (scroll || !(e.target instanceof HTMLElement)) return;
    const next = position(e.target.getBoundingClientRect());
    if (next !== index) move(next);
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(viewport);
  const updates = new MutationObserver(() => {
    cached = undefined;
    schedule();
  });
  updates.observe(body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  window.addEventListener("pagehide", finishMotion);
  viewport.addEventListener("load", schedule, true);
  document.fonts.addEventListener("loadingdone", schedule);
  viewport.addEventListener("scroll", onScroll);
  viewport.addEventListener("wheel", wheel, { passive: false });
  viewport.addEventListener("pointerdown", begin);
  viewport.addEventListener("pointermove", drag);
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", interrupted);
  viewport.addEventListener("lostpointercapture", interrupted);
  viewport.addEventListener("click", click, true);
  viewport.addEventListener("focusin", onFocus);
  return {
    apply,
    turn,
    move,
    jump,
    dispose() {
      resize.disconnect();
      updates.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pagehide", finishMotion);
      finishMotion();
      viewport.style.removeProperty("--book-end");
      viewport.removeEventListener("load", schedule, true);
      document.fonts.removeEventListener("loadingdone", schedule);
      viewport.removeEventListener("scroll", onScroll);
      viewport.removeEventListener("wheel", wheel);
      viewport.removeEventListener("pointerdown", begin);
      viewport.removeEventListener("pointermove", drag);
      viewport.removeEventListener("pointerup", end);
      viewport.removeEventListener("pointercancel", interrupted);
      viewport.removeEventListener("lostpointercapture", interrupted);
      viewport.removeEventListener("click", click, true);
      viewport.removeEventListener("focusin", onFocus);
      for (const name of [
        "--book-font",
        "--book-leading",
        "--book-spacing",
        "--book-margin",
      ])
        root.style.removeProperty(name);
      delete root.dataset.paging;
      delete root.dataset.paper;
      delete root.dataset.typeface;
      return () => {
        if (!body.isConnected) return;
        const rect =
          mark > 0
            ? offsetRect(entries(), mark)
            : body.closest("article")?.getBoundingClientRect();
        if (rect)
          window.scrollBy({ top: rect.top - header - 16, behavior: "instant" });
      };
    },
  };
}

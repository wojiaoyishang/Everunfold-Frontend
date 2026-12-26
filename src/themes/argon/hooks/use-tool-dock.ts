"use client";

import { useLayoutEffect, useRef, type PointerEvent } from "react";

const key = "everunfold.reading-tools.position.v1";
type Position = { side: "left" | "right"; y: number };
type GripEvent = PointerEvent<HTMLButtonElement>;

export function useToolDock() {
  const grip = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    center: number;
  } | null>(null);
  const moved = useRef(false);

  // Keep pointer moves off the component render path. Both skins use the
  // same viewport-relative position and clamp the opened tools independently.
  function place({ side, y }: Position) {
    for (const el of [grip.current, rail.current]) {
      if (!el) continue;
      el.dataset.side = side;
      el.style.setProperty("--dock-position", (1 - y) * 100 + "dvh");
    }
  }
  useLayoutEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        (saved?.side === "left" || saved?.side === "right") &&
        Number.isFinite(saved.y) &&
        saved.y >= 0 &&
        saved.y <= 1
      )
        place(saved);
    } catch {
      // Storage is optional in private browsing.
    }
  }, []);

  function start(e: GripEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    moved.current = false;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      center: box.top + box.height / 2,
    };
    el.setPointerCapture(e.pointerId);
  }
  function move(e: GripEvent) {
    const from = drag.current;
    if (!from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (!moved.current && Math.hypot(dx, dy) < 6) return;
    moved.current = true;
    const el = e.currentTarget;
    el.dataset.dragging = "true";
    el.style.setProperty("--drag-x", dx + "px");
    el.style.setProperty(
      "--drag-bottom",
      window.innerHeight - from.center - dy + "px",
    );
  }
  function finish(e: GripEvent) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (!moved.current) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    delete el.dataset.dragging;
    el.style.removeProperty("--drag-x");
    el.style.removeProperty("--drag-bottom");
    if (e.type !== "pointerup" || !box.height) return;
    const position: Position = {
      side: e.clientX < window.innerWidth / 2 ? "left" : "right",
      y: (box.top + box.height / 2) / window.innerHeight,
    };
    place(position);
    try {
      localStorage.setItem(key, JSON.stringify(position));
    } catch {
      // The new position still works for this visit.
    }
  }
  return {
    grip,
    rail,
    moved,
    handlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
  };
}

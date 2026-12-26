"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { Icon } from "../../components/icon";
import { writingBottom } from "../../components/ui/reveal-editor-selection";
import styles from "./block-composer.module.css";

const formats = [
  ["bold", "加粗"],
  ["italic", "斜体"],
  ["strike", "删除线"],
  ["link", "链接"],
] as const;

export function SelectionActions() {
  const t = useT();
  const marker = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    parent: Element;
  }>();
  useEffect(() => {
    const block = marker.current?.closest<HTMLElement>("[data-writing-block]");
    const area = block?.querySelector<HTMLElement>("[data-writing-content]");
    if (!area || !block) return;
    const owner = block.ownerDocument,
      view = owner.defaultView!;
    const touch = view.matchMedia("(pointer: coarse)").matches;
    let timer = 0,
      composing = false;
    const clear = () => {
      view.clearTimeout(timer);
      setPosition(undefined);
    };
    const locate = () => {
      const selection = owner.getSelection();
      if (
        composing ||
        !selection?.rangeCount ||
        selection.isCollapsed ||
        !selection.toString().trim() ||
        !area.contains(selection.anchorNode) ||
        !area.contains(selection.focusNode) ||
        !area.contains(owner.activeElement) ||
        !owner.activeElement?.matches("[contenteditable=true]")
      )
        return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const bounds = area.getBoundingClientRect();
      const bottom = writingBottom(area);
      if (!rect.height || rect.top >= bottom || rect.bottom <= bounds.top)
        return;
      const gap = touch ? 28 : 10;
      const above = rect.top - gap - 46,
        below = rect.bottom + gap;
      const top =
        touch && below + 46 < bottom
          ? below
          : above >= bounds.top
            ? above
            : below;
      if (top + 46 > bottom || top < bounds.top) return;
      const left = Math.max(
        8,
        Math.min(view.innerWidth - 188, (rect.left + rect.right) / 2 - 90),
      );
      setPosition({
        top,
        left,
        parent: block.closest(".admin-root") ?? owner.body,
      });
    };
    const update = () => {
      clear();
      timer = view.setTimeout(locate, touch ? 220 : 80);
    };
    const start = () => {
      composing = true;
      clear();
    };
    const end = () => {
      composing = false;
      update();
    };
    area.addEventListener("compositionstart", start);
    area.addEventListener("compositionend", end);
    area.addEventListener("focusout", clear);
    owner.addEventListener("selectionchange", update);
    view.addEventListener("scroll", clear, true);
    view.addEventListener("resize", clear);
    view.visualViewport?.addEventListener("resize", clear);
    return () => {
      view.clearTimeout(timer);
      area.removeEventListener("compositionstart", start);
      area.removeEventListener("compositionend", end);
      area.removeEventListener("focusout", clear);
      owner.removeEventListener("selectionchange", update);
      view.removeEventListener("scroll", clear, true);
      view.removeEventListener("resize", clear);
      view.visualViewport?.removeEventListener("resize", clear);
    };
  }, []);
  return (
    <>
      <span ref={marker} hidden />
      {position &&
        createPortal(
          <div
            className={styles.selection}
            role="group"
            aria-label={t("选中文字排版")}
            style={{ top: position.top, left: position.left }}
          >
            {formats.map(([name, label]) => (
              <Button
                key={name}
                title={t(label)}
                aria-label={t(label)}
                onPointerDown={(event) => event.preventDefault()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const bar = marker.current
                    ?.closest("[data-writing-block]")
                    ?.querySelector("[data-format-tools]");
                  const action = bar?.querySelector<HTMLButtonElement>(
                    `button[data-command="${name}"], [data-command="${name}"] > button`,
                  );
                  // Link popovers need a visible anchor before measuring it.
                  if (
                    action?.hasAttribute("popovertarget") &&
                    action.closest("[hidden]")
                  ) {
                    bar
                      ?.querySelector<HTMLButtonElement>("[data-open-format]")
                      ?.click();
                    requestAnimationFrame(() => action.click());
                  } else action?.click();
                  setPosition(undefined);
                }}
              >
                <Icon name={name} />
              </Button>
            ))}
          </div>,
          position.parent,
        )}
    </>
  );
}

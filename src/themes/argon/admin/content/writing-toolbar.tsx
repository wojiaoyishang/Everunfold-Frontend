"use client";
import {
  createContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { Switch } from "../../components/ui/switch";
import styles from "./writing-toolbar.module.css";

type MobileTools = {
  historyTarget: HTMLElement | null;
  statusTarget: HTMLDivElement | null;
  setStatusTarget: (node: HTMLDivElement | null) => void;
  lines: boolean;
  showLines: (checked: boolean) => void;
  add: ReactNode;
};
export const MobileWriting = createContext<MobileTools | null>(null);

/** Keep the full toolbar mounted, including its captured editor selections. */
export function WritingToolbar({
  children,
  mobile: { historyTarget, add, lines, showLines, setStatusTarget },
  source,
  disabled,
  undo,
  redo,
  onImage,
  onList,
  onFind,
}: {
  mobile: MobileTools;
  children: ReactNode;
  source?: boolean;
  disabled?: boolean;
  undo?: () => void;
  redo?: () => void;
  onImage?: () => void;
  onList?: () => void;
  onFind?: () => void;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const block = trigger.current?.closest("[data-writing-block]");
    const area = block?.querySelector("[data-writing-content]");
    const onFocus = (event: Event) => {
      if (
        event.target instanceof Element &&
        (area?.contains(event.target) ||
          event.target.closest("[data-open=true]"))
      )
        setOpen(false);
    };
    block?.addEventListener("focusin", onFocus);
    return () => {
      block?.removeEventListener("focusin", onFocus);
    };
  }, [open]);
  return (
    <>
      {historyTarget &&
        createPortal(
          <>
            <Button
              aria-label={t("撤销")}
              disabled={disabled || !undo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={undo}
            >
              <Icon name="undo" />
            </Button>
            <Button
              aria-label={t("重做")}
              disabled={disabled || !redo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={redo}
            >
              <Icon name="redo" />
            </Button>
          </>,
          historyTarget,
        )}
      <div
        className={styles.dock}
        hidden={open}
        role="group"
        aria-label={t("写作工具")}
      >
        {onImage && (
          <Button
            disabled={disabled}
            aria-label={t("插入图片")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onImage}
          >
            <Icon name="image" />
          </Button>
        )}
        {onList && (
          <Button
            disabled={disabled}
            aria-label={t("无序列表")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onList}
          >
            <Icon name="list" />
          </Button>
        )}
        <Button
          ref={trigger}
          aria-controls={id}
          aria-expanded={open}
          data-open-format
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setOpen(true);
            requestAnimationFrame(() =>
              closeButton.current?.focus({ preventScroll: true }),
            );
          }}
        >
          <UiText text="格式" />
        </Button>
        {onFind && (
          <Button aria-label={t("查找与替换")} onClick={onFind}>
            <Icon name="search" />
          </Button>
        )}
        {add}
      </div>
      <section
        id={id}
        hidden={!open}
        aria-label={t("格式")}
        className={styles.sheet}
      >
        {open && (
          <header>
            <strong>
              <UiText text="格式" />
            </strong>
            {source && (
              <label>
                <UiText text="行号" />
                <Switch
                  aria-label={t("显示行号")}
                  checked={lines}
                  onCheckedChange={showLines}
                />
              </label>
            )}
            <Button
              ref={closeButton}
              data-close-format
              aria-label={t("关闭格式面板")}
              onClick={() => {
                setOpen(false);
                requestAnimationFrame(() =>
                  trigger.current?.focus({ preventScroll: true }),
                );
              }}
            >
              <Icon name="close" />
            </Button>
          </header>
        )}
        {children}
        <div ref={setStatusTarget} className={styles.status} />
      </section>
    </>
  );
}

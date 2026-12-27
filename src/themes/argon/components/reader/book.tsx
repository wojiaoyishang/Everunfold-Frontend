"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useT } from "@/core/i18n/provider";
import { Icon } from "../icon";
import { Button } from "../ui/primitives";
import { RangeField } from "../ui/range-field";
import { useOptionalRouteState } from "../route-state";
import { mountBook, type Progress } from "./book-layout";
import {
  bookKey,
  readBookOptions,
  storeValue,
  type BookOptions,
} from "./book-position";
import styles from "./book.module.css";

type Panel = "settings" | "contents" | null;
type Layout = ReturnType<typeof mountBook>;
export default function Book({
  host,
  id,
  title,
  revision,
  close,
  ready,
}: {
  host: RefObject<HTMLElement | null>;
  id: string;
  title: string;
  revision: string;
  close: () => void;
  ready: () => void;
}) {
  const t = useT();
  const toc = useOptionalRouteState()?.toc ?? [];
  const [options, setOptions] = useState(readBookOptions);
  const [panel, setPanel] = useState<Panel>(null);
  const [quiet, setQuiet] = useState(false);
  const [progress, report] = useState<Progress>({
    index: 0,
    last: 0,
    scroll: false,
  });
  const layout = useRef<Layout | null>(null);
  const exitButton = useRef<HTMLButtonElement>(null);
  const key = bookKey + ":" + id + ":" + revision;
  const exit = () => {
    if (history.state?.everunfoldBook === key) history.back();
    else close();
  };
  useLayoutEffect(() => {
    const root = host.current!;
    const previous = document.activeElement;
    let initialized = false;
    const book = mountBook(
      root,
      key,
      (position) => {
        report(position);
        if (!initialized) {
          initialized = true;
          ready();
        }
      },
      () => {
        setPanel(null);
        setQuiet((q) => !q);
      },
    );
    layout.current = book;
    root.classList.add(styles.book);
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", title);
    root.setAttribute("aria-modal", "true");
    root.setAttribute("popover", "manual");
    root.showPopover?.();
    const siblings: HTMLElement[] = [];
    for (
      let node: HTMLElement | null = root;
      node && node !== document.body;
      node = node.parentElement
    ) {
      for (const other of node.parentElement?.children ?? []) {
        if (
          other !== node &&
          other instanceof HTMLElement &&
          !other.inert &&
          !other.matches("style,script,link")
        ) {
          other.setAttribute("inert", "");
          siblings.push(other);
        }
      }
    }
    exitButton.current?.focus({ preventScroll: true });
    if (history.state?.everunfoldBook !== key)
      history.pushState({ ...history.state, everunfoldBook: key }, "");
    const onBack = () => close();
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      const restore = book.dispose();
      layout.current = null;
      if (root.isConnected) root.hidePopover?.();
      for (const attr of ["role", "aria-label", "aria-modal", "popover"])
        root.removeAttribute(attr);
      root.classList.remove(styles.book);
      for (const other of siblings) other.removeAttribute("inert");
      if (previous instanceof HTMLElement)
        previous.focus({ preventScroll: true });
      requestAnimationFrame(() => requestAnimationFrame(restore));
    };
  }, [key, host, close, title, ready]);
  useLayoutEffect(() => {
    layout.current?.apply(options);
  }, [options]);
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector("dialog[open],:popover-open:not(.reader-host)")
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (panel) setPanel(null);
        else if (history.state?.everunfoldBook === key) history.back();
        else close();
        return;
      }
      if (event.key === "Tab") setQuiet(false);
      if (
        panel ||
        (event.target as Element)?.closest?.(
          "input,textarea,select,pre,.rich-table-scroll",
        )
      )
        return;
      if (
        ["ArrowLeft", "PageUp", "ArrowRight", "PageDown"].includes(event.key)
      ) {
        event.preventDefault();
        layout.current?.turn(
          event.key === "ArrowLeft" || event.key === "PageUp" ? -1 : 1,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, panel, close]);
  const update = (patch: Partial<BookOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    storeValue(bookKey, JSON.stringify(next));
  };
  const { index, last, scroll } = progress;
  return (
    <>
      <div className={styles.top} data-quiet={quiet}>
        <Button ref={exitButton} onClick={exit}>
          <Icon name="arrow-left" />
          {t("原文")}
        </Button>
        <span>{title}</span>
        <div>
          {toc.length > 0 && (
            <Button
              aria-label={t("目录")}
              aria-expanded={panel === "contents"}
              onClick={() => setPanel(panel === "contents" ? null : "contents")}
            >
              <Icon name="list" />
            </Button>
          )}
          <Button
            aria-label={t("阅读设置")}
            aria-expanded={panel === "settings"}
            className={styles.aa}
            onClick={() => setPanel(panel === "settings" ? null : "settings")}
          >
            Aa
          </Button>
        </div>
      </div>
      <div className={styles.bottom} data-quiet={quiet}>
        <Button
          aria-label={t("上一页")}
          disabled={!index}
          onClick={() => layout.current?.turn(-1)}
        >
          <Icon name="chevron-left" />
        </Button>
        <div>
          {last > 0 && (
            <RangeField
              className={styles.track}
              aria-label={t("阅读进度")}
              max={last}
              value={index}
              onChange={(event) =>
                layout.current?.move(event.currentTarget.valueAsNumber)
              }
            />
          )}
          <span aria-live={scroll ? "off" : "polite"}>
            {scroll
              ? Math.round(last ? (index / last) * 100 : 100) + "%"
              : index + 1 + " / " + (last + 1)}
          </span>
        </div>
        <Button
          aria-label={t("下一页")}
          disabled={index >= last}
          onClick={() => layout.current?.turn(1)}
        >
          <Icon name="chevron" />
        </Button>
      </div>
      {panel && (
        <>
          <Button
            aria-label={t("关闭面板")}
            className={styles.backdrop}
            onClick={() => setPanel(null)}
          />
          <section className={styles.panel}>
            <div>
              <strong>{t(panel === "contents" ? "目录" : "阅读设置")}</strong>
              <Button aria-label={t("关闭")} onClick={() => setPanel(null)}>
                <Icon name="close" />
              </Button>
            </div>
            {panel === "contents" ? (
              toc.map((heading) => (
                <Button
                  className={styles.heading}
                  key={heading.id}
                  onClick={() => {
                    const node = document.getElementById(heading.id);
                    if (node && host.current?.contains(node))
                      layout.current?.jump(node);
                    setPanel(null);
                  }}
                >
                  {heading.text}
                </Button>
              ))
            ) : (
              <Preferences value={options} update={update} />
            )}
          </section>
        </>
      )}
    </>
  );
}

function Preferences({
  value,
  update,
}: {
  value: BookOptions;
  update: (patch: Partial<BookOptions>) => void;
}) {
  const t = useT();
  return (
    <>
      <div>
        {t("纸张")}
        <div className={styles.choices}>
          {(
            [
              ["cream", "米黄"],
              ["white", "素白"],
              ["sage", "浅绿"],
              ["night", "夜间"],
            ] as const
          ).map(([paper, name]) => (
            <Button
              key={paper}
              data-paper={paper}
              aria-label={t(name)}
              title={t(name)}
              aria-pressed={value.paper === paper}
              onClick={() => update({ paper })}
            >
              <span>{value.paper === paper && <Icon name="check" />}</span>
            </Button>
          ))}
        </div>
      </div>
      <div>
        {t("字体")}
        <div className={styles.choices}>
          {(
            [
              ["system", "系统"],
              ["serif", "宋体"],
              ["sans", "黑体"],
            ] as const
          ).map(([font, name]) => (
            <Button
              key={font}
              aria-pressed={value.font === font}
              onClick={() => update({ font })}
            >
              {t(name)}
            </Button>
          ))}
        </div>
      </div>
      {(
        [
          ["size", "字号", 14, 30, 1],
          ["leading", "行间距", 1.4, 2.4, 0.1],
          ["paragraph", "段间距", 0, 2, 0.25],
          ["margin", "页边距", 12, 48, 2],
        ] as const
      ).map(([field, name, min, max, step]) => (
        <label key={field}>
          {t(name)}
          <RangeField
            min={min}
            max={max}
            step={step}
            value={value[field]}
            onChange={(event) =>
              update({ [field]: event.currentTarget.valueAsNumber })
            }
          />
          <output>{value[field]}</output>
        </label>
      ))}
      <div>
        {t("翻页")}
        <div className={styles.choices}>
          {(
            [
              ["slide", "平移"],
              ["instant", "无动画"],
              ["scroll", "滚动"],
            ] as const
          ).map(([mode, name]) => (
            <Button
              key={mode}
              aria-pressed={value.mode === mode}
              onClick={() => update({ mode })}
            >
              {t(name)}
            </Button>
          ))}
        </div>
      </div>
      {value.mode !== "scroll" && (
        <div className={styles.spread}>
          {t("布局")}
          <div className={styles.choices}>
            <Button
              aria-pressed={!value.spread}
              onClick={() => update({ spread: false })}
            >
              {t("单页")}
            </Button>
            <Button
              aria-pressed={value.spread}
              onClick={() => update({ spread: true })}
            >
              {t("双页")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

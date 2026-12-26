"use client";
import { UiText, useT } from "@/core/i18n/provider";

import { useEffect, useRef, useState } from "react";
import {
  sourceSearchQuery,
  sourceSearchShortcut,
  type SourceSearch,
  type SourceSearchMode,
} from "@/core/editor/source-search";
import { Button, TextField } from "./primitives";
import { Icon } from "../icon";
import type { SourceStatus } from "./code-editor";
import styles from "./source-search-panel.module.css";

export function useSourceSearch() {
  const [request, setRequest] = useState<{ mode: SourceSearchMode } | null>(
    null,
  );
  const [query, setQuery] = useState<SourceSearch>({
    search: "",
    replace: "",
    caseSensitive: false,
    regexp: false,
  });
  return {
    request,
    query,
    setQuery,
    open: (mode: SourceSearchMode) => setRequest({ mode }),
    close: () => setRequest(null),
  };
}

export type SourceSearchControls = ReturnType<typeof useSourceSearch>;

export function SourceSearchPanel({
  id,
  label,
  disabled,
  search,
  status,
  onClose,
  onFind,
  onReplace,
}: {
  id: string;
  label: string;
  disabled: boolean;
  search: SourceSearchControls;
  status: SourceStatus;
  onClose: () => void;
  onFind: (direction: -1 | 1) => void;
  onReplace: (all?: boolean) => void;
}) {
  const t = useT();
  const { request, query, setQuery } = search;
  const open = Boolean(request);
  const replacing = request?.mode === "replace";
  const invalid =
    query.regexp && Boolean(query.search) && !sourceSearchQuery(query).valid;
  const canFind = !invalid && Boolean(status.matches);
  const searchField = useRef<HTMLInputElement>(null);
  const replaceField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!request) return;
    const field =
      request.mode === "replace" && searchField.current?.value
        ? replaceField.current
        : searchField.current;
    const frame = requestAnimationFrame(() => {
      field?.focus();
      field?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [request]);
  return (
    <div
      className={styles.searchReveal}
      data-open={open}
      aria-hidden={!open}
      inert={!open}
      data-editor-local-control
    >
      <div>
        <div
          id={id + "-search"}
          className={styles.searchPanel}
          role="group"
          aria-label={t("查找与替换")}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            const mode = sourceSearchShortcut(event.nativeEvent);
            if (mode || event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (mode) search.open(mode);
              else onClose();
            } else if (
              event.key === "Enter" &&
              (event.target === searchField.current ||
                event.target === replaceField.current)
            ) {
              event.preventDefault();
              if (!canFind) return;
              if (event.target === replaceField.current) {
                if (!disabled) onReplace();
              } else onFind(event.shiftKey ? -1 : 1);
            }
          }}
        >
          <div className={styles.searchRow}>
            <TextField
              ref={searchField}
              aria-label={label + " " + t("查找文本")}
              aria-invalid={invalid || undefined}
              aria-describedby={id + "-match-count"}
              placeholder={t("查找文本")}
              value={query.search}
              onChange={(event) =>
                setQuery({ ...query, search: event.target.value })
              }
            />
            <Button
              className={styles.tool}
              title={t("区分大小写")}
              aria-label={t("区分大小写")}
              aria-pressed={query.caseSensitive}
              onClick={() =>
                setQuery({ ...query, caseSensitive: !query.caseSensitive })
              }
            >
              <span className={styles.case}>Aa</span>
            </Button>
            <Button
              className={styles.tool}
              title={t("正则表达式")}
              aria-label={t("正则表达式")}
              aria-pressed={query.regexp}
              onClick={() => setQuery({ ...query, regexp: !query.regexp })}
            >
              <span className={styles.case}>.*</span>
            </Button>
            <Button
              className={styles.tool}
              title={t("上一个匹配")}
              aria-label={t("上一个匹配")}
              disabled={!canFind}
              onClick={() => onFind(-1)}
            >
              <Icon name="up" />
            </Button>
            <Button
              className={styles.tool}
              title={t("下一个匹配")}
              aria-label={t("下一个匹配")}
              disabled={!canFind}
              onClick={() => onFind(1)}
            >
              <Icon name="down" />
            </Button>
            <Button
              className={styles.searchAction}
              aria-expanded={replacing}
              aria-controls={replacing ? id + "-replace" : undefined}
              onClick={() => search.open(replacing ? "find" : "replace")}
            >
              <UiText text={replacing ? "隐藏替换" : "显示替换"} />
            </Button>
            <Button
              className={styles.tool}
              title={t("关闭查找")}
              data-close-search
              aria-label={t("关闭查找")}
              onClick={onClose}
            >
              <Icon name="close" />
            </Button>
          </div>
          {replacing && (
            <div id={id + "-replace"} className={styles.searchRow}>
              <TextField
                ref={replaceField}
                aria-label={label + " " + t("替换文本")}
                placeholder={t("替换为")}
                title={
                  query.regexp ? t("使用 $1、$2 等引用捕获组。") : undefined
                }
                value={query.replace}
                onChange={(event) =>
                  setQuery({ ...query, replace: event.target.value })
                }
              />
              <Button
                className={styles.searchAction}
                disabled={disabled || !canFind}
                onClick={() => onReplace()}
              >
                <UiText text="替换" />
              </Button>
              <Button
                className={styles.searchAction}
                disabled={disabled || !canFind}
                onClick={() => onReplace(true)}
              >
                <UiText text="替换全部" />
              </Button>
            </div>
          )}
          <span
            id={id + "-match-count"}
            className={styles.matchCount}
            data-invalid={invalid}
            role="status"
          >
            {invalid ? (
              <UiText text="正则表达式无效" />
            ) : query.search ? (
              status.matches ? (
                t(
                  status.currentMatch
                    ? "第 {current} 项 · {total} 个匹配"
                    : "{total} 个匹配",
                  {
                    current: status.currentMatch,
                    total: status.matches + (status.limited ? "+" : ""),
                  },
                )
              ) : (
                <UiText text="未找到匹配内容" />
              )
            ) : (
              <UiText text="在当前区块中查找 · Enter 下一项，Shift+Enter 上一项" />
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

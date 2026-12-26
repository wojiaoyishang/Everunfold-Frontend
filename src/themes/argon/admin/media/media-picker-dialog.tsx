"use client";
import { UiText, useT } from "@/core/i18n/provider";

import { useId, useState, useSyncExternalStore } from "react";
import type { MediaItem } from "@/core/contracts/settings";
import type { MediaPickerKind } from "@/core/media/media-library";
import { Modal } from "../../components/ui/modal";
import { Button } from "../../components/ui/primitives";
import { Icon } from "../../components/icon";
import { MediaBrowser } from "./media-browser";
import { MediaPickerInspector } from "./media-picker-inspector";
import { mediaReferenceId } from "@/core/media/references";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import styles from "./media-picker.module.css";

const compactQuery = "(max-width: 640px)";
function subscribeLayout(changed: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

type MediaPickerProps = {
  title?: string;
  kind?: MediaPickerKind;
  confirmLabel?: string;
  onClose: () => void;
} & (
  | { multiple?: false; value?: string; onPick: (item: MediaItem) => void }
  | {
      multiple: true;
      maxSelection?: number;
      excludedIds?: readonly string[];
      onPick: (items: MediaItem[]) => void;
    }
);

function pinReferences(values: readonly unknown[]) {
  const ids = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const id = mediaReferenceId(value).toLowerCase();
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
      ids.add(`media:${id}`);
    if (ids.size === 60) break;
  }
  return [...ids];
}

/** All media callers stage a choice in the same full-window picker before confirming. */
export function MediaPickerDialog(props: MediaPickerProps) {
  const {
    title = "选择媒体",
    kind = "all",
    confirmLabel = props.multiple ? "添加所选媒体" : "使用此文件",
    onClose,
  } = props;
  const id = useId();
  const t = useT();
  const account = useAdminAccount();
  const { baseUrl } = useAdminRequest();
  const recentKey = `everunfold.media-picker:${baseUrl}:${account.id}:${kind}:${Boolean(props.multiple)}`;
  const [pinnedIds] = useState(() => {
    const current = pinReferences(
      props.multiple ? (props.excludedIds ?? []) : [props.value],
    );
    if (current.length) return current;
    try {
      const previous = JSON.parse(localStorage.getItem(recentKey) ?? "null");
      return Array.isArray(previous) ? pinReferences(previous) : [];
    } catch {
      return [];
    }
  });
  const [tab, setTab] = useState<"upload" | "library">("library");
  const [selected, setSelected] = useState<MediaItem[]>([]);
  const [previewId, setPreviewId] = useState<string>();
  const [inspecting, setInspecting] = useState(false);
  const compact = useSyncExternalStore(
    subscribeLayout,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );
  const [confirmed, setConfirmed] = useState(false);
  const [closing, setClosing] = useState(false);
  const current =
    selected.find((item) => item.id === previewId) ?? selected.at(-1);
  const maxSelection = props.multiple ? props.maxSelection : undefined;
  const excludedIds = new Set(
    props.multiple ? props.excludedIds?.map(mediaReferenceId) : undefined,
  );
  const full = maxSelection !== undefined && selected.length >= maxSelection;
  const pick = (item: MediaItem) => {
    setPreviewId(item.id);
    if (selected.length === 1 && selected[0].id === item.id)
      setInspecting(false);
    if (!props.multiple) {
      setSelected([item]);
      return;
    }
    if (excludedIds.has(mediaReferenceId(item.id))) return;
    setSelected((items) => {
      if (items.some(({ id }) => id === item.id))
        return items.filter(({ id }) => id !== item.id);
      if (maxSelection !== undefined && items.length >= maxSelection)
        return items;
      return [...items, item];
    });
  };
  return (
    <Modal
      title={title}
      className={styles.dialog}
      closeLabel="关闭媒体选择器"
      closing={closing}
      onClose={() => setClosing(true)}
      onExited={() => {
        if (confirmed && current) {
          try {
            localStorage.setItem(
              recentKey,
              JSON.stringify(pinReferences(selected.map((item) => item.id))),
            );
          } catch {
            /* Optional browser preference. */
          }
          if (props.multiple) props.onPick(selected);
          else props.onPick(current);
        }
        onClose();
      }}
    >
      <div className={styles.content} inert={closing}>
        <div className={styles.tabs} role="tablist" aria-label="媒体来源">
          {(["upload", "library"] as const).map((key, index) => (
            <Button
              key={key}
              id={`${id}-${key}`}
              role="tab"
              aria-selected={tab === key}
              aria-controls={`${id}-panel`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => {
                setInspecting(false);
                setTab(key);
              }}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? 1
                      : 1 - index;
                setInspecting(false);
                setTab(next ? "library" : "upload");
                event.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  [next]?.focus();
              }}
            >
              {key === "upload" ? (
                <UiText text="上传文件" />
              ) : (
                <UiText text="媒体库" />
              )}
            </Button>
          ))}
        </div>
        <div
          id={`${id}-panel`}
          className={styles.workspace}
          role="tabpanel"
          aria-labelledby={`${id}-${tab}`}
          data-inspecting={Boolean(current && inspecting)}
        >
          <div className={styles.files}>
            <MediaBrowser
              kind={kind}
              value={props.multiple ? undefined : (current?.id ?? props.value)}
              pinnedIds={pinnedIds}
              selection={
                props.multiple
                  ? {
                      selectedIds: new Map(
                        selected.map(({ id }, index) => [id, index + 1]),
                      ),
                      excludedIds,
                      full,
                    }
                  : undefined
              }
              pickerTab={tab}
              onSelect={pick}
            />
          </div>
          <aside
            id={id + "-details"}
            className={styles.inspector}
            aria-label="所选附件资料"
          >
            {current ? (
              <>
                {props.multiple && (
                  <section
                    className={styles.selectedFiles}
                    aria-labelledby={id + "-selected"}
                  >
                    <h3 id={id + "-selected"}>
                      <UiText text="所选文件" />
                    </h3>
                    <ol>
                      {selected.map((item, index) => (
                        <li key={item.id}>
                          <Button
                            className={styles.selectedName}
                            aria-pressed={current.id === item.id}
                            title={item.title || item.label}
                            onClick={() => setPreviewId(item.id)}
                          >
                            <span>
                              {index + 1}. {item.title || item.label}
                            </span>
                          </Button>
                          {selected.length > 1 &&
                            ([-1, 1] as const).map((direction) => (
                              <Button
                                key={direction}
                                className="admin-icon-button"
                                aria-label={t(
                                  direction < 0 ? "上移 {name}" : "下移 {name}",
                                  { name: item.title || item.label },
                                )}
                                disabled={
                                  index + direction < 0 ||
                                  index + direction >= selected.length
                                }
                                onClick={() => {
                                  const ordered = selected.slice();
                                  ordered.splice(index, 1);
                                  ordered.splice(index + direction, 0, item);
                                  setSelected(ordered);
                                  setPreviewId(item.id);
                                }}
                              >
                                <Icon
                                  name={
                                    direction < 0
                                      ? "chevron-up"
                                      : "chevron-down"
                                  }
                                />
                              </Button>
                            ))}
                          <Button
                            className="admin-icon-button"
                            aria-label={t("取消选择 {name}", {
                              name: item.title || item.label,
                            })}
                            onClick={(event) => {
                              const row = event.currentTarget.closest("li");
                              const next =
                                row?.nextElementSibling ??
                                row?.previousElementSibling;
                              const fallback = event.currentTarget
                                .closest("dialog")
                                ?.querySelector<HTMLElement>(
                                  '[role="tab"][aria-selected="true"]',
                                );
                              (
                                next?.querySelector<HTMLElement>(
                                  "button:not(:disabled)",
                                ) ?? fallback
                              )?.focus();
                              pick(item);
                            }}
                          >
                            <Icon name="close" />
                          </Button>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                {(!compact || inspecting) && (
                  <MediaPickerInspector key={current.id} item={current} />
                )}
              </>
            ) : (
              <div className={styles.empty}>
                <Icon name="image" />
                <span>
                  <UiText text="选择文件后查看资料" />
                </span>
              </div>
            )}
          </aside>
        </div>
        <footer className={styles.footer}>
          <div className={styles.selection} role="status">
            <Icon name={current ? "check" : "image"} />
            <span>
              {maxSelection !== undefined ? (
                <UiText
                  text="已选择 {count} / {limit} 个文件"
                  values={{ count: selected.length, limit: maxSelection }}
                />
              ) : props.multiple && current ? (
                <UiText
                  text="已选择 {count} 个文件"
                  values={{ count: selected.length }}
                />
              ) : current ? (
                t("已选择：{name}", { name: current.title || current.label })
              ) : (
                <UiText text="尚未选择文件" />
              )}
            </span>
          </div>
          {current && (
            <Button
              className={styles.inspectToggle}
              aria-expanded={inspecting}
              aria-controls={id + "-details"}
              onClick={() => setInspecting(!inspecting)}
            >
              <UiText
                text={
                  inspecting
                    ? "返回选择"
                    : props.multiple
                      ? "查看与排序"
                      : "附件资料"
                }
              />
            </Button>
          )}
          <div>
            <Button className="admin-button" onClick={() => setClosing(true)}>
              <UiText text="取消" />
            </Button>
            <Button
              className="admin-button admin-button-primary"
              disabled={!current}
              onClick={() => {
                setConfirmed(true);
                setClosing(true);
              }}
            >
              <UiText text={confirmLabel} values={{ count: selected.length }} />
            </Button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}

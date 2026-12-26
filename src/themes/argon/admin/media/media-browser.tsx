"use client";
import {
  LibraryFeedback,
  LibraryPagination,
} from "../components/asset-library-controls";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { FileDropZone } from "../../components/ui/file-drop-zone";
import { UiText } from "@/core/i18n/provider";

import { useEffect, useState } from "react";
import {
  isPdfMedia,
  useMediaLibrary,
  type MediaPickerKind,
} from "@/core/media/media-library";
import type { MediaItem } from "@/core/contracts/settings";
import { Button, TextField } from "../../components/ui/primitives";
import { UploadQueueView } from "../../components/ui/upload-queue";
import { FilePicker } from "../../components/ui/file-picker";
import { Select } from "../../components/ui/select";
import { Icon } from "../../components/icon";
import { MediaPreview } from "./media-preview";
import { MediaDetailsDialog } from "./media-details";
import { MediaUploadArea, MediaUploadHint } from "./media-upload-area";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { formatBytes } from "@/core/media/image-editor";
import { mediaReferenceId } from "@/core/media/references";
import type { UploadSelectionState } from "../../components/ui/upload-queue";
import styles from "./media-picker.module.css";

function libraryPreferences(key: string, kind: MediaPickerKind) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (value)
      return {
        view: value.view === "list" ? ("list" as const) : ("grid" as const),
        filter:
          kind === "all" && ["image", "video", "file"].includes(value.filter)
            ? (value.filter as MediaPickerKind)
            : kind,
        query: typeof value.query === "string" ? value.query.slice(0, 256) : "",
        page:
          Number.isSafeInteger(value.page) &&
          value.page > 0 &&
          value.page < 100000
            ? (value.page as number)
            : 1,
      };
  } catch {
    /* The browser may not allow session storage. */
  }
  return { view: "grid" as const, filter: kind, query: "", page: 1 };
}

export function MediaBrowser({
  kind = "all",
  value,
  pinnedIds,
  onSelect,
  pickerTab,
  selection,
}: {
  kind?: MediaPickerKind;
  value?: string;
  pinnedIds?: readonly string[];
  onSelect?: (item: MediaItem) => void;
  pickerTab?: "upload" | "library";
  selection?: {
    selectedIds: ReadonlyMap<string, number>;
    excludedIds: ReadonlySet<string>;
    full: boolean;
  };
}) {
  const account = useAdminAccount();
  const { baseUrl } = useAdminRequest();
  const key =
    "everunfold.media-browser:" +
    JSON.stringify([baseUrl, account.id, kind, Boolean(pickerTab)]);
  const [initial] = useState(() => libraryPreferences(key, kind));
  const [view, setView] = useState<"grid" | "list">(initial.view);
  const gridClass = `admin-media-grid${view === "list" ? " admin-media-list" : ""}`;
  const [filter, setFilter] = useState(initial.filter);
  const [trash, setTrash] = useState(false);
  const canUpload = can(account, "media:upload");
  const requestKind = pickerTab === "upload" ? kind : filter;
  const library = useMediaLibrary(filter, trash, pinnedIds, initial);
  const { query, page } = library;
  useEffect(() => {
    if (trash) return;
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ view, filter, query, page }),
      );
    } catch {}
  }, [key, view, filter, query, page, trash]);
  const upload = (files: File[]) => library.queue.add(files, requestKind);
  const uploads = library.uploads.filter(({ context, result }) => {
    if (trash) return false;
    if (kind === "all") return true;
    if (result)
      return kind === "pdf" ? isPdfMedia(result) : result.kind === kind;
    return context?.split(":")[0] === kind;
  });
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const pick = (item: MediaItem) => {
    if (kind === "pdf" && !isPdfMedia(item)) return;
    if (onSelect) onSelect(item);
    else setSelected(item);
  };
  const selectionState = (item: MediaItem): UploadSelectionState => {
    if (selection?.selectedIds.has(item.id)) return "selected";
    if (selection?.excludedIds.has(mediaReferenceId(item.id)))
      return "excluded";
    if (selection?.full) return "limit";
  };
  const items = library.items.filter((item) =>
    filter === "pdf"
      ? isPdfMedia(item)
      : filter === "all" || item.kind === filter,
  );
  const accept =
    requestKind === "pdf"
      ? ".pdf,application/pdf"
      : requestKind === "video"
        ? ".mp4,.webm,video/mp4,video/webm"
        : requestKind === "image"
          ? ".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
          : "";
  return (
    <FileDropZone
      className="admin-media-browser"
      onFiles={upload}
      disabled={!canUpload || trash}
    >
      {pickerTab === "upload" ? (
        canUpload ? (
          <MediaUploadArea
            accept={accept}
            limits={library.limits}
            onFiles={upload}
          />
        ) : (
          <p>
            <UiText text="当前账号没有上传媒体的权限。" />
          </p>
        )
      ) : (
        <div className="admin-library-toolbar">
          {pickerTab && kind === "all" && (
            <Select
              programOptions
              name="media-picker-kind"
              label="按类型筛选"
              value={filter}
              options={[
                { value: "all", label: "所有媒体" },
                { value: "image", label: "图片" },
                { value: "video", label: "视频" },
                { value: "file", label: "文件" },
              ]}
              onValueChange={(value) => {
                setFilter(value as typeof filter);
                library.setPage(1);
              }}
            />
          )}
          <TextField
            type="search"
            aria-label="搜索媒体"
            placeholder="搜索标题或文件名…"
            value={library.query}
            onChange={(e) => library.setQuery(e.target.value)}
          />
          {!pickerTab && canUpload && (
            <div className="admin-upload-actions">
              <FilePicker accept={accept} label="上传文件" onFiles={upload} />
              <MediaUploadHint limits={library.limits} />
            </div>
          )}
        </div>
      )}
      {kind === "all" && !pickerTab && (
        <div className="admin-library-tabs" aria-label="媒体类型">
          {(
            [
              ["all", "全部"],
              ["image", "图片"],
              ["video", "视频"],
              ["file", "文件"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              aria-pressed={!trash && filter === key}
              onClick={() => {
                setTrash(false);
                setFilter(key);
                library.setPage(1);
              }}
            >
              {label}
            </Button>
          ))}
          {!onSelect && (
            <Button
              aria-pressed={trash}
              onClick={() => {
                setTrash(true);
                setFilter("all");
                library.setPage(1);
              }}
            >
              <UiText text="回收站" />
            </Button>
          )}
        </div>
      )}
      <LibraryFeedback error={library.error} onRetry={library.refresh} />
      <UploadQueueView
        items={uploads}
        queue={library.queue}
        onClear={() => library.queue.clearFinished(uploads.map(({ id }) => id))}
        onSelect={onSelect ? pick : undefined}
        selectionState={selection ? selectionState : undefined}
      />

      {pickerTab !== "upload" && (
        <>
          <div className="admin-media-library-summary">
            <span>
              {(items.length > 0 || (!library.loading && !library.error)) && (
                <UiText
                  text="共 {count} 个文件"
                  values={{ count: library.total }}
                />
              )}
            </span>
            <div aria-label="媒体展示方式">
              <Button
                className="admin-icon-button"
                aria-label="网格视图"
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
              >
                <Icon name="grid" />
              </Button>
              <Button
                className="admin-icon-button"
                aria-label="列表视图"
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <Icon name="list" />
              </Button>
            </div>
          </div>
          {!items.length && library.loading && !library.error ? (
            <LoadingSkeleton
              label="正在读取媒体…"
              variant="list"
              className={gridClass}
            >
              {Array.from({ length: view === "list" ? 4 : 6 }, (_, index) => (
                <div className="admin-media-tile" key={index}>
                  <div className="admin-media-preview">
                    <SkeletonShape
                      kind="block"
                      className={styles.previewFill}
                    />
                  </div>
                  <span className="admin-media-tile-title">
                    <SkeletonShape kind="line" className={styles.fileTitle} />
                  </span>
                  <span className="admin-media-tile-meta">
                    <SkeletonShape kind="line" className={styles.fileSize} />
                  </span>
                </div>
              ))}
            </LoadingSkeleton>
          ) : (
            <div className={gridClass} aria-busy={library.loading}>
              {items.map((item) => {
                const state = selectionState(item);
                const pressed = selection
                  ? state === "selected"
                  : mediaReferenceId(value ?? selected?.id ?? "") ===
                    mediaReferenceId(item.id);
                return (
                  <Button
                    key={item.id}
                    className="admin-media-tile"
                    aria-label={`${onSelect ? "选择媒体" : "查看附件"} ${item.title || item.label}`}
                    aria-pressed={pressed}
                    disabled={state === "excluded" || state === "limit"}
                    aria-description={
                      state === "excluded" ? "已添加" : undefined
                    }
                    onClick={() => pick(item)}
                  >
                    <MediaPreview
                      key={item.url}
                      url={item.url}
                      kind={item.kind}
                      label={item.label}
                      deleted={item.deleted}
                    />
                    <span
                      className="admin-media-tile-title"
                      title={item.title || item.label}
                    >
                      {item.title || item.label}
                    </span>
                    <span className="admin-media-tile-meta">
                      {item.deleted ? (
                        item.purge_pending ? (
                          <UiText text="待清理" />
                        ) : (
                          <UiText text="已删除" />
                        )
                      ) : item.kind === "image" ? (
                        <UiText text="图片" />
                      ) : item.kind === "video" ? (
                        <UiText text="视频" />
                      ) : kind === "pdf" ? (
                        "PDF"
                      ) : (
                        <UiText text="文件" />
                      )}{" "}
                      · {formatBytes(item.size)}
                    </span>
                    {state === "excluded" ? (
                      <span className={styles.alreadyAdded} aria-hidden="true">
                        <UiText text="已添加" />
                      </span>
                    ) : selection ? (
                      <span className={styles.selectionMark} aria-hidden="true">
                        {selection.selectedIds.get(item.id)}
                      </span>
                    ) : (
                      pressed && (
                        <Icon name="check" className="admin-media-selected" />
                      )
                    )}
                  </Button>
                );
              })}
            </div>
          )}
          {!items.length && !library.error && !library.loading && (
            <p className="admin-library-empty">
              <UiText
                text={
                  library.query
                    ? "没有匹配的文件"
                    : trash
                      ? "回收站是空的"
                      : "还没有这类文件"
                }
              />
            </p>
          )}
          <LibraryPagination library={library} />
        </>
      )}
      {selected && !onSelect && (
        <MediaDetailsDialog
          key={selected.id}
          item={selected}
          previous={
            items[items.findIndex((item) => item.id === selected.id) - 1]
          }
          next={
            items.findIndex((item) => item.id === selected.id) >= 0
              ? items[items.findIndex((item) => item.id === selected.id) + 1]
              : undefined
          }
          onRemoved={() => {
            library.queue.clearFinished(
              uploads
                .filter(({ result }) => result?.id === selected.id)
                .map(({ id }) => id),
            );
            setSelected(null);
            library.refresh();
          }}
          onClose={() => setSelected(null)}
          onNavigate={setSelected}
          onChanged={(item, created) => {
            if (created) setSelected(item);
            library.refresh();
          }}
        />
      )}
    </FileDropZone>
  );
}

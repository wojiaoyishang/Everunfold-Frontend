"use client";
import { UiText, useT } from "@/core/i18n/provider";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { useDragItem } from "../../components/ui/drag-and-drop";
import { Icon } from "../../components/icon";
import { blockEditors } from "./plugins/registry";
import { useBlockComposer } from "./block-composer";
import styles from "./block-composer.module.css";
import { EditorInspector } from "../components/editor-inspector";
import type { IconName } from "../../components/icon";

const libraryChoices = [
  ...blockEditors.entries.map((plugin) => ({
    id: plugin.id,
    label: plugin.label,
    description: plugin.description,
    format: plugin.format,
    icon: (plugin.format === "html" ? "code" : "book") as IconName,
  })),
  {
    id: "video",
    label: "视频",
    description: "媒体库、Bilibili 或 YouTube",
    format: "html" as const,
    preset: "video" as const,
    icon: "video" as const,
  },
  {
    id: "pdf",
    label: "PDF",
    description: "将媒体库中的 PDF 嵌入正文。",
    format: "html" as const,
    preset: "pdf" as const,
    icon: "file" as const,
  },
];

export function BlockLibrary({
  compact = false,
  quiet = false,
  onInsert,
  before,
}: {
  compact?: boolean;
  quiet?: boolean;
  onInsert?: () => void;
  before?: string | null;
}) {
  const host = useBlockComposer();
  const insertionBefore = before === undefined ? host.anchor : before;
  const target =
    insertionBefore === null
      ? host.body.length
      : host.body.findIndex((b) => b.id === insertionBefore);
  return (
    <div className={styles.library}>
      {(!quiet || target < 0) && (
        <div className={styles.libraryHeading}>
          <strong>
            <UiText text="区块库" />
          </strong>
          <span>
            {target < 0 ? (
              <UiText text="请重新选择位置" />
            ) : (
              `插入到${insertionBefore === null ? "末尾" : `第 ${target + 1} 块之前`}`
            )}
          </span>
        </div>
      )}
      <div className={styles.cards}>
        {libraryChoices.map((plugin) => (
          <LibraryCard
            key={plugin.id}
            plugin={plugin}
            compact={compact}
            quiet={quiet}
            onInsert={onInsert}
            before={insertionBefore}
          />
        ))}
      </div>
      {!compact && !quiet && (
        <p className={styles.libraryHelp}>
          <UiText text="拖到正文插入线，或点击添加。" />
        </p>
      )}
    </div>
  );
}
type LibraryCardProps = {
  plugin: (typeof libraryChoices)[number];
  compact: boolean;
  quiet?: boolean;
  onInsert?: () => void;
  before: string | null;
};
function LibraryCard({ compact, ...props }: LibraryCardProps) {
  return compact ? (
    <LibraryChoice {...props} />
  ) : (
    <DraggableLibraryCard {...props} />
  );
}
function DraggableLibraryCard(props: Omit<LibraryCardProps, "compact">) {
  const host = useBlockComposer();
  const drag = useDragItem(
    { id: props.plugin.id, kind: "palette", label: props.plugin.label },
    host.disabled || host.body.length >= 128,
  );
  return <LibraryChoice {...props} drag={drag} />;
}
/** Popup choices never register duplicate draggable IDs or start a drag. */
function LibraryChoice({
  plugin,
  before,
  onInsert,
  drag,
  quiet,
}: Omit<LibraryCardProps, "compact"> & {
  drag?: ReturnType<typeof useDragItem>;
}) {
  const host = useBlockComposer();
  const t = useT();
  const preset = "preset" in plugin ? plugin.preset : undefined;
  return (
    <Button
      {...drag?.handle}
      ref={(node) => {
        drag?.ref(node);
        if (typeof drag?.handle.ref === "function") drag.handle.ref(node);
      }}
      className={styles.libraryCard}
      disabled={host.disabled || host.body.length >= 128}
      aria-label={
        preset === "video"
          ? t("添加视频区块")
          : preset === "pdf"
            ? t("添加 PDF 区块")
            : `添加 ${plugin.label} 区块`
      }
      data-dragging={drag?.dragging}
      onClick={() => {
        if (preset) {
          onInsert?.();
          host.configureMedia(preset, before);
        } else if (host.insert(plugin.format, before)) onInsert?.();
      }}
      onKeyDown={(event) => {
        if (event.code !== "Enter") drag?.handle.onKeyDown?.(event);
      }}
    >
      <span className={styles.cardIcon}>
        <Icon name={plugin.icon} />
      </span>
      <strong>
        <UiText text={plugin.label} />
      </strong>
      {!quiet && (
        <small>
          <UiText text={plugin.description ?? ""} />
        </small>
      )}
      <Icon name="plus" />
    </Button>
  );
}
export function ComposerSidebar({
  children,
  settingsOnly = false,
  embedded = false,
}: {
  children: ReactNode;
  settingsOnly?: boolean;
  embedded?: boolean;
}) {
  const host = useBlockComposer(),
    id = useId();
  const narrow = useSyncExternalStore(
    subscribeViewport,
    () => matchMedia("(max-width: 800px)").matches,
    () => false,
  );
  const tabValue = settingsOnly && narrow ? "settings" : host.tab;
  if (embedded) return <div data-live-part="settings">{children}</div>;
  return (
    <EditorInspector
      className={styles.inspector}
      label="区块与内容设置"
      data-composer-sidebar
      data-settings-only={settingsOnly}
      header={
        <div
          className={styles.inspectorTabs}
          role="tablist"
          aria-label="编辑侧栏"
        >
          {(["blocks", "settings"] as const).map((tab) => (
            <Button
              key={tab}
              role="tab"
              id={`${id}-${tab}-tab`}
              aria-selected={tabValue === tab}
              aria-controls={`${id}-${tab}`}
              tabIndex={tabValue === tab ? 0 : -1}
              onClick={() => host.setTab(tab)}
              onKeyDown={(e) => {
                if (
                  ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                ) {
                  e.preventDefault();
                  const destination =
                    e.key === "Home"
                      ? "blocks"
                      : e.key === "End"
                        ? "settings"
                        : tab === "blocks"
                          ? "settings"
                          : "blocks";
                  host.setTab(destination);
                  const next =
                    e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                      `button[id="${id}-${destination}-tab"]`,
                    );
                  next?.focus();
                }
              }}
            >
              {tab === "blocks" ? (
                <>
                  <Icon name="grid" />
                  <UiText text="区块" />
                </>
              ) : (
                <>
                  <Icon name="settings" />
                  <UiText text="内容设置" />
                </>
              )}
            </Button>
          ))}
        </div>
      }
    >
      <div className={styles.inspectorViews}>
        <div
          className={styles.inspectorView}
          id={`${id}-blocks`}
          role="tabpanel"
          aria-labelledby={`${id}-blocks-tab`}
          data-active={tabValue === "blocks"}
          inert={tabValue !== "blocks"}
        >
          <BlockLibrary />
        </div>
        <div
          className={styles.inspectorView}
          id={`${id}-settings`}
          role="tabpanel"
          aria-labelledby={`${id}-settings-tab`}
          data-active={tabValue === "settings"}
          inert={tabValue !== "settings"}
        >
          {children}
        </div>
      </div>
    </EditorInspector>
  );
}
function subscribeViewport(changed: () => void) {
  const media = matchMedia("(max-width: 800px)");
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}
export function BlockLibraryPicker({
  before = null,
  label = "添加区块",
  className,
}: {
  before?: string | null;
  label?: string;
  className?: string;
}) {
  const host = useBlockComposer();
  return (
    <span className={className} onClickCapture={() => host.choose(before)}>
      <ActionPopover
        label={label}
        disabled={host.disabled || host.body.length >= 128}
        className={styles.openLibrary}
        panelClassName={styles.libraryPickerPanel}
        triggerContent={
          <>
            <Icon name="plus" />
            {label === "在此处插入区块" ? null : <UiText text={label} />}
          </>
        }
      >
        {(close) => <BlockLibrary compact before={before} onInsert={close} />}
      </ActionPopover>
    </span>
  );
}

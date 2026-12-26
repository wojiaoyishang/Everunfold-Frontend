"use client";
import { UiText } from "@/core/i18n/provider";

import { useRef, useState, type ReactNode } from "react";
import type { DraftBlock, MediaURL } from "@/core/contracts/content-admin";
import { parsePdfShortcode, type PdfEmbed } from "@/core/pdf/shortcode";
import type { VideoOptions } from "@/core/video/player";
import { standaloneVideo } from "@/core/video/shortcode";
import {
  useDragItem,
  useDropPosition,
  useReorderMotion,
} from "../../components/ui/drag-and-drop";
import { BlockHeader, type BlockSettings } from "./block-header";
import { BlockWritingNav, WritingAdd } from "./block-writing-nav";
import { MobileWriting } from "./writing-toolbar";
import { BlockLibraryPicker } from "./block-library";
import { useBlockComposer } from "./block-composer";
import { PdfBlockPreview } from "./pdf-editor";
import styles from "./block-composer.module.css";
import workspace from "./editor-workspace.module.css";

export function BlockPosition({
  before = null,
  end = false,
}: {
  before?: string | null;
  end?: boolean;
}) {
  const host = useBlockComposer(),
    { setNodeRef, active, over, source } = useDropPosition(
      before,
      host.disabled,
    );
  return (
    <div
      ref={setNodeRef}
      className={styles.position}
      data-end={end}
      data-drag-active={active}
      data-over={over}
    >
      <span className={styles.dropLine} aria-hidden="true">
        <span>
          {source?.kind === "palette" ? (
            <UiText text="添加区块" />
          ) : (
            <UiText text="移到这里" />
          )}
        </span>
      </span>
      <BlockLibraryPicker
        before={before}
        label={end ? "添加区块" : "在此处插入区块"}
        className={styles.positionPicker}
      />
    </div>
  );
}
export function BlockFrame({
  block,
  index,
  children,
  onFormat,
  onDelete,
  disabled = false,
  formatDisabled,
  media,
  onVideoSettings,
  onPdfSettings,
}: {
  block: DraftBlock;
  index: number;
  children: (
    controls: HTMLElement | null,
    toolbar: HTMLElement | null,
  ) => ReactNode;
  formatDisabled: boolean;
  media?: Record<string, MediaURL>;
  onFormat: (format: "markdown" | "html") => void;
  onDelete: () => void;
  onVideoSettings?: (options: VideoOptions) => void;
  onPdfSettings?: (embed: PdfEmbed) => void;
  disabled?: boolean;
}) {
  const [controls, setControls] = useState<HTMLDivElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [historyTarget, setHistoryTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [statusTarget, setStatusTarget] = useState<HTMLDivElement | null>(null);
  const host = useBlockComposer(),
    node = useRef<HTMLElement | null>(null);
  const focused = host.writing?.id === block.id;
  const pdf = onPdfSettings ? parsePdfShortcode(block.content) : null;
  const mobile = focused && host.writing?.narrow && !pdf ? host.writing : null;
  const video =
    !pdf &&
    onVideoSettings &&
    standaloneVideo(block.content, block.type !== "html");
  const settings: BlockSettings | undefined =
    pdf && onPdfSettings
      ? { kind: "pdf", open: () => onPdfSettings(pdf) }
      : video && onVideoSettings
        ? { kind: "video", open: () => onVideoSettings(video) }
        : undefined;
  const drag = useDragItem(
    {
      kind: "block",
      id: block.id,
      label: pdf
        ? "PDF"
        : video
          ? "视频"
          : block.type === "html"
            ? "HTML"
            : "Markdown",
    },
    host.disabled || disabled || Boolean(host.writing?.id),
  );
  useReorderMotion(node, host.body.map((b) => b.id).join("|"));
  return (
    <>
      {!host.writing?.id && <BlockPosition before={block.id} />}
      <section
        ref={(el) => {
          node.current = el;
          drag.ref(el);
        }}
        className={`${workspace.block} ${styles.frame}`}
        data-dragging={drag.dragging}
        data-arrived={host.moved === block.id}
        data-block-id={block.id}
        data-writing-block={focused || undefined}
        tabIndex={focused ? -1 : undefined}
        data-writing-lines={(focused && host.writing?.lines) || undefined}
        hidden={Boolean(host.writing?.id && !focused)}
        aria-label={`正文块 ${index + 1}`}
      >
        <div className={styles.toolbar} data-editor-block-toolbar>
          {focused && (
            <BlockWritingNav
              index={index}
              historyRef={setHistoryTarget}
              hasDock={!!mobile}
            />
          )}
          <BlockHeader
            focused={focused}
            onWrite={host.writing && (() => host.writing?.select(block.id))}
            controlsRef={setControls}
            formatDisabled={formatDisabled || Boolean(pdf)}
            block={block}
            index={index}
            total={host.body.length}
            disabled={host.disabled || disabled}
            handle={drag.handle}
            onFormat={onFormat}
            onDelete={onDelete}
            settings={settings}
            settingsRef={
              pdf
                ? (button) => {
                    if (button && host.consumeFocus(block.id)) {
                      requestAnimationFrame(() => button.focus());
                    }
                  }
                : undefined
            }
            onMove={(position) => {
              const before =
                position === "first"
                  ? host.body[0]?.id
                  : position === "last"
                    ? null
                    : position === "up"
                      ? host.body[index - 1]?.id
                      : (host.body[index + 2]?.id ?? null);
              if (before !== undefined) host.move(block.id, before);
            }}
          />
          <div ref={setToolbar} data-editor-local-control data-format-tools />
        </div>
        <div data-writing-content>
          {pdf ? (
            <PdfBlockPreview block={block} pdf={pdf} media={media} />
          ) : (
            <MobileWriting
              value={
                mobile
                  ? {
                      historyTarget,
                      statusTarget,
                      setStatusTarget,
                      lines: mobile.lines,
                      showLines: mobile.showLines,
                      add: <WritingAdd index={index} />,
                    }
                  : null
              }
            >
              {children(controls, toolbar)}
            </MobileWriting>
          )}
        </div>
      </section>
    </>
  );
}

"use client";
import { UiText } from "@/core/i18n/provider";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ContentTypeDefinition,
  DraftFields,
} from "@/core/contracts/content-admin";
import type { MediaItem } from "@/core/contracts/settings";
import type { InlineImageUploads } from "@/core/content-management/use-inline-image-uploads";
import { uploadMarkers } from "@/core/editor/upload-placeholders";
import { mediaInsertion } from "@/core/content-management/media-insertion";
import { Button } from "../../components/ui/primitives";
import { BlockFrame, BlockPosition } from "./block-frame";
import { useBlockComposer } from "./block-composer";
import { EditorMediaDialog } from "./editor-media-dialog";
import { RegisteredBlockEditor } from "./plugins/registry";
import { ShortcodePicker } from "../shortcodes/picker";
import { VideoEditorDialog } from "../shortcodes/video-editor";
import type { VideoOptions } from "@/core/video/player";
import type { PdfEmbed } from "@/core/pdf/shortcode";
import { PdfEditorDialog } from "./pdf-editor";
import { useToast } from "../../components/ui/toast/toast-provider";
import type {
  CodeEditorHandle,
  CapturedInsertion,
} from "../../components/ui/code-editor";
import type { MediaURL } from "@/core/contracts/content-admin";
import styles from "./editor-workspace.module.css";
import type { DraftSession } from "@/core/collaboration/session";
import { DraftExcerptField } from "./draft-excerpt-field";

export interface EditorProps {
  authoringLanguage?: string;
  authoringId?: string;
  session?: DraftSession | null;
  type: ContentTypeDefinition;
  value: DraftFields;
  onChange: (value: DraftFields) => void;
  disabled: boolean;
  onMedia: (item: MediaItem) => void;
  media?: Record<string, MediaURL>;
  onBlockChange: (id: string, content: string, previous: string) => void;
  stagedBlocks: string[];
  uploads: InlineImageUploads;
  locked: (id: string) => boolean;
}
export function EditorBody({
  session,
  authoringLanguage,
  authoringId,
  type,
  value,
  onChange,
  disabled,
  onMedia,
  media,
  onBlockChange,
  stagedBlocks,
  locked,
  uploads,
}: EditorProps) {
  const [mediaTarget, setMediaTarget] = useState<{
    id: string;
    kind: "all" | "image" | "video";
    insert: CapturedInsertion;
  } | null>(null);
  const inputs = useRef(new Map<string, CodeEditorHandle>());
  const emptyBody = useRef<HTMLParagraphElement>(null);
  const focusEmptyBody = useRef(false);
  const isEmpty = value.body.length === 0;
  const [shortcodeTarget, setShortcodeTarget] = useState<{
    id: string;
    insert: CapturedInsertion;
    body?: string;
    video?: boolean;
  } | null>(null);
  const [mediaEdit, setMediaEdit] = useState<
    | ({ id: string; source: string } & (
        | { preset: "video"; initial: VideoOptions }
        | { preset: "pdf"; initial: PdfEmbed }
      ))
    | null
  >(null);
  const composer = useBlockComposer();
  const mediaSettings = composer.mediaInsertion ?? mediaEdit;
  const [announcement, setAnnouncement] = useState("");
  const toast = useToast();
  useLayoutEffect(() => {
    if (!isEmpty || !focusEmptyBody.current) return;
    focusEmptyBody.current = false;
    emptyBody.current?.focus({ preventScroll: true });
  }, [isEmpty]);
  useEffect(() => {
    if (!session) return;
    return session.registerLocator((range) => {
      const input = inputs.current.get(range.blockId);
      const block = document.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(range.blockId)}"]`,
      );
      if (!input || !block) return false;
      block.scrollIntoView({ block: "center", behavior: "instant" });
      requestAnimationFrame(() => input.reveal?.(range));
      block.dataset.collabLocated = "true";
      setTimeout(() => delete block.dataset.collabLocated, 1600);
      setAnnouncement("已定位到协作者的光标，当前插入点已保留。");
      return true;
    });
  }, [session]);
  const insertCaptured = (insert: CapturedInsertion, source: string) => {
    if (insert(source) !== false) return true;
    toast.show({
      id: "content:insertion",
      title: "区块内容已变化，请重新选择插入位置。",
      tone: "info",
    });
    return false;
  };
  const closeMediaSettings = () => {
    if (composer.mediaInsertion) composer.closeMedia();
    else setMediaEdit(null);
  };
  const saveMediaSettings = (source: string) => {
    if (composer.mediaInsertion) {
      composer.insert("html", composer.mediaInsertion.before, source);
      return;
    }
    if (!mediaEdit || disabled || locked(mediaEdit.id)) return;
    const current = value.body.find(({ id }) => id === mediaEdit.id);
    if (current?.content === mediaEdit.source)
      onBlockChange(mediaEdit.id, source, mediaEdit.source);
    else
      toast.show({
        id: `content:${mediaEdit.preset}`,
        title:
          mediaEdit.preset === "pdf"
            ? "区块内容已变化，请重新打开 PDF 设置。"
            : "区块内容已变化，请重新打开视频设置。",
        tone: "info",
      });
  };
  return (
    <fieldset
      className={styles.bodyFields}
      disabled={disabled}
      onPasteCapture={(event) => {
        if (disabled || !(event.target instanceof Element)) return;
        const blockId = event.target
          .closest("[data-block-id]")
          ?.getAttribute("data-block-id");
        if (
          !blockId ||
          !event.target.closest('[contenteditable="true"]') ||
          locked(blockId)
        )
          return;
        const files = Array.from(event.clipboardData.files).filter((file) =>
          file.type.startsWith("image/"),
        );
        if (!files.length) return;
        const insert = inputs.current.get(blockId)?.captureInsertion();
        if (!insert) return;
        event.preventDefault();
        event.stopPropagation();
        uploads.add(files, blockId, insert);
      }}
    >
      <div className={styles.blockList}>
        {value.body.map((block, index) => (
          <BlockFrame
            key={block.id}
            block={block}
            index={index}
            media={media}
            disabled={locked(block.id)}
            formatDisabled={stagedBlocks.includes(block.id)}
            onVideoSettings={(initial) =>
              setMediaEdit({
                preset: "video",
                id: block.id,
                source: block.content,
                initial,
              })
            }
            onPdfSettings={(initial) =>
              setMediaEdit({
                preset: "pdf",
                id: block.id,
                source: block.content,
                initial,
              })
            }
            onFormat={(format) =>
              onChange({
                ...value,
                body: value.body.map((b) =>
                  b.id === block.id ? { ...b, type: format } : b,
                ),
              })
            }
            onDelete={() => {
              const neighbor = value.body[index + 1] ?? value.body[index - 1];
              focusEmptyBody.current = !neighbor;
              onChange({
                ...value,
                body: value.body.filter((b) => b.id !== block.id),
              });
              setAnnouncement(`已删除第 ${index + 1} 块`);
              if (!neighbor) return;
              requestAnimationFrame(() => {
                const input = inputs.current.get(neighbor.id);
                if (input) input.focus();
                else
                  document
                    .querySelector<HTMLElement>(
                      `[data-block-id="${CSS.escape(neighbor.id)}"] [data-block-settings]`,
                    )
                    ?.focus();
              });
            }}
          >
            {(modeControls, toolbarTarget) => (
              <>
                <RegisteredBlockEditor
                  initialView={
                    composer.writing?.id === block.id && !block.content
                      ? "visual"
                      : undefined
                  }
                  shared={session?.binding(block.id)}
                  modeControls={modeControls}
                  toolbarTarget={toolbarTarget}
                  format={block.type ?? "markdown"}
                  editorRef={(node) => {
                    if (node) {
                      inputs.current.set(block.id, node);
                      if (composer.consumeFocus(block.id)) {
                        requestAnimationFrame(() => node.focus());
                      }
                    } else inputs.current.delete(block.id);
                  }}
                  label={`正文块 ${index + 1} 内容`}
                  value={block.content}
                  media={media}
                  onShortcode={() => {
                    const input = inputs.current.get(block.id);
                    const range = input?.selection();
                    setShortcodeTarget({
                      id: block.id,
                      insert: input?.captureInsertion() ?? (() => {}),
                      body:
                        range && block.content.slice(range.start, range.end),
                    });
                  }}
                  onVideoShortcode={() => {
                    const insert = inputs.current
                      .get(block.id)
                      ?.captureInsertion();
                    if (insert)
                      setShortcodeTarget({
                        id: block.id,
                        insert,
                        video: true,
                      });
                  }}
                  onMedia={(kind) =>
                    setMediaTarget({
                      id: block.id,
                      kind,
                      insert:
                        inputs.current.get(block.id)?.captureInsertion() ??
                        (() => false),
                    })
                  }
                  onUpload={(files) => {
                    const insert = inputs.current
                      .get(block.id)
                      ?.captureInsertion();
                    if (insert) uploads.add(files, block.id, insert);
                  }}
                  uploadEntries={uploads.items(block.id)}
                  uploadStatus={
                    <>
                      {uploadMarkers(block.content).some(
                        (marker) =>
                          !uploads
                            .items(block.id)
                            .some((entry) => entry.id === marker.id),
                      ) && (
                        <div className={styles.uploadRecovery} role="status">
                          <span>
                            <UiText text="图片上传已中断，请重新粘贴或选择图片。" />
                          </span>
                          <Button
                            onClick={() => uploads.removeInterrupted(block.id)}
                          >
                            <UiText text="移除上传占位" />
                          </Button>
                        </div>
                      )}
                    </>
                  }
                  disabled={disabled || locked(block.id)}
                  onChange={(content, previous) =>
                    onBlockChange(block.id, content, previous)
                  }
                />
              </>
            )}
          </BlockFrame>
        ))}
        {isEmpty && (
          <p className={styles.emptyBody} ref={emptyBody} tabIndex={-1}>
            <UiText text="目前尚未添加区块" />
          </p>
        )}
        <BlockPosition end />
      </div>
      {type.supports_excerpt && (
        <DraftExcerptField
          type={type.id}
          fields={value}
          id={authoringId}
          language={authoringLanguage}
          disabled={disabled}
          onChange={onChange}
        />
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {mediaTarget && (
        <EditorMediaDialog
          kind={mediaTarget.kind}
          title={
            mediaTarget.kind === "image"
              ? "插入图片"
              : mediaTarget.kind === "video"
                ? "插入视频"
                : "插入媒体"
          }
          onClose={() => {
            mediaTarget.insert.dispose?.();
            setMediaTarget(null);
          }}
          onInsert={(items) => {
            if (disabled || locked(mediaTarget.id)) return;
            const target = value.body.find(
              (block) => block.id === mediaTarget.id,
            );
            if (
              target &&
              insertCaptured(
                mediaTarget.insert,
                mediaInsertion(items, target.type),
              )
            )
              items.forEach(onMedia);
          }}
        />
      )}
      {shortcodeTarget?.video ? (
        <VideoEditorDialog
          shortcode
          media={media}
          onMedia={onMedia}
          onClose={() => {
            shortcodeTarget.insert.dispose?.();
            setShortcodeTarget(null);
          }}
          onConfirm={(source) => {
            if (
              !disabled &&
              !locked(shortcodeTarget.id) &&
              value.body.some(({ id }) => id === shortcodeTarget.id)
            )
              if (insertCaptured(shortcodeTarget.insert, source))
                setAnnouncement("已在当前区块插入短代码");
          }}
        />
      ) : (
        shortcodeTarget && (
          <ShortcodePicker
            initialBody={shortcodeTarget.body}
            language={authoringLanguage}
            format={
              value.body.find((block) => block.id === shortcodeTarget.id)
                ?.type ?? "markdown"
            }
            media={media}
            onMedia={onMedia}
            onClose={() => {
              shortcodeTarget.insert.dispose?.();
              setShortcodeTarget(null);
            }}
            onPick={(source) => {
              if (
                disabled ||
                locked(shortcodeTarget.id) ||
                !value.body.some((block) => block.id === shortcodeTarget.id)
              )
                return;
              if (insertCaptured(shortcodeTarget.insert, source))
                setAnnouncement("已在当前区块插入短代码");
            }}
          />
        )
      )}
      {mediaSettings?.preset === "video" && (
        <VideoEditorDialog
          initial={
            "initial" in mediaSettings ? mediaSettings.initial : undefined
          }
          media={media}
          onMedia={onMedia}
          onClose={closeMediaSettings}
          onConfirm={saveMediaSettings}
        />
      )}
      {mediaSettings?.preset === "pdf" && (
        <PdfEditorDialog
          initial={
            "initial" in mediaSettings ? mediaSettings.initial : undefined
          }
          onMedia={onMedia}
          onClose={closeMediaSettings}
          onConfirm={saveMediaSettings}
        />
      )}
    </fieldset>
  );
}

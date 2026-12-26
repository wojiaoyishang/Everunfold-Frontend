"use client";
import { useId } from "react";
import type { SourceCommand } from "@/core/editor/source-commands";
import { Icon, type IconName } from "../../../components/icon";
import { Button } from "../../../components/ui/primitives";
import { FilePicker } from "../../../components/ui/file-picker";
import { Select } from "../../../components/ui/select";
import styles from "./source-block-editor.module.css";
import {
  ContentFeatureButtons,
  type FeatureInsertion,
} from "../../../components/ui/content-feature-dialog";
import type { ContentFeatureKind } from "@/core/editor/content-feature-source";
import { TextColorButton } from "./text-color-button";
import { ShortcodeButton } from "./shortcode-button";
import { VideoInsertButton } from "./video-insert-button";
export interface SourceAction {
  label: string;
  icon: IconName;
  command: SourceCommand;
  hint?: string;
}
const headingOptions = [
  { value: "0", label: "正文" },
  ...Array.from({ length: 6 }, (_, i) => ({
    value: String(i + 1),
    label: `标题 ${i + 1}`,
  })),
];

export function SourceToolbar({
  label,
  grouped = false,
  disabled,
  format,
  heading,
  actions,
  inserts,
  onCommand,
  onIndent,
  onMedia,
  onShortcode,
  onVideoShortcode,
  onUpload,
  onFeature,
}: {
  label: string;
  grouped?: boolean;
  disabled: boolean;
  format: "markdown" | "html";
  heading: number;
  actions: readonly SourceAction[];
  inserts: readonly SourceAction[];
  onCommand: (command: SourceCommand) => void;
  onIndent: (direction: -1 | 1) => void;
  onMedia?: (kind: "image" | "all" | "video") => void;
  onShortcode?: () => void;
  onVideoShortcode?: () => void;
  onUpload?: (files: File[]) => void;
  onFeature: (kind: ContentFeatureKind) => FeatureInsertion;
}) {
  const id = useId();
  const formatLabel = format === "markdown" ? "Markdown" : "HTML";
  const buttons = (items: readonly SourceAction[]) =>
    items.map((action) => (
      <Button
        key={action.label}
        data-command={action.icon}
        className={styles.tool}
        disabled={disabled}
        title={action.label + (action.hint ? " (" + action.hint + ")" : "")}
        aria-label={action.label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onCommand(action.command)}
      >
        <Icon name={action.icon} />
      </Button>
    ));
  return (
    <div
      className={styles.tools}
      role={grouped ? "group" : "toolbar"}
      aria-label={formatLabel + " 工具栏"}
    >
      <Select
        name={id + "-heading"}
        label={label + " 段落样式"}
        options={headingOptions}
        value={String(heading)}
        disabled={disabled}
        onValueChange={(level) =>
          onCommand({ kind: "heading", level: Number(level), format })
        }
      />
      <div className={styles.toolGroup}>{buttons(actions)}</div>
      {format === "html" && (
        <TextColorButton
          allowReset={false}
          className={styles.tool}
          disabled={disabled}
          onApply={(color) => {
            if (color)
              onCommand({
                kind: "wrap",
                before: `<span style="color:${color}">`,
                after: "</span>",
                placeholder: "文字",
              });
          }}
        />
      )}
      <div className={styles.insertGroup} role="group" aria-label="插入">
        {buttons(inserts)}
        <ContentFeatureButtons
          className={styles.tool}
          disabled={disabled}
          prepare={onFeature}
        />
        {onShortcode && (
          <ShortcodeButton
            className={styles.tool}
            disabled={disabled}
            onClick={onShortcode}
          />
        )}
        {format === "html" && onVideoShortcode ? (
          <VideoInsertButton
            className={styles.tool}
            disabled={disabled}
            onOrdinary={onMedia && (() => onMedia("video"))}
            onShortcode={onVideoShortcode}
          />
        ) : (
          onMedia && (
            <Button
              className={styles.tool}
              title="插入视频"
              aria-label="插入视频"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onMedia?.("video")}
            >
              <Icon name="video" />
            </Button>
          )
        )}
        <Button
          className={styles.tool}
          title="插入图片"
          data-command="image"
          aria-label="插入图片"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onMedia?.("image")}
        >
          <Icon name="image" />
        </Button>
        <Button
          className={styles.tool}
          title="插入媒体或附件"
          aria-label="插入媒体或附件"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onMedia?.("all")}
        >
          <Icon name="folder" />
        </Button>
        {onUpload && (
          <FilePicker
            className={styles.tool}
            iconOnly
            label="上传图片"
            disabled={disabled}
            accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
            onFiles={onUpload}
          />
        )}
      </div>
      <div className={styles.insertGroup} role="group" aria-label="缩进">
        <Button
          className={styles.tool}
          disabled={disabled}
          aria-label="增加缩进"
          title="增加缩进"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onIndent(1)}
        >
          <Icon name="indent-more" />
        </Button>
        <Button
          className={styles.tool}
          disabled={disabled}
          aria-label="减少缩进"
          title="减少缩进"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onIndent(-1)}
        >
          <Icon name="indent-less" />
        </Button>
      </div>
    </div>
  );
}

"use client";
import type { UploadLimits } from "@/core/media/upload-limits";
import { UiText } from "@/core/i18n/provider";

import { FileDropZone } from "../../components/ui/file-drop-zone";
import { FilePicker } from "../../components/ui/file-picker";
import { Icon } from "../../components/icon";
import styles from "./media-picker.module.css";

export function MediaUploadHint({ limits }: { limits?: UploadLimits }) {
  return (
    <span className="admin-upload-hint">
      <UiText text="支持多选" />
      {limits && (
        <small>
          <UiText
            text="图片 {image} · SVG {svg} · 视频 {video} · 字体 {font} · 其他文件 {file} MiB"
            values={{
              image: limits.image_mb,
              svg: limits.svg_mb,
              video: limits.video_mb,
              font: limits.font_mb,
              file: limits.file_mb,
            }}
          />
        </small>
      )}
    </span>
  );
}

export function MediaUploadArea({
  accept,
  limits,
  onFiles,
}: {
  accept: string;
  limits?: UploadLimits;
  onFiles: (files: File[]) => void;
}) {
  return (
    <FileDropZone className={styles.uploadArea} onFiles={onFiles}>
      <Icon name="upload" />
      <h3>
        <UiText text="拖放文件到这里" />
      </h3>
      <div className={styles.uploadChoice}>
        <FilePicker accept={accept} label="选择文件" onFiles={onFiles} />
        <MediaUploadHint limits={limits} />
      </div>
    </FileDropZone>
  );
}

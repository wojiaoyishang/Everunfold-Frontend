"use client";
import type { MediaItem } from "@/core/contracts/settings";
import { MediaPickerDialog } from "../media/media-picker-dialog";
export function EditorMediaDialog({
  kind = "all",
  title,
  value,
  onPick,
  onInsert,
  onClose,
}: {
  kind?: "all" | "image" | "video";
  title?: string;
  value?: string;
  onClose: () => void;
} & (
  | { onPick: (item: MediaItem) => void; onInsert?: never }
  | { onPick?: never; onInsert: (items: MediaItem[]) => void }
)) {
  if (onInsert && kind !== "video")
    return (
      <MediaPickerDialog
        title={title}
        kind={kind}
        multiple
        confirmLabel={
          kind === "image" ? "插入 {count} 张图片" : "插入 {count} 个文件"
        }
        onPick={onInsert}
        onClose={onClose}
      />
    );
  return (
    <MediaPickerDialog
      title={title ?? (kind === "image" ? "选择封面" : "插入媒体")}
      kind={kind}
      value={value}
      confirmLabel={title ? "插入至正文" : "使用此图片"}
      onPick={onPick ?? ((item) => onInsert([item]))}
      onClose={onClose}
    />
  );
}

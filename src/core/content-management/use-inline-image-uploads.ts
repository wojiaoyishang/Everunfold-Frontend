"use client";
import { useLayoutEffect, useMemo } from "react";
import { useMediaUploadLimits } from "@/core/media/upload-limits";
import {
  useUploadEntries,
  useUploadSession,
} from "@/core/media/use-upload-entries";
import type { DraftBlock } from "@/core/contracts/content-admin";
import type { MediaItem } from "@/core/contracts/settings";
import { UploadQueue } from "@/core/media/upload-queue";
import {
  mediaLibraryAdapter,
  type MediaUploadPayload,
} from "@/core/media/media-library";
import { mediaMarkup } from "./editor-fields";
import { removeInterruptedMarkers } from "./media-insertion";
import {
  replaceUploadMarker,
  uploadMarker,
} from "@/core/editor/upload-placeholders";

export function useInlineImageUploads({
  resource,
  onTransform,
  onMedia,
}: {
  resource: string;
  onTransform: (id: string, change: (block: DraftBlock) => string) => void;
  onMedia: (item: MediaItem) => void;
}) {
  const session = useUploadSession(resource);
  const queue = useMemo(
    () =>
      new UploadQueue<MediaItem, MediaUploadPayload>({
        prepare: (file) =>
          mediaLibraryAdapter.prepare(file, "image", session.baseUrl),
        sourceFile: (payload) => payload.file,
        workflow: true,
        send: (payload, signal, onUploadProgress, tracking) =>
          mediaLibraryAdapter.write(session.baseUrl, payload, session.csrf(), {
            signal,
            onUploadProgress,
            ...tracking,
          }),
        completed: () => {},
        rejected: mediaLibraryAdapter.rejected,
      }),
    [session],
  );
  useLayoutEffect(() => {
    queue.setCompleted((item, entry) => {
      onMedia(item);
      onTransform(entry.context, (block) =>
        replaceUploadMarker(
          block.content,
          entry.id,
          // Preserve the marker's HTML context, including raw HTML inside Markdown.
          mediaMarkup(item, "html", item.title || item.label),
        ),
      );
    });
  }, [queue, onTransform, onMedia]);
  const options = useMediaUploadLimits();
  const entries = useUploadEntries(queue, options?.plugin_steps);
  const remove = (id: string, blockId: string) => {
    queue.cancel(id);
    onTransform(blockId, (block) => replaceUploadMarker(block.content, id, ""));
  };
  return {
    queue,
    entries,
    items: (blockId: string) =>
      entries.filter((entry) => entry.context === blockId),
    add: (
      files: File[],
      blockId: string,
      insert: (value: string) => boolean | void,
    ) =>
      queue.add(
        files,
        blockId,
        (added) =>
          insert(
            added.map((entry) => uploadMarker(entry.id, entry.name)).join("\n"),
          ) !== false,
      ),
    remove,
    removeInterrupted: (blockId: string) => {
      const known = new Set(queue.snapshot().map(({ id }) => id));
      onTransform(blockId, (block) =>
        removeInterruptedMarkers(block.content, known),
      );
    },
    clear: (blockId: string) => {
      for (const item of entries)
        if (
          item.context === blockId &&
          ["failed", "unconfirmed", "cancelled"].includes(item.state)
        )
          remove(item.id, blockId);
      queue.clearFinished(
        entries
          .filter((item) => item.context === blockId)
          .map((item) => item.id),
      );
    },
  };
}
export type InlineImageUploads = ReturnType<typeof useInlineImageUploads>;

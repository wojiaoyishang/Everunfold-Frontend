"use client";
import { mediaUploadIdleMs } from "./upload-timing";
import { isImageUploadSnapshot, prepareImageUpload } from "./image-upload-file";
import { uploadReceiptQuery } from "./upload-diagnostics";
import { checkUploadSize } from "./upload-limits";
import { useMemo } from "react";
import { randomUUID } from "@/core/browser/crypto";
import {
  queryMedia,
  readMediaUpload,
  startMediaUpload,
} from "@/core/contracts/settings";
import type {
  MediaItem,
  MediaQuery,
  MediaUpload,
} from "@/core/contracts/settings";
import {
  useAssetLibrary,
  InvalidUpload,
  type LibraryAdapter,
} from "./asset-library";
import {
  awaitUploadWorkflow,
  type WorkflowRequestOptions,
} from "./upload-workflow";
export type MediaUploadPayload = { metadata: MediaUpload; file: File };
export type MediaPickerKind = NonNullable<MediaQuery["kind"]> | "pdf";

export function isPdfMedia(item: MediaItem) {
  return (
    item.kind === "file" &&
    (item.mime === "application/pdf" || /\.pdf$/i.test(item.label))
  );
}

export function uploadMediaResource(
  base: string,
  { metadata, file }: MediaUploadPayload,
  csrf: string,
  options: WorkflowRequestOptions,
) {
  return awaitUploadWorkflow(
    metadata.upload_id,
    async () =>
      (
        await startMediaUpload(base, { ...metadata, defer: true }, file, csrf, {
          ...options,
          timeoutMs: mediaUploadIdleMs,
        })
      ).data,
    async (observation) =>
      (
        await readMediaUpload(
          base,
          uploadReceiptQuery(
            metadata.upload_id,
            file,
            isImageUploadSnapshot(file),
            observation,
          ),
          { ...options, timeoutMs: 10000 },
        )
      ).data,
    options,
  );
}

async function readMediaCatalog(
  base: string,
  query: string,
  page: number,
  context: string,
  csrf: string,
  signal: AbortSignal,
  pinnedIds?: readonly string[],
) {
  const [kind, state] = context.split(":");
  return (
    await queryMedia(
      base,
      {
        query: kind === "pdf" ? query.trim() || ".pdf" : query,
        page,
        kind: kind === "pdf" ? "file" : (kind as MediaQuery["kind"]),
        trash: state === "trash",
        ...(pinnedIds?.length ? { pinned_ids: [...pinnedIds] } : {}),
      },
      csrf,
      { signal },
    )
  ).data;
}

export const mediaLibraryAdapter: LibraryAdapter<
  MediaItem,
  MediaUploadPayload
> = {
  read: readMediaCatalog,
  prepare: async (file, context, baseUrl) => {
    const kind = context.split(":")[0];
    const video = /\.(mp4|webm)$/i.test(file.name);
    const image = /\.(svg|png|jpe?g|webp)$/i.test(file.name);
    if (kind === "pdf") {
      if (!/\.pdf$/i.test(file.name))
        throw new InvalidUpload("请选择 PDF 文件");
      await checkUploadSize(baseUrl, file, "file_mb");
      const header = new TextDecoder().decode(
        await file.slice(0, 1024).arrayBuffer(),
      );
      if (!header.includes("%PDF-"))
        throw new InvalidUpload("该文件没有有效的 PDF 文件头");
      return {
        metadata: { filename: file.name, upload_id: randomUUID() },
        file,
      };
    }
    if ((kind === "image" && !image) || (kind === "video" && !video))
      throw new InvalidUpload(
        kind === "video"
          ? "请选择 MP4 或 WebM 视频"
          : "请选择 SVG、PNG、JPEG 或 WebP 图片",
      );
    const limit = /\.svg$/i.test(file.name)
      ? "svg_mb"
      : image
        ? "image_mb"
        : video
          ? "video_mb"
          : /\.(woff2?|otf|ttf)$/i.test(file.name)
            ? "font_mb"
            : "file_mb";
    if (limit === "svg_mb" || limit === "image_mb")
      return prepareImageUpload(file, baseUrl, limit);
    await checkUploadSize(baseUrl, file, limit);
    return {
      metadata: { filename: file.name, upload_id: randomUUID() },
      file,
    };
  },
  write: uploadMediaResource,
  unavailable: "媒体库暂时无法读取，请稍后重试。",
  rejected: "文件格式或大小不符合要求，请检查后重新选择。",
};
export function useMediaLibrary(
  kind: MediaPickerKind,
  trash = false,
  pinnedIds?: readonly string[],
) {
  const adapter = useMemo<LibraryAdapter<MediaItem, MediaUploadPayload>>(
    () =>
      pinnedIds?.length
        ? {
            ...mediaLibraryAdapter,
            read: (...args) => readMediaCatalog(...args, pinnedIds),
          }
        : mediaLibraryAdapter,
    [pinnedIds],
  );
  return useAssetLibrary(adapter, `${kind}:${trash ? "trash" : "active"}`);
}

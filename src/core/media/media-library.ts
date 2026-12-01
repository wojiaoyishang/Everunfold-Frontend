"use client";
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
          timeoutMs: 120000,
        })
      ).data,
    async () =>
      (
        await readMediaUpload(
          base,
          { upload_id: metadata.upload_id },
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
        query,
        page,
        kind: kind as MediaQuery["kind"],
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
  prepare: async (file, context) => {
    const kind = context.split(":")[0];
    const video = /\.(mp4|webm)$/i.test(file.name);
    const image = /\.(svg|png|jpe?g|webp)$/i.test(file.name);
    if ((kind === "image" && !image) || (kind === "video" && !video))
      throw new InvalidUpload(
        kind === "video"
          ? "请选择 MP4 或 WebM 视频"
          : "请选择 SVG、PNG、JPEG 或 WebP 图片",
      );
    const limit = image
      ? /\.svg$/i.test(file.name)
        ? 1048576
        : 20 * 1024 * 1024
      : 128 * 1024 * 1024;
    if (file.size > limit)
      throw new InvalidUpload(
        image ? "图片不超过 20 MB，SVG 不超过 1 MB" : "文件不超过 128 MB",
      );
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
  kind: NonNullable<MediaQuery["kind"]>,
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

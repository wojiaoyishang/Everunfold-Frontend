"use client";
import { checkUploadSize } from "@/core/media/upload-limits";
import { randomUUID } from "@/core/browser/crypto";
import { queryIcons } from "@/core/contracts/settings";
import type { IconAsset } from "@/core/contracts/settings";
import {
  useAssetLibrary,
  InvalidUpload,
  type LibraryAdapter,
} from "./asset-library";
import { uploadMediaResource, type MediaUploadPayload } from "./media-library";
const adapter: LibraryAdapter<IconAsset, MediaUploadPayload> = {
  read: async (base, query, page, _kind, csrf, signal) =>
    (await queryIcons(base, { query, page }, csrf, { signal })).data,
  prepare: async (file, _context, baseUrl) => {
    if (!file.size || !/\.(svg|png|webp)$/i.test(file.name))
      throw new InvalidUpload("请选择 SVG、PNG 或 WebP 图标");
    await checkUploadSize(baseUrl, file, "icon_mb");
    return {
      metadata: {
        filename: file.name,
        upload_id: randomUUID(),
        purpose: "icon",
      },
      file,
    };
  },
  write: uploadMediaResource,
  unavailable: "上传图标暂时无法读取，内置图标仍可选择。",
  rejected: "文件未通过图标校验，请检查格式和大小后重新选择。",
};
export function useIconLibrary(queryEnabled: boolean) {
  return useAssetLibrary(adapter, "all", undefined, queryEnabled);
}

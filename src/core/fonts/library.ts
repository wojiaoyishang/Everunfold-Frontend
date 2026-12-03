"use client";
import { checkUploadSize } from "@/core/media/upload-limits";
import { randomUUID } from "@/core/browser/crypto";
import { queryFonts } from "@/core/contracts/settings";
import type { FontAsset } from "@/core/contracts/settings";
import {
  useAssetLibrary,
  InvalidUpload,
  type LibraryAdapter,
} from "../media/asset-library";
import {
  uploadMediaResource,
  type MediaUploadPayload,
} from "../media/media-library";

const adapter: LibraryAdapter<FontAsset, MediaUploadPayload> = {
  read: async (base, query, page, _kind, csrf, signal) =>
    (await queryFonts(base, { query, page }, csrf, { signal })).data,
  prepare: async (file, _context, baseUrl) => {
    if (!file.size || !/\.(woff2?|ttf|otf)$/i.test(file.name))
      throw new InvalidUpload("请选择 WOFF2、WOFF、TTF 或 OTF 字体");
    await checkUploadSize(baseUrl, file, "font_mb");
    return {
      metadata: {
        filename: file.name,
        upload_id: randomUUID(),
        purpose: "font",
      },
      file,
    };
  },
  write: async (base, payload, csrf, options) => {
    const result = await uploadMediaResource(base, payload, csrf, options);
    const fonts = (
      await queryFonts(base, { query: result.id, page: 1 }, csrf, {
        signal: options.signal,
      })
    ).data;
    const font = fonts.items.find((item) => item.id === result.id);
    if (!font) throw new Error("字体已上传，请重新读取列表。");
    return { ...font, reused: result.reused };
  },
  unavailable: "暂时无法读取字体，请重试。",
  rejected: "字体未通过校验，请检查文件后重试。",
};
export function useFontLibrary(itemsPerPage?: number) {
  return useAssetLibrary(adapter, "all", itemsPerPage);
}

"use client";

import { useEffect, useState } from "react";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import {
  readMediaUploadLimits,
  type MediaUploadLimits,
  type MediaUploadOptions,
} from "@/core/contracts/settings";
import { InvalidUpload } from "./upload-queue";

export const defaultUploadLimits = {
  file_mb: 128,
  video_mb: 128,
  image_mb: 20,
  font_mb: 20,
  svg_mb: 1,
  icon_mb: 1,
} satisfies Required<MediaUploadLimits>;

export type UploadLimits = typeof defaultUploadLimits;

export const maximumUploadLimits = {
  image_mb: 128,
  svg_mb: 4,
  icon_mb: 4,
  video_mb: 128,
  font_mb: 128,
  file_mb: 128,
} satisfies UploadLimits;

type UploadOptions = UploadLimits & Pick<MediaUploadOptions, "plugin_steps">;
const pending = new Map<string, Promise<UploadOptions>>();

function loadLimits(baseUrl: string) {
  const existing = pending.get(baseUrl);
  if (existing) return existing;
  const request = readMediaUploadLimits(baseUrl)
    .then(({ data }) => ({ ...defaultUploadLimits, ...data }))
    .finally(() => pending.delete(baseUrl));
  pending.set(baseUrl, request);
  return request;
}

export function useMediaUploadLimits() {
  const { baseUrl } = useAdminRequest();
  const allowed = can(useAdminAccount(), "media:upload");
  const [state, setState] = useState<{
    baseUrl: string;
    value: UploadOptions;
  }>();
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    void loadLimits(baseUrl).then(
      (value) => {
        if (active) setState({ baseUrl, value });
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [allowed, baseUrl]);
  return allowed && state?.baseUrl === baseUrl ? state.value : undefined;
}

export async function checkUploadSize(
  baseUrl: string,
  file: File,
  kind: keyof UploadLimits,
) {
  if (file.size <= 1024 * 1024) return; // Every configurable limit permits the first MiB.
  // The server validates the actual bytes even when the hints endpoint is unavailable.
  const limits = await loadLimits(baseUrl).catch(() => undefined);
  if (limits && file.size > limits[kind] * 1024 * 1024)
    throw new InvalidUpload("文件超过该类型的上传大小限制。");
}

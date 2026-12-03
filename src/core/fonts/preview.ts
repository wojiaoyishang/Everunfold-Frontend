"use client";
import { useEffect, useState } from "react";
import type { FontAsset } from "@/core/contracts/settings";
import { useOptionalAdminRequest } from "@/core/admin/account-context";
import { fontOriginUrl } from "./media";

export type FontPreviewFailure =
  | { reason: "http"; status: number }
  | { reason: "unsupported" | "offline" | "network" | "html" | "decode" };
export type PreviewFont = Pick<
  FontAsset,
  "url" | "css_family" | "preview_path"
> & { info?: FontAsset["info"] };
type Result = { error?: FontPreviewFailure };
const loaded = new Map<string, Promise<Result>>();

function previewUrl(font: PreviewFont, baseUrl: string) {
  const path = font.preview_path;
  if (!path?.startsWith("/media/")) return font.url;
  const frame = window as Window & { __ewAsset?: (value: string) => string };
  return frame.__ewAsset
    ? frame.__ewAsset(path)
    : (fontOriginUrl(path, baseUrl || location.origin) ?? font.url);
}

async function readFont(
  font: PreviewFont,
  url: string,
  retry: boolean,
): Promise<Result> {
  if (typeof FontFace === "undefined")
    return { error: { reason: "unsupported" } };
  let bytes: ArrayBuffer;
  try {
    const response = await fetch(url, {
      credentials: "omit",
      cache: retry ? "reload" : "default",
    });
    if (!response.ok)
      return { error: { reason: "http", status: response.status } };
    if (response.headers.get("content-type")?.includes("text/html"))
      return { error: { reason: "html" } };
    bytes = await response.arrayBuffer();
  } catch {
    return {
      error: { reason: navigator.onLine === false ? "offline" : "network" },
    };
  }
  try {
    const face = new FontFace(font.css_family, bytes, {
      style: font.info?.style,
      weight: font.info
        ? `${font.info.weight_min} ${font.info.weight_max}`
        : undefined,
      display: "swap",
    });
    document.fonts.add(await face.load());
    return {};
  } catch {
    return { error: { reason: "decode" } };
  }
}

/** Share in-flight and successful loads between the editor and library. Retry failed loads on demand. */
export function useFontPreview(font?: PreviewFont) {
  const baseUrl = useOptionalAdminRequest()?.baseUrl ?? "";
  const url =
    font && typeof window !== "undefined" ? previewUrl(font, baseUrl) : "";
  const key = font ? `${font.css_family}:${url}` : "";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    attempt: number;
    value: Result;
  }>();
  useEffect(() => {
    if (!font || !url) return;
    let active = true;
    let task = loaded.get(key);
    if (!task) {
      task = readFont(font, url, attempt > 0).then((value) => {
        if (value.error) loaded.delete(key);
        return value;
      });
      loaded.set(key, task);
    }
    void task.then((value) => {
      if (active) setResult({ key, attempt, value });
    });
    return () => {
      active = false;
    };
  }, [font, url, key, attempt]);
  const current =
    result?.key === key && result.attempt === attempt
      ? result.value
      : undefined;
  return {
    ready: !!current && !current.error,
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

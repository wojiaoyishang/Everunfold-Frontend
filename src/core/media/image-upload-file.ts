import { randomUUID } from "@/core/browser/crypto";
import { reportImageReadFailure } from "./upload-diagnostics";
import { checkUploadSize, maximumUploadLimits } from "./upload-limits";
import { InvalidUpload } from "./upload-queue";

const snapshots = new WeakSet<File>();

export function isImageUploadSnapshot(file: File) {
  return snapshots.has(file);
}

async function captureImage(file: File) {
  if (snapshots.has(file)) return file;
  // A Blob made directly from a picker File can still point at mutable disk bytes.
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size)
    throw new DOMException("Incomplete image read", "NotReadableError");
  const snapshot = new File([bytes], file.name, {
    type: file.type,
    lastModified: file.lastModified,
  });
  snapshots.add(snapshot);
  return snapshot;
}

export async function prepareImageUpload(
  file: File,
  baseUrl: string,
  kind: "image_mb" | "svg_mb" | "icon_mb" | "avatar",
) {
  // Avatar policy has already been checked against this account's byte limit.
  if (kind !== "avatar" && file.size > maximumUploadLimits[kind] * 1024 * 1024)
    throw new InvalidUpload("文件超过该类型的上传大小限制。");

  const metadata = { filename: file.name, upload_id: randomUUID() };
  // Begin reading on selection, even if the site limit still needs a round trip.
  const [source, limit] = await Promise.allSettled([
    captureImage(file),
    kind === "avatar" ? undefined : checkUploadSize(baseUrl, file, kind),
  ]);
  if (limit.status === "rejected") throw limit.reason;
  if (source.status === "rejected") {
    reportImageReadFailure(
      baseUrl,
      metadata.upload_id,
      file.size,
      source.reason,
      kind === "avatar" ? "avatar" : "media",
    );
    throw new InvalidUpload("无法读取这张图片，请重新选择。", {
      cause: source.reason,
    });
  }
  return { metadata, file: source.value };
}

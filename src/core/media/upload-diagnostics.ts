import { readAccountAvatarUpload } from "@/core/contracts/accounts";
import {
  readMediaUpload,
  type UploadStatusQuery,
} from "@/core/contracts/settings";
import type { UploadObservation } from "../http/request";

const maxUploadBytes = 128 * 1024 * 1024;

function byteCount(bytes: number | undefined) {
  return bytes !== undefined &&
    Number.isSafeInteger(bytes) &&
    bytes >= 0 &&
    bytes <= maxUploadBytes
    ? bytes
    : undefined;
}

export function uploadReceiptQuery(
  uploadId: string,
  file: File,
  snapshotted: boolean,
  observation?: UploadObservation,
): UploadStatusQuery {
  return {
    upload_id: uploadId,
    ...(observation && {
      client_file_read: snapshotted ? "ready" : undefined,
      client_upload_phase: observation.awaitingReceipt
        ? "awaiting_receipt"
        : "transfer",
      client_file_bytes: byteCount(file.size),
      client_sent_bytes: byteCount(observation.sentBytes),
    }),
  };
}

/** Report a local read failure once without delaying the picker or starting a transfer. */
export function reportImageReadFailure(
  baseUrl: string,
  uploadId: string,
  fileSize: number,
  error: unknown,
  scope: "media" | "avatar",
) {
  const name = error instanceof Error ? error.name : "";
  const read = scope === "avatar" ? readAccountAvatarUpload : readMediaUpload;
  const query: UploadStatusQuery = {
    upload_id: uploadId,
    client_file_read: "unreadable",
    client_upload_phase: "file_read",
    client_sent_bytes: 0,
    client_file_bytes: byteCount(fileSize),
    client_read_error:
      name === "NotReadableError"
        ? "not_readable"
        : name === "NotFoundError"
          ? "not_found"
          : "other",
  };
  void read(baseUrl, query, { timeoutMs: 5000 }).catch(() => {});
}

import { workspaceStorage } from "@/core/admin/workspace-draft-client";
import {
  uploadInProgress,
  type UploadCheckpoint,
  type UploadEntry,
  type UploadQueue,
} from "./upload-queue";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const limit = 256;
export function readCheckpoints(raw: unknown): UploadCheckpoint[] {
  if (typeof raw !== "string") return [];
  try {
    const items = JSON.parse(raw);
    if (!Array.isArray(items)) return [];
    const records: UploadCheckpoint[] = [];
    for (const item of items.slice(0, limit)) {
      if (
        !item ||
        typeof item.id !== "string" ||
        !uuid.test(item.id) ||
        (item.receiptId !== undefined &&
          (typeof item.receiptId !== "string" || !uuid.test(item.receiptId))) ||
        typeof item.name !== "string" ||
        item.name.length > 255 ||
        typeof item.context !== "string" ||
        item.context.length > 256 ||
        !Number.isSafeInteger(item.size) ||
        item.size < 0
      )
        continue;
      const { id, name, size, receiptId, context } = item;
      records.push({ id, name, size, receiptId, context });
    }
    return records;
  } catch {
    return [];
  }
}

export function serializeCheckpoints(items: readonly UploadEntry<unknown>[]) {
  const pending = items.filter(
    ({ state }) => uploadInProgress(state) || state === "unconfirmed",
  );
  if (!pending.length) return "";
  return JSON.stringify(
    pending.slice(0, limit).map(({ id, name, size, receiptId, context }) => ({
      id,
      name: name.slice(0, 255),
      size,
      receiptId,
      context,
    })),
  );
}

/** Keep just the transfer identities for this tab. Never persist file bytes, URLs or credentials. */
export function watchMediaTransfers<T, P>(
  queue: UploadQueue<T, P>,
  scope: string,
) {
  const remote = workspaceStorage();
  const surface = window.name.startsWith("everunfold-live-editor")
    ? "editor"
    : "admin";
  const key = "everunfold.media-uploads:" + scope + ":" + surface;
  let live = true;
  let previous = "";
  let unsubscribe: (() => void) | undefined;
  const save = () => {
    const current = serializeCheckpoints(queue.snapshot());
    if (current === previous) return;
    previous = current;
    try {
      if (remote)
        void remote.request("media-uploads", surface, current).catch(() => {});
      else if (current) sessionStorage.setItem(key, current);
      else sessionStorage.removeItem(key);
    } catch {
      /* Storage can be denied. Background work continues in memory. */
    }
  };
  void (async () => {
    let raw: unknown;
    try {
      raw = await (remote
        ? remote.request("media-uploads", surface)
        : sessionStorage.getItem(key));
    } catch {
      /* Optional session checkpoints. */
    }
    if (!live) return;
    previous = typeof raw === "string" ? raw : "";
    const records = readCheckpoints(raw);
    if (records.length) queue.restore(records);
    unsubscribe = queue.subscribe(save);
    save();
  })();
  return () => {
    live = false;
    unsubscribe?.();
  };
}

import type { readMediaUpload } from "@/core/contracts/settings";
import { RequestError, type RequestOptions } from "../http/request";

type MediaUploadReceipt = Awaited<ReturnType<typeof readMediaUpload>>["data"];
export type UploadWorkflowStep = MediaUploadReceipt["steps"][number];
type WorkflowStatus<T> = Omit<MediaUploadReceipt, "item"> & {
  item?: T | null;
};
export interface UploadWorkflowTracking {
  onWorkflowProgress?(
    steps: readonly UploadWorkflowStep[],
    message?: string,
  ): void;
  workflowRetry?: "check" | "resume";
}
export type WorkflowRequestOptions = RequestOptions & UploadWorkflowTracking;

export class UploadWorkflowFailed extends Error {}
export class UploadStatusUnavailable extends Error {}

const unavailable = () =>
  new UploadStatusUnavailable("暂时无法确认上传结果，请重试查询。");

const pollDelay = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new RequestError("cancelled"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });

/** Poll one upload receipt. Only an explicit retry may start a new transfer. */
export async function awaitUploadWorkflow<T>(
  uploadId: string,
  start: () => Promise<WorkflowStatus<T>>,
  read: () => Promise<WorkflowStatus<T>>,
  { signal, onWorkflowProgress, workflowRetry }: WorkflowRequestOptions = {},
  pollInterval = 1200,
): Promise<T> {
  const readStatus = async (discovery: boolean) => {
    for (let attempt = 0; ; attempt++) {
      try {
        signal?.throwIfAborted();
        return await read();
      } catch (failure) {
        if (signal?.aborted) throw failure;
        if (failure instanceof RequestError) {
          if (discovery && failure.status === 404) return null;
          if ([401, 403].includes(failure.status ?? 0)) throw failure;
          if (
            attempt < 2 &&
            (["network", "timeout"].includes(failure.kind) ||
              (failure.status ?? 0) >= 500)
          ) {
            await pollDelay(pollInterval * (attempt + 1), signal);
            continue;
          }
        }
        throw unavailable();
      }
    }
  };
  const existing = workflowRetry
    ? await readStatus(workflowRetry === "check")
    : null;
  signal?.throwIfAborted();
  let status: WorkflowStatus<T>;
  try {
    status = existing ?? (await start());
  } catch (failure) {
    if (failure instanceof RequestError && failure.kind === "invalid")
      throw new UploadStatusUnavailable("未收到上传回执，请确认后端已升级。");
    throw failure;
  }
  let previousReport = "";
  for (;;) {
    signal?.throwIfAborted();
    if (
      status.upload_id !== uploadId ||
      (status.status === "ready" && status.item == null)
    )
      throw unavailable();
    const report = JSON.stringify([status.steps, status.message]);
    if (previousReport !== report) {
      previousReport = report;
      onWorkflowProgress?.(status.steps, status.message);
    }
    if (status.status === "ready" && status.item != null) return status.item;
    if (status.status === "failed")
      throw new UploadWorkflowFailed(
        status.message || "上传处理失败，请重试。",
      );
    if (status.status !== "processing") throw unavailable();
    await pollDelay(pollInterval, signal);
    const current = await readStatus(false);
    if (!current) throw unavailable();
    status = current;
  }
}

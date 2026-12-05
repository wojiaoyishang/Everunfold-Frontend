import type { readMediaUpload } from "@/core/contracts/settings";
import {
  RequestError,
  type RequestOptions,
  type UploadObservation,
} from "../http/request";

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
  onCheckingReceipt?(): void;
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

function uncertainResponse(error: RequestError) {
  return (
    ["network", "timeout", "invalid"].includes(error.kind) ||
    [408, 499].includes(error.status ?? 0) ||
    (error.status === 400 && error.code == null) ||
    (error.status ?? 0) >= 500
  );
}

/** Reconcile an interrupted request before replaying its original bytes and ID at most once. */
export async function awaitUploadWorkflow<T>(
  uploadId: string,
  start: () => Promise<WorkflowStatus<T>>,
  read: (upload?: UploadObservation) => Promise<WorkflowStatus<T>>,
  {
    signal,
    onWorkflowProgress,
    onCheckingReceipt,
    workflowRetry,
  }: WorkflowRequestOptions = {},
  pollInterval = 1200,
): Promise<T> {
  const readStatus = async (discovery: boolean, upload?: UploadObservation) => {
    let missing = 0;
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      try {
        return await read(upload);
      } catch (failure) {
        if (signal?.aborted) throw failure;
        if (!(failure instanceof RequestError)) throw unavailable();
        if ([401, 403].includes(failure.status ?? 0)) throw failure;

        // An edge 404 cannot establish that the backend has no receipt.
        if (discovery && failure.status === 404 && failure.code === 40432) {
          // The backend has seen the observation even though it has no receipt yet.
          upload = undefined;
          if (++missing === 3) return null;
        } else if (!uncertainResponse(failure)) {
          throw unavailable();
        }
        if (attempt === 2) throw unavailable();
        await pollDelay(pollInterval * (attempt + 1), signal);
      }
    }
  };

  if (workflowRetry === "check") onCheckingReceipt?.();
  let status = workflowRetry
    ? await readStatus(workflowRetry === "check")
    : null;
  for (let attempt = 0; !status; attempt++) {
    signal?.throwIfAborted();
    try {
      status = await start();
    } catch (failure) {
      if (
        signal?.aborted ||
        !(failure instanceof RequestError) ||
        !uncertainResponse(failure)
      )
        throw failure;
      onCheckingReceipt?.();
      status = await readStatus(true, failure.upload);
      if (!status && attempt === 1) throw unavailable();
      if (!status && typeof window !== "undefined") {
        console.info("[Everunfold] 上传未取得回执，正在重传", {
          event: "upload_replay",
          upload_id: uploadId,
        });
      }
    }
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

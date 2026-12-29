import { randomUUID } from "@/core/browser/crypto";
import type { UploadStepLabel } from "@/core/contracts/settings";
import type { UploadProgress } from "../http/upload-transport";
import { RequestError } from "../http/request";
import {
  UploadStatusUnavailable,
  UploadWorkflowFailed,
  type UploadWorkflowStep,
  type UploadWorkflowTracking,
} from "./upload-workflow";
export class InvalidUpload extends Error {}
export type UploadState =
  | "queued"
  | "uploading"
  | "confirming"
  | "saving"
  | "unconfirmed"
  | "done"
  | "failed"
  | "cancelled";
export interface UploadEntry<T> {
  id: string;
  name: string;
  context?: string;
  size: number;
  state: UploadState;
  percent: number | null;
  error?: string;
  retryable?: boolean;
  workflow?: boolean;
  workflowMessage?: string;
  receiptId?: string;
  transferred?: boolean;
  steps?: readonly UploadWorkflowStep[];
  plannedSteps?: readonly UploadStepLabel[];
  result?: T;
}
export type UploadCheckpoint = Pick<
  UploadEntry<unknown>,
  "id" | "name" | "size" | "context" | "receiptId"
>;
interface Job<P> {
  file?: File;
  resumeId?: string;
  context: string;
  payload?: P;
  controller?: AbortController;
  attempted?: boolean;
  receiptSeen?: boolean;
}
interface Handler<T, P> {
  prepare(file: File, context: string): Promise<P>;
  sourceFile?(payload: P): File;
  receiptId?(payload: P): string;
  resume?(
    id: string,
    signal: AbortSignal,
    tracking: UploadWorkflowTracking,
  ): Promise<T>;
  send(
    payload: P,
    signal: AbortSignal,
    progress: (value: UploadProgress) => void,
    tracking: UploadWorkflowTracking,
  ): Promise<T>;
  completed(result: T, entry: { id: string; context: string }): void;
  rejected: string;
  workflow?: boolean;
}

export function uploadInProgress(state: UploadState) {
  return ["queued", "uploading", "confirming", "saving"].includes(state);
}

export function currentUploadStep(steps?: readonly UploadWorkflowStep[]) {
  return steps?.find((step) => step.status === "running");
}

function stepPercent(step?: UploadWorkflowStep) {
  return step?.total != null && step.total > 0 && step.completed != null
    ? Math.max(
        0,
        Math.min(100, Math.floor((step.completed / step.total) * 100)),
      )
    : null;
}

type DisplayUploadStep = Pick<UploadWorkflowStep, "id" | "label" | "status"> &
  Partial<Pick<UploadWorkflowStep, "message" | "completed" | "total">>;

export function uploadStages(
  entry: UploadEntry<unknown>,
  processingStepLabel?: string,
): readonly DisplayUploadStep[] {
  if (!entry.workflow && !processingStepLabel) return [];
  const status: DisplayUploadStep["status"] =
    entry.state === "done"
      ? "succeeded"
      : entry.state === "failed"
        ? "failed"
        : entry.state === "cancelled"
          ? "skipped"
          : "pending";
  const transfer: DisplayUploadStep = {
    id: "transfer",
    label: "上传文件",
    status: entry.transferred
      ? "succeeded"
      : entry.state === "uploading"
        ? "running"
        : status,
  };
  const processing =
    entry.state === "saving"
      ? "running"
      : entry.transferred
        ? status
        : "pending";
  if (!entry.workflow && processingStepLabel)
    return [
      transfer,
      { id: "process", label: processingStepLabel, status: processing },
    ];
  return [
    transfer,
    ...(entry.steps ??
      ([
        {
          id: "store",
          label: "存入媒体库",
          status: entry.state === "done" ? "succeeded" : "pending",
        },
        ...(entry.plannedSteps ?? []).map(({ id, label }) => ({
          id,
          label,
          status:
            status === "skipped" ? ("skipped" as const) : ("pending" as const),
        })),
        {
          id: "link",
          label: "生成资源链接",
          status: entry.state === "done" ? "succeeded" : "pending",
        },
      ] satisfies DisplayUploadStep[])),
  ];
}
/** Each workflow stage gets one share. Transfer percent alone is not overall progress. */
export function uploadProgressPercent(entry: UploadEntry<unknown>) {
  if (entry.state === "done") return 100;
  const stages = uploadStages(entry);
  if (!stages.length) return entry.percent ?? 0;
  const sum = stages.reduce((total, stage) => {
    if (["succeeded", "warning", "skipped"].includes(stage.status))
      return total + 100;
    if (stage.status === "running") return total + (entry.percent ?? 0);
    return total;
  }, 0);
  return Math.min(99, sum / stages.length);
}
/** Shared by every upload surface. Stable payloads survive retries; individual failures are isolated. */
export class UploadQueue<T, P> {
  private entries: UploadEntry<T>[] = [];
  private jobs = new Map<string, Job<P>>();
  private listeners = new Set<() => void>();
  private active = 0;
  private disposed = false;
  constructor(
    private handler: Handler<T, P>,
    private concurrency = 2,
  ) {}
  setCompleted(callback: Handler<T, P>["completed"]) {
    this.handler.completed = callback;
  }
  snapshot = () => this.entries;
  /** Only expose the local file while its job still owns the bytes. */
  previewFile(id: string) {
    return this.jobs.get(id)?.file;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private emit() {
    this.listeners.forEach((listener) => listener());
  }
  private patch(id: string, change: Partial<UploadEntry<T>>) {
    this.entries = this.entries.map((item) =>
      item.id === id ? { ...item, ...change } : item,
    );
    this.emit();
  }
  add(
    files: File[],
    context: string,
    accept?: (entries: readonly UploadEntry<T>[]) => boolean,
  ) {
    if (this.disposed) return;
    const added = files.map((file) => {
      const id = randomUUID();
      return {
        id,
        name: file.name,
        context,
        size: file.size,
        state: "queued" as const,
        percent: null,
        workflow: this.handler.workflow,
      };
    });
    if (!added.length) return added;
    if (accept?.(added) === false) return;
    added.forEach(({ id }, index) =>
      this.jobs.set(id, { file: files[index], context }),
    );
    this.entries = [...this.entries, ...added];
    this.emit();
    this.pump();
    return added;
  }
  /** Restored jobs may only query a receipt. A browser refresh discarded the bytes. */
  restore(records: readonly UploadCheckpoint[]) {
    if (this.disposed || !this.handler.resume) return;
    const seen = new Set(this.entries.map(({ id }) => id));
    for (const record of records) {
      if (seen.has(record.id)) continue;
      seen.add(record.id);
      if (record.receiptId)
        this.jobs.set(record.id, {
          context: record.context ?? "",
          resumeId: record.receiptId,
        });
      this.entries = [
        ...this.entries,
        {
          ...record,
          workflow: true,
          percent: null,
          state: record.receiptId ? "queued" : "failed",
          ...(!record.receiptId && {
            retryable: false,
            error: "文件未传完，请重新选择文件。",
          }),
        },
      ];
    }
    this.emit();
    this.pump();
  }
  retry(id: string) {
    const item = this.entries.find((entry) => entry.id === id);
    const job = this.jobs.get(id);
    if (
      !item ||
      !["failed", "unconfirmed", "cancelled"].includes(item.state) ||
      item.retryable === false ||
      !job
    )
      return;
    this.patch(id, {
      state: "queued",
      error: undefined,
      retryable: undefined,
      percent: null,
      ...(!job.receiptSeen
        ? { transferred: false, steps: undefined, workflowMessage: undefined }
        : {}),
    });
    this.pump();
  }
  cancel(id: string) {
    const item = this.entries.find((entry) => entry.id === id);
    if (!item || !uploadInProgress(item.state)) return;
    this.patch(id, { state: "cancelled", percent: null, retryable: true });
    this.jobs.get(id)?.controller?.abort();
  }
  clearFinished(ids?: string[]) {
    const selected = ids ? new Set(ids) : null;
    const finished = this.entries.filter(
      (item) =>
        !uploadInProgress(item.state) && (!selected || selected.has(item.id)),
    );
    finished.forEach((item) => this.jobs.delete(item.id));
    this.entries = this.entries.filter(
      (item) => !finished.some((entry) => entry.id === item.id),
    );
    this.emit();
  }
  start() {
    this.disposed = false;
    this.pump();
  }
  dispose() {
    this.disposed = true;
    this.entries.forEach((item) => this.cancel(item.id));
  }
  private pump() {
    if (this.disposed) return;
    while (this.active < this.concurrency) {
      const entry = this.entries.find(
        (item) =>
          item.state === "queued" && !this.jobs.get(item.id)?.controller,
      );
      if (!entry) break;
      this.active++;
      void this.run(entry.id);
    }
  }
  private async run(id: string) {
    const job = this.jobs.get(id)!;
    const controller = new AbortController();
    job.controller = controller;
    this.patch(id, {
      state: job.receiptSeen
        ? "saving"
        : job.resumeId
          ? "confirming"
          : "uploading",
      percent: null,
    });
    try {
      const workflowRetry = job.receiptSeen
        ? "resume"
        : job.attempted
          ? "check"
          : undefined;
      const tracking: UploadWorkflowTracking = {
        workflowRetry,
        onCheckingReceipt: () => {
          if (!controller.signal.aborted)
            this.patch(id, { state: "confirming", percent: null });
        },
        onWorkflowProgress: (steps, workflowMessage) => {
          if (controller.signal.aborted) return;
          job.receiptSeen = true;
          this.patch(id, {
            state: "saving",
            transferred: true,
            steps,
            workflowMessage,
            percent: stepPercent(currentUploadStep(steps)),
          });
        },
      };
      let result: T;
      if (job.resumeId && this.handler.resume) {
        result = await this.handler.resume(
          job.resumeId,
          controller.signal,
          tracking,
        );
      } else {
        if (!job.file) throw new InvalidUpload("请重新选择文件。");
        job.payload ??= await this.handler.prepare(job.file, job.context);
        if (this.handler.sourceFile)
          job.file = this.handler.sourceFile(job.payload);
        if (controller.signal.aborted) return;
        if (this.handler.receiptId)
          this.patch(id, { receiptId: this.handler.receiptId(job.payload) });
        job.attempted = this.handler.workflow;
        result = await this.handler.send(
          job.payload,
          controller.signal,
          (value) => {
            if (!controller.signal.aborted)
              this.patch(id, {
                state: value.complete
                  ? this.handler.workflow
                    ? "confirming"
                    : "saving"
                  : "uploading",
                percent: value.total
                  ? Math.min(
                      100,
                      Math.floor((value.loaded / value.total) * 100),
                    )
                  : null,
                transferred: Boolean(value.complete),
              });
          },
          tracking,
        );
      }
      if (controller.signal.aborted) return;
      this.patch(id, {
        state: "done",
        percent: 100,
        transferred: true,
        result,
      });
      this.jobs.delete(id);
      this.handler.completed(result, { id, context: job.context });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof UploadWorkflowFailed) {
          job.payload = undefined;
          job.attempted = false;
          job.receiptSeen = false;
        }
        const rejected =
          (job.resumeId !== undefined &&
            error instanceof UploadWorkflowFailed) ||
          error instanceof InvalidUpload ||
          (error instanceof RequestError &&
            [400, 401, 403, 409, 410, 413, 415, 422].includes(
              error.status ?? 0,
            ));
        if (rejected) this.jobs.delete(id);
        let message = rejected ? this.handler.rejected : "上传未完成，请重试";
        if (
          error instanceof InvalidUpload ||
          error instanceof UploadWorkflowFailed ||
          error instanceof UploadStatusUnavailable
        )
          message = error.message;
        if (error instanceof RequestError) {
          if (error.publicMessage) message = error.publicMessage;
          else if (error.status === 401) message = "登录状态已失效，请重新登录";
          else if (error.status === 403)
            message = "没有上传权限，请检查登录状态和账号权限。";
          else if (error.status === 413)
            message = "文件超过上传服务允许的大小。";
          else if (error.kind === "timeout")
            message = "上传长时间没有进展或未收到回执，请重试。";
          else if (error.kind === "network")
            message = "上传连接中断，请检查网络后重试。";
          else if (error.status && error.status >= 500)
            message = "上传服务暂时不可用，请稍后重试。";
        }
        this.patch(id, {
          state:
            error instanceof UploadStatusUnavailable ? "unconfirmed" : "failed",
          percent: null,
          retryable: !rejected,
          error: message,
        });
      }
    } finally {
      job.controller = undefined;
      this.active--;
      this.pump();
    }
  }
}

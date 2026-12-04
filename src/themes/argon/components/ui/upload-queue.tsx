"use client";
import { UiText, useT } from "@/core/i18n/provider";

import {
  currentUploadStep,
  uploadInProgress,
  uploadStages,
  type UploadEntry,
  type UploadQueue,
} from "@/core/media/upload-queue";
import { Button } from "./primitives";
import { Icon } from "../icon";
import { formatBytes } from "@/core/media/image-editor";
export type UploadSelectionState =
  "selected" | "excluded" | "limit" | undefined;

const stepStatusLabels = {
  pending: "待开始",
  running: "进行中",
  succeeded: "已完成",
  failed: "失败",
  warning: "失败，已继续",
  skipped: "未执行",
};

export function uploadStepDetail(
  step: ReturnType<typeof uploadStages>[number],
  t: ReturnType<typeof useT>,
) {
  const count =
    step.completed != null && step.total != null && step.total > 0
      ? ` ${step.completed}/${step.total}`
      : "";
  return t(stepStatusLabels[step.status]) + count;
}

export function UploadQueueView<T extends object>({
  items,
  queue,
  onClear,
  onSelect,
  selectionState,
  completedLabel,
  processingLabel = "正在保存",
  processingStepLabel,
}: {
  items: UploadEntry<T>[];
  queue: Pick<UploadQueue<T, unknown>, "retry" | "cancel" | "clearFinished">;
  onClear?: () => void;
  onSelect?: (result: T) => void;
  selectionState?: (result: T) => UploadSelectionState;
  completedLabel?: string;
  processingLabel?: string;
  processingStepLabel?: string;
}) {
  const t = useT();
  if (!items.length) return null;
  const complete = items.filter((item) => item.state === "done").length;
  return (
    <section className="admin-upload-queue" aria-label={t("上传队列")}>
      <div className="admin-upload-queue-heading">
        <span>
          <UiText text="上传文件" />{" "}
          <small>
            {complete} / {items.length}
          </small>
        </span>
        {items.some((item) => !uploadInProgress(item.state)) && (
          <Button
            className="admin-upload-text-button"
            onClick={onClear ?? (() => queue.clearFinished())}
          >
            <UiText text="清除已结束" />
          </Button>
        )}
      </div>
      <div className="admin-upload-entries">
        {items.map((item) => {
          const selected = item.result
            ? selectionState?.(item.result)
            : undefined;
          const active = uploadInProgress(item.state);
          const stopWaiting =
            item.workflow && (item.state === "confirming" || item.transferred);
          const step = currentUploadStep(item.steps);
          const stages = uploadStages(item, processingStepLabel);
          const hasWarning = stages.some((stage) => stage.status === "warning");
          const label =
            item.state === "done"
              ? hasWarning
                ? "上传完成，部分步骤失败"
                : (completedLabel ??
                  (item.result && "reused" in item.result && item.result.reused
                    ? "已复用"
                    : item.workflow
                      ? "上传完成"
                      : "已上传"))
              : item.state === "queued"
                ? "等待上传"
                : item.state === "confirming"
                  ? "等待服务器确认"
                  : item.state === "saving"
                    ? item.workflowMessage ||
                      step?.message ||
                      step?.label ||
                      (item.steps
                        ? "等待上传处理"
                        : item.workflow
                          ? "等待服务器确认"
                          : processingLabel)
                    : item.state === "failed" || item.state === "unconfirmed"
                      ? item.error
                      : item.state === "cancelled"
                        ? stopWaiting
                          ? "已停止等待，可继续查询"
                          : "已停止，可重试"
                        : item.percent === null
                          ? "正在上传"
                          : `${item.percent}%`;
          return (
            <div
              key={item.id}
              className="admin-upload-entry"
              data-state={item.state}
              data-warning={hasWarning || undefined}
            >
              <Icon
                name={
                  item.state === "failed" || hasWarning
                    ? "warning"
                    : item.state === "done"
                      ? "check"
                      : "upload"
                }
              />
              <div className="admin-upload-entry-body">
                <div className="admin-upload-entry-title">
                  <span title={item.name}>{item.name}</span>
                </div>
                <span className="admin-upload-status" role="status">
                  {label && <UiText text={label} />}
                </span>
                {!!stages.length && (
                  <ol aria-label={t("上传步骤")} className="admin-upload-steps">
                    {stages.map((stage) => (
                      <li key={stage.id} data-status={stage.status}>
                        <span>
                          <UiText text={stage.label} />
                        </span>
                        <small>{uploadStepDetail(stage, t)}</small>
                        {stage.message && stage.message !== label && (
                          <span className="admin-upload-step-message">
                            <UiText text={stage.message} />
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {active && (
                  <div
                    className="admin-upload-progress"
                    role="progressbar"
                    aria-label={t("{name} 上传进度", { name: item.name })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.percent ?? undefined}
                    data-indeterminate={item.percent === null}
                  >
                    <span
                      style={
                        item.percent === null
                          ? undefined
                          : { width: `${item.percent}%` }
                      }
                    />
                  </div>
                )}
              </div>
              <div className="admin-upload-entry-meta">
                <small>{formatBytes(item.size)}</small>
                {active ? (
                  <Button
                    className="admin-icon-button"
                    aria-label={t(
                      stopWaiting ? "停止等待 {name}" : "停止上传 {name}",
                      { name: item.name },
                    )}
                    title={t(stopWaiting ? "停止等待" : "停止上传")}
                    onClick={() => queue.cancel(item.id)}
                  >
                    <Icon name="close" />
                  </Button>
                ) : item.state === "done" && onSelect && item.result ? (
                  <Button
                    className="admin-upload-text-button"
                    disabled={selected === "excluded" || selected === "limit"}
                    onClick={() => onSelect(item.result!)}
                  >
                    <UiText
                      text={
                        selected === "selected"
                          ? "取消选择"
                          : selected === "excluded"
                            ? "已添加"
                            : "选择"
                      }
                    />
                  </Button>
                ) : (
                  item.retryable && (
                    <Button
                      className="admin-upload-text-button"
                      onClick={() => queue.retry(item.id)}
                    >
                      <UiText text="重试" />
                    </Button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

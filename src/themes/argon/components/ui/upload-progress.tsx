"use client";
import { UiText, useT } from "@/core/i18n/provider";
import type { uploadStages } from "@/core/media/upload-queue";

const stepStatusLabels = {
  pending: "待开始",
  running: "进行中",
  succeeded: "已完成",
  failed: "失败",
  warning: "失败，已继续",
  skipped: "未执行",
};

export function UploadProgress({
  name,
  stages,
  summary,
  percent,
}: {
  name: string;
  stages: ReturnType<typeof uploadStages>;
  summary?: string;
  percent?: number | null;
}) {
  const t = useT();
  return (
    <>
      {!!stages.length && (
        <ol aria-label={t("上传步骤")} className="admin-upload-steps">
          {stages.map((stage) => (
            <li key={stage.id} data-status={stage.status}>
              <span>
                <UiText text={stage.label} />
              </span>
              <small>
                {t(stepStatusLabels[stage.status])}
                {stage.completed != null &&
                  stage.total != null &&
                  stage.total > 0 &&
                  ` ${stage.completed}/${stage.total}`}
              </small>
              {stage.message && stage.message !== summary && (
                <span className="admin-upload-step-message">
                  <UiText text={stage.message} />
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {percent !== undefined && (
        <div
          className="admin-upload-progress"
          role="progressbar"
          aria-label={t("{name} 上传进度", { name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          data-indeterminate={percent === null}
        >
          <span
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      )}
    </>
  );
}

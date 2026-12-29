"use client";
import { useEffect, useRef } from "react";
import type { InlineImageUploads } from "@/core/content-management/use-inline-image-uploads";
import { useT } from "@/core/i18n/provider";
import {
  currentUploadStep,
  uploadInProgress,
  uploadStages,
  uploadProgressPercent,
} from "@/core/media/upload-queue";
import { useToast } from "../../components/ui/toast/toast-provider";
import { UploadProgress } from "../../components/ui/upload-progress";
/** Adapts the existing queue; notifications never own transfer or write article content. */
export function InlineUploadToasts({
  uploads,
}: {
  uploads: InlineImageUploads;
}) {
  const toast = useToast();
  const t = useT();
  const hidden = useRef(new Set<string>());
  const previous = useRef(new Map<string, string>());
  useEffect(() => {
    const current = new Set(
      uploads.entries.map((entry) => "inline-image:" + entry.id),
    );
    for (const id of previous.current.keys()) {
      if (!current.has(id)) {
        previous.current.delete(id);
        toast.remove(id);
      }
    }
    for (const entry of uploads.entries) {
      const id = "inline-image:" + entry.id;
      if (hidden.current.has(id)) continue;
      const stages = uploadStages(entry);
      const step = currentUploadStep(entry.steps);
      const warning = stages.some((stage) => stage.status === "warning");
      const active = uploadInProgress(entry.state);
      const done = entry.state === "done";
      const headline = done
        ? warning
          ? "图片已插入，部分步骤失败"
          : entry.result?.reused
            ? "图片已复用"
            : "图片已插入"
        : entry.state === "confirming"
          ? "等待服务器确认"
          : entry.state === "unconfirmed"
            ? "暂时无法确认上传结果"
            : entry.state === "saving"
              ? entry.workflowMessage ||
                step?.label ||
                (entry.steps ? "等待上传处理" : "等待服务器确认")
              : entry.state === "queued"
                ? "等待上传图片"
                : entry.state === "failed"
                  ? "图片上传失败"
                  : entry.state === "cancelled"
                    ? entry.transferred
                      ? "已停止等待，可继续查询"
                      : "图片上传已停止"
                    : "正在上传图片";
      const summary = entry.error || entry.workflowMessage;
      const title = t(headline);
      const description =
        summary && summary !== headline
          ? `${entry.name} · ${t(summary)}`
          : entry.name;
      const signature = JSON.stringify([
        entry.state,
        entry.percent,
        entry.retryable,
        entry.transferred,
        title,
        description,
        stages,
      ]);
      if (previous.current.get(id) === signature) continue;
      previous.current.set(id, signature);
      toast.show({
        id,
        category: "inline-upload",
        placement: "top-center",
        title,
        description,
        details: (
          <UploadProgress
            name={entry.name}
            stages={stages}
            summary={summary || headline}
            percent={active ? entry.percent : undefined}
          />
        ),
        tone: active
          ? "loading"
          : done
            ? warning
              ? "info"
              : "success"
            : entry.state === "unconfirmed"
              ? "info"
              : "error",
        duration: done ? (warning ? 9000 : 3500) : 0,
        expandable: true,
        onDismiss: () => {
          hidden.current.add(id);
        },
        progress: active ? uploadProgressPercent(entry) : undefined,
        actions: active
          ? [
              {
                label: t(
                  entry.transferred || entry.state === "confirming"
                    ? "停止等待"
                    : "停止",
                ),
                onClick: () => uploads.queue.cancel(entry.id),
              },
            ]
          : done
            ? []
            : [
                ...(entry.retryable
                  ? [
                      {
                        label: t("重试"),
                        onClick: () => uploads.queue.retry(entry.id),
                      },
                    ]
                  : []),
                {
                  label: t("移除占位"),
                  onClick: () => {
                    uploads.remove(entry.id, entry.context!);
                    uploads.queue.clearFinished([entry.id]);
                    toast.dismiss(id);
                  },
                },
              ],
      });
    }
  }, [uploads, toast, t]);
  useEffect(() => {
    const active = previous.current;
    return () => {
      for (const id of active.keys()) toast.remove(id);
      active.clear();
    };
  }, [toast]);
  return null;
}

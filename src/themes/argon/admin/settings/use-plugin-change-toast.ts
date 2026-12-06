"use client";
import { useId, useLayoutEffect, useRef } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { useT } from "@/core/i18n/provider";
import {
  pluginChangeNotice,
  pluginChangeProgress,
  type usePluginChange,
} from "@/core/plugins/use-plugin-change";
import {
  readBackendActivationReport,
  type BackendActivation,
} from "@/core/plugins/activation-report";
import { useToast } from "../../components/ui/toast/toast-provider";

export function usePluginChangeToast() {
  const t = useT();
  const toast = useToast();
  const id = useId();
  const { baseUrl } = useAdminRequest();
  const watcher = useRef<AbortController | null>(null);
  const placement = { id, placement: "top-center" } as const;
  useLayoutEffect(
    () => () => {
      watcher.current?.abort();
      toast.remove(id);
    },
    [toast, id, baseUrl],
  );

  function showBackendStatus(backend: BackendActivation, title: string) {
    const controller = new AbortController();
    watcher.current = controller;
    const deadline = performance.now() + 12_000;
    let timer: ReturnType<typeof setTimeout>;
    controller.signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    async function update() {
      const report = await readBackendActivationReport(
        baseUrl,
        backend,
        controller.signal,
      );
      // A newer operation or a dismissed toast owns its own feedback.
      if (
        controller.signal.aborted ||
        !toast.snapshot().some((entry) => entry.id === id && !entry.closing)
      )
        return;
      const description = [
        t(
          report.apiReady === undefined
            ? "状态待确认"
            : report.apiReady
              ? "插件已加载"
              : "等待插件加载",
        ),
        report.nodes &&
          t("{applied}/{total} 节点已应用", {
            applied: report.nodes.applied,
            total: report.nodes.total,
          }),
        report.workerOnline !== undefined &&
          t("后台任务 Worker") +
            " · " +
            t("{count} 个进程在线", { count: report.workerOnline }),
      ]
        .filter(Boolean)
        .join(" · ");
      const failed = report.sync === "blocked" || report.sync === "failed";
      const checking =
        !failed && !report.finished && performance.now() < deadline;
      toast.show({
        ...placement,
        title,
        description: failed
          ? [
              description,
              t(
                report.sync === "failed"
                  ? "投递失败"
                  : "站点配置已更改，请核对插件状态。",
              ),
            ].join(" · ")
          : description,
        tone: report.finished && !failed ? "success" : "info",
        progress: checking
          ? report.nodes && report.nodes.applied < report.nodes.total
            ? (report.nodes.applied / report.nodes.total) * 100
            : null
          : undefined,
        duration: 6500,
      });
      if (checking) timer = setTimeout(() => void update(), 2000);
    }
    void update();
  }

  return (change: ReturnType<typeof usePluginChange>, node: string) => {
    return change.apply(
      (phase, workers) => {
        watcher.current?.abort();
        toast.show({
          ...placement,
          title: t(pluginChangeProgress[phase]),
          description: workers
            ? t("已确认 {ready}/{total} 个工作进程", workers)
            : undefined,
          tone: "loading",
          progress: workers?.total
            ? (workers.ready / workers.total) * 100
            : null,
          duration: 0,
          dismissible: false,
        });
      },
      (result) => {
        if ("error" in result) {
          toast.show({
            ...placement,
            title: result.error,
            tone: "error",
            duration: 7500,
          });
          return;
        }
        const { outcome, backend } = result;
        const title = t(pluginChangeNotice[outcome], { node });
        const waiting = outcome === "pending" || outcome === "blocked";
        toast.show({
          ...placement,
          title,
          tone: waiting ? "info" : "success",
          duration: waiting ? 7500 : 4500,
        });
        if (backend) showBackendStatus(backend, title);
      },
    );
  };
}

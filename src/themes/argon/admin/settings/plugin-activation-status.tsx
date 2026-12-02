"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { UiText, useT } from "@/core/i18n/provider";
import {
  readPluginActivationReport,
  type PluginActivationReport,
} from "@/core/plugins/activation-report";
import type { PluginActivation } from "@/core/plugins/use-plugin-change";
import { Modal } from "../../components/ui/modal";
import styles from "./plugin-activation-status.module.css";

function StatusRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <dt>
        <UiText text={label} />
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function ReportRows({ report }: { report: PluginActivationReport }) {
  const t = useT();
  if (report.scope === "frontend") {
    const { status, workers } = report.application;
    return (
      <>
        <StatusRow label="节点同步">
          {t(
            report.problem ||
              (status === "applied"
                ? "已应用"
                : status === "blocked"
                  ? "当前节点或策略与此次启用不符"
                  : "等待应用"),
          )}
        </StatusRow>
        <StatusRow label="前端 Worker">
          {workers
            ? t("已确认 {ready}/{total} 个工作进程", workers)
            : t("尚未确认")}
        </StatusRow>
      </>
    );
  }
  const {
    apiReady,
    sync,
    nodes,
    workerOnline,
    schedulerOnline,
    usesScheduler,
  } = report;
  const processCount = (online?: number) =>
    online === undefined
      ? t("心跳数据暂不可用")
      : t("{count} 个进程在线", { count: online });
  return (
    <>
      <StatusRow label="当前后端 API 实例">
        {t(
          apiReady === undefined
            ? "状态待确认"
            : apiReady
              ? "插件已加载"
              : "等待插件加载",
        )}
      </StatusRow>
      <StatusRow label="前端节点同步">
        {nodes
          ? nodes.total
            ? t("{applied}/{total} 节点已应用", {
                applied: nodes.applied,
                total: nodes.total,
              })
            : t("尚未配置前端节点。")
          : t(
              sync === "blocked"
                ? "站点配置已更改，请核对插件状态。"
                : sync === "pending"
                  ? "等待投递"
                  : "暂时无法确认同步状态",
            )}
        {nodes?.failed.length ? (
          <small>
            {t("投递失败")} · {nodes.failed.join("、")}
          </small>
        ) : null}
      </StatusRow>
      <StatusRow label="后台任务 Worker">
        {processCount(workerOnline)}
        <small>{t("Worker 按需加载任务插件，此处显示进程心跳。")}</small>
      </StatusRow>
      {usesScheduler && (
        <StatusRow label="后台调度器">
          {processCount(schedulerOnline)}
        </StatusRow>
      )}
    </>
  );
}

export function PluginActivationStatus({
  activation,
  onClose,
}: {
  activation: PluginActivation;
  onClose: () => void;
}) {
  const t = useT();
  const [closing, setClosing] = useState(false);
  const [sample, setSample] = useState<{
    report?: PluginActivationReport;
    unavailable?: boolean;
  }>();
  const returnFocus = useRef(activation.returnFocus ?? null);
  useEffect(() => {
    if (
      activation.phase !== "submitted" ||
      activation.revision === undefined ||
      closing
    )
      return;
    const revision = activation.revision;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function refresh() {
      try {
        const report = await readPluginActivationReport(
          activation,
          revision,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setSample({ report });
        if (report.finished) return;
      } catch {
        if (controller.signal.aborted) return;
        setSample((previous) => ({
          report: previous?.report,
          unavailable: true,
        }));
      }
      // Keep watching offline nodes while the dialog is open, with a slower cadence after startup.
      timer = setTimeout(refresh, ++attempts < 6 ? 1500 : 5000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [activation, closing]);
  return (
    <Modal
      title={t("启用 {name}", { name: activation.title })}
      className={styles.dialog}
      closeLabel="关闭"
      returnFocus={returnFocus}
      onClose={() => setClosing(true)}
      closing={closing}
      onExited={onClose}
    >
      <div className={styles.body}>
        <p className={styles.scope}>
          {activation.targetNode
            ? t("前端节点 · {node}", { node: activation.targetNode })
            : t("后端全站")}
        </p>
        {activation.phase === "failed" ? (
          <p role="alert">{activation.error}</p>
        ) : (
          <div role="status">
            <dl className={styles.rows}>
              <StatusRow label="插件设置">
                {activation.phase === "applying"
                  ? t("正在保存插件设置…")
                  : activation.revision === undefined
                    ? t("已保存。")
                    : t("已保存版本 {revision}", {
                        revision: activation.revision,
                      })}
              </StatusRow>
              {sample?.report && <ReportRows report={sample.report} />}
            </dl>
            {activation.phase === "submitted" &&
              (!sample?.report || sample.unavailable) && (
                <p className={styles.note}>
                  {t(
                    sample?.unavailable || activation.revision === undefined
                      ? "暂时无法确认同步状态"
                      : "正在确认同步状态…",
                  )}
                </p>
              )}
          </div>
        )}
      </div>
    </Modal>
  );
}

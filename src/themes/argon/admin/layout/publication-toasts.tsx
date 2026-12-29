"use client";
import { useEffect, useEffectEvent } from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import {
  readPublicationWorkflow,
  retryPublicationStep,
  type PublicationWorkflow,
} from "@/core/contracts/content-admin";
import {
  observePublications,
  setPublicationPending,
  type PublicationEvent,
} from "@/core/content-management/publication-events";
import { RequestError } from "@/core/http/request";
import { useT } from "@/core/i18n/provider";
import { useToast } from "../../components/ui/toast/toast-provider";
import { cacheStatusLabels } from "../components/content-cache-card";
import styles from "./publication-toasts.module.css";

const statuses = {
  waiting: "等待中",
  running: "执行中",
  delivered: "已完成",
  failed: "失败",
  retrying: "正在重试",
  skipped: "已跳过",
};
function Details({
  data,
  action,
}: {
  data: PublicationWorkflow;
  action: string;
}) {
  const t = useT();
  return (
    <div className={styles.list}>
      <div>
        <strong>{t(action)}</strong>
        <span>{t("已完成")}</span>
      </div>
      <div>
        <strong>{t("同步前端")}</strong>
        <span>
          {data.nodes.filter((n) => n.state === "applied").length} /{" "}
          {data.nodes.length}
        </span>
      </div>
      {data.nodes.map((n) => (
        <div key={n.node_id} className={styles.node}>
          <bdi>{n.node_id}</bdi>
          <span data-state={n.state}>{t(cacheStatusLabels[n.state])}</span>
        </div>
      ))}
      {data.steps.map((s) => (
        <div key={s.id}>
          <strong>{t(s.title)}</strong>
          <span data-state={s.status}>
            {t(statuses[s.status])}
            {s.total > 1 ? " · " + s.completed + "/" + s.total : ""}
          </span>
          {s.message && <small>{t(s.message)}</small>}
        </div>
      ))}
    </div>
  );
}
export function PublicationToasts() {
  const toast = useToast();
  const { baseUrl, csrfToken } = useAdminRequest();
  const account = useAdminAccount();
  const translate = useT();
  const text = useEffectEvent((s: string) => translate(s));
  useEffect(() => {
    const jobs = new Map<string, AbortController>();
    const reopen = new Map<string, () => void>();
    const stop = observePublications((event: PublicationEvent) => {
      const { id, state, query } = event;
      if (state === "inspect" && reopen.has(id)) {
        reopen.get(id)?.();
        return;
      }
      jobs.get(id)?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      jobs.set(id, controller);
      const title = event.title || text("未命名");
      let hidden = false;
      const common = {
        id,
        title,
        placement: "top-center" as const,
        category: "publication",
        onDismiss: () => {
          hidden = true;
          if (!reopen.has(id)) controller.abort();
        },
      };
      signal.addEventListener(
        "abort",
        () => {
          setPublicationPending(id, false);
          reopen.delete(id);
          jobs.delete(id);
        },
        { once: true },
      );
      if (state === "writing") {
        toast.show({
          ...common,
          description: text(event.action) + "…",
          tone: "loading",
          progress: 5,
        });
        return;
      }
      if (state === "uncertain") {
        toast.show({
          ...common,
          description: text("未确认提交结果，请检查编辑器提示"),
          tone: "info",
          duration: 6000,
        });
        return;
      }
      const heading =
        state === "inspect" ? title : title + " · " + text(event.action);
      if (!query) {
        toast.show({
          ...common,
          title: heading,
          tone: "success",
          duration: 4000,
        });
        return;
      }
      let errors = 0;
      let reading = false;
      let last: Parameters<typeof toast.show>[0];
      const display = (message: typeof last) => {
        last = message;
        if (!hidden) toast.show(message);
      };
      const track = (pending: boolean) => {
        setPublicationPending(id, pending);
        if (pending)
          reopen.set(id, () => {
            hidden = false;
            toast.show(last);
          });
        else {
          reopen.delete(id);
          if (hidden) controller.abort();
        }
      };
      let timer: ReturnType<typeof setTimeout>;
      const poll = async (step?: string) => {
        if (reading || signal.aborted) return;
        reading = true;
        clearTimeout(timer);
        if (step || state === "committed" || query.workflow_id) track(true);
        if (step)
          display({
            ...last,
            tone: "loading",
            progress: null,
            actions: [],
            description: text("正在重试"),
          });
        try {
          const { data } = await (
            step ? retryPublicationStep : readPublicationWorkflow
          )(baseUrl, { ...query, step }, csrfToken, { signal });
          if (signal.aborted) return;
          query.workflow_id = data.workflow_id;
          errors = 0;
          const { nodes, steps } = data;
          const applied = nodes.filter((n) => n.state === "applied").length;
          const pending = nodes.some((n) =>
            ["pending", "retrying", "unqueued"].includes(n.state),
          );
          const issue =
            !nodes.length ||
            nodes.some((n) => ["failed", "not_configured"].includes(n.state));
          const failed = steps.filter((s) => s.status === "failed");
          const active = steps.find(
            (s) => !["delivered", "skipped", "failed"].includes(s.status),
          );
          const busy =
            pending ||
            steps.some(
              (s) =>
                s.status === "running" ||
                s.status === "retrying" ||
                (!issue && s.status === "waiting"),
            );
          track(busy);
          const description = issue
            ? text(nodes.length ? "前端同步异常" : "未启用同步节点")
            : pending
              ? text("正在同步前端") + " · " + applied + " / " + nodes.length
              : failed.length
                ? text(failed[0].title) + " · " + text("失败")
                : active
                  ? text(active.title) + " · " + text(statuses[active.status])
                  : text("前端已同步");
          display({
            ...common,
            title: heading,
            description,
            expandable: true,
            details: <Details data={data} action={event.action} />,
            tone:
              issue || failed.length ? "info" : busy ? "loading" : "success",
            progress: busy
              ? Math.min(
                  98,
                  (100 *
                    (1 +
                      applied +
                      steps.reduce(
                        (sum, step) =>
                          sum +
                          (["delivered", "skipped"].includes(step.status)
                            ? 1
                            : step.total > 0
                              ? Math.max(
                                  0,
                                  Math.min(1, step.completed / step.total),
                                )
                              : 0),
                        0,
                      ))) /
                    (1 + nodes.length + steps.length),
                )
              : undefined,
            duration:
              issue || failed.length || busy || state === "inspect" ? 0 : 4000,
            actions:
              !busy && data.can_retry
                ? failed.map((s) => ({
                    label: text("重试") + " · " + text(s.title),
                    onClick: () => void poll(s.id),
                  }))
                : [],
          });
          if (busy)
            timer = setTimeout(
              () => void poll(),
              document.hidden ? 10000 : 2000,
            );
        } catch (error) {
          if (signal.aborted) return;
          const unavailable =
            error instanceof RequestError &&
            [401, 403, 404].includes(error.status ?? 0);
          if (unavailable) track(false);
          display({
            ...common,
            title: heading,
            tone: "info",
            duration: 0,
            description: text("同步待确认"),
            actions: [{ label: text("刷新状态"), onClick: () => void poll() }],
          });
          if (!unavailable && (reopen.has(id) || errors < 3))
            timer = setTimeout(
              () => void poll(),
              Math.min(30000, 4000 * 2 ** Math.min(errors++, 3)),
            );
        } finally {
          reading = false;
        }
      };
      signal.addEventListener("abort", () => clearTimeout(timer), {
        once: true,
      });
      display({
        ...common,
        title: heading,
        description: text("确认同步中"),
        tone: "loading",
        progress: null,
      });
      void poll();
    });
    return () => {
      stop();
      for (const [id, job] of jobs) {
        job.abort();
        toast.remove(id);
      }
    };
  }, [baseUrl, csrfToken, account.id, toast]);
  return null;
}

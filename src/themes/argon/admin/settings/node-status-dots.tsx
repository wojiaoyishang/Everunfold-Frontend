"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import type { DeliveryState, NodePresence } from "@/core/contracts/settings";
import { useT } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import styles from "./node-status-dots.module.css";

export type StatusDot = {
  id: string;
  label: string;
  tone: "good" | "waiting" | "failed" | "muted";
  detail?: string;
};
export const presenceLabels: Record<NodePresence["state"], string> = {
  online: "在线",
  offline: "离线",
  stale: "待复核",
  rejected: "鉴权异常",
  disabled: "已停用",
  unknown: "尚未确认",
  unconfigured: "未绑定",
};

export function NodeStatusDots({
  items,
  summary,
}: {
  items: StatusDot[];
  summary: string;
}) {
  const managed = useManagedNode(),
    t = useT(),
    id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const sorted = [...items].sort(
    (a, b) =>
      Number(b.id === managed?.selected) - Number(a.id === managed?.selected) ||
      a.id.localeCompare(b.id),
  );
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  if (!items.length) return null;
  const displayed = open === "*" ? sorted : sorted.filter((n) => n.id === open);
  return (
    <div
      className={styles.group}
      ref={root}
      onPointerLeave={(e) => {
        if (
          e.pointerType === "mouse" &&
          !root.current?.contains(document.activeElement)
        )
          setOpen(null);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(null);
      }}
    >
      <div className={styles.stack}>
        {sorted.slice(0, 4).map((n) => (
          <Button
            type="button"
            key={n.id}
            className={styles.dot}
            data-tone={n.tone}
            data-selected={n.id === managed?.selected || undefined}
            aria-label={n.id + " · " + n.label}
            aria-expanded={open === n.id}
            aria-controls={id}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") setOpen(n.id);
            }}
            onFocus={() => setOpen(n.id)}
            onClick={() => setOpen(n.id)}
          />
        ))}
      </div>
      <Button
        type="button"
        className={styles.summary}
        onClick={() => setOpen(open === "*" ? null : "*")}
        aria-expanded={open === "*"}
        aria-controls={id}
      >
        {sorted.length > 4 && "+" + (sorted.length - 4) + " · "}
        {summary}
      </Button>
      {open && (
        <div
          id={id}
          className={styles.popover}
          role="region"
          aria-label={t("节点状态")}
        >
          {displayed.map((n) => {
            const presence = managed?.nodes.find((x) => x.node_id === n.id);
            return (
              <div key={n.id}>
                <strong>
                  {n.id}
                  {n.id === managed?.selected && (
                    <small> · {t("当前节点")}</small>
                  )}
                </strong>
                <span>
                  {n.label}
                  {presence &&
                    " · " +
                      t(
                        managed?.error
                          ? "状态未更新"
                          : presenceLabels[presence.state],
                      )}
                </span>
                {n.detail && <small>{n.detail}</small>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
export function DeliveryDots({ rows }: { rows: DeliveryState[] }) {
  const t = useT();
  const labels = {
    applied: "已应用",
    pending: "等待投递",
    failed: "投递失败",
    not_configured: "未配置",
  };
  const active = rows.filter((n) => n.enabled);
  return (
    <NodeStatusDots
      summary={t("{applied}/{total} 节点已应用", {
        applied: active.filter((n) => n.status === "applied").length,
        total: active.length,
      })}
      items={active.map((n) => ({
        id: n.node_id,
        label: t(labels[n.status]),
        tone:
          n.status === "applied"
            ? "good"
            : n.status === "failed"
              ? "failed"
              : n.status === "pending"
                ? "waiting"
                : "muted",
        detail: [
          t("目标版本") + " " + n.desired_revision,
          t("已应用版本") + " " + (n.applied_revision ?? "—"),
          n.applied_at && new Date(n.applied_at).toLocaleString(),
          n.error,
        ]
          .filter(Boolean)
          .join(" · "),
      }))}
    />
  );
}

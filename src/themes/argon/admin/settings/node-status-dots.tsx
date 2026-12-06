"use client";
import { adminDateTime } from "@/core/date-time";
import { useId, useState } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import type { DeliveryState, NodePresence } from "@/core/contracts/settings";
import { useT } from "@/core/i18n/provider";
import { Button, Popover } from "../../components/ui/primitives";
import { useAnchoredPopover } from "../../components/ui/use-anchored-popover";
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
  const [active, setActive] = useState("*");
  const { trigger, panel, open, ready, onBeforeToggle, onToggle } =
    useAnchoredPopover(300);
  const showNode = (node: string) => {
    setActive(node);
    panel.current?.showPopover();
  };
  const sorted = [...items].sort(
    (a, b) =>
      Number(b.id === managed?.selected) - Number(a.id === managed?.selected) ||
      a.id.localeCompare(b.id),
  );
  if (!items.length) return null;
  const displayed =
    active === "*" ? sorted : sorted.filter((n) => n.id === active);
  return (
    <div
      className={styles.group}
      onPointerLeave={(e) => {
        if (
          e.pointerType === "mouse" &&
          !e.currentTarget.contains(e.currentTarget.ownerDocument.activeElement)
        )
          panel.current?.hidePopover();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget))
          panel.current?.hidePopover();
      }}
    >
      <div className={styles.stack}>
        {sorted.slice(0, 4).map((n) => (
          <Button
            type="button"
            key={n.id}
            className={styles.dot}
            data-tone={n.tone}
            aria-label={n.id + " · " + n.label}
            aria-expanded={open && active === n.id}
            aria-controls={id}
            disabled={!ready}
            popoverTarget={id}
            popoverTargetAction="show"
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") showNode(n.id);
            }}
            onFocus={() => showNode(n.id)}
            onClick={() => setActive(n.id)}
          />
        ))}
      </div>
      <Button
        type="button"
        className={styles.summary}
        ref={trigger}
        disabled={!ready}
        popoverTarget={id}
        onClick={(event) => {
          // From an individual node, expand to every node in the already open panel.
          if (open && active !== "*") event.preventDefault();
          setActive("*");
        }}
        aria-expanded={open && active === "*"}
        aria-controls={id}
      >
        {sorted.length > 4 && "+" + (sorted.length - 4) + " · "}
        {summary}
      </Button>
      <Popover
        ref={panel}
        id={id}
        className={`ui-anchored-panel ${styles.popover}`}
        onBeforeToggle={onBeforeToggle}
        onToggle={onToggle}
        tabIndex={0}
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
      </Popover>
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
          n.applied_at && adminDateTime(n.applied_at, { zone: true }),
          n.error,
        ]
          .filter(Boolean)
          .join(" · "),
      }))}
    />
  );
}

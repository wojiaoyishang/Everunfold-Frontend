"use client";
import { adminDateTime } from "@/core/date-time";
import { useEffect, useState } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";
import { useT } from "@/core/i18n/provider";
import { Select } from "../../components/ui/select";
import { presenceLabels as labels } from "../settings/node-status-dots";
import type { NodePresence } from "@/core/contracts/settings";
import styles from "./node-switcher.module.css";

export function NodeSwitcher() {
  const context = useManagedNode(),
    user = useAdminAccount(),
    t = useT();
  const allowed = can(user, "settings:read");
  const parent = context?.parentOrigin;
  const localNode = context?.local;
  const [entry, setEntry] = useState<string>();
  useEffect(() => {
    if (!allowed || !parent || window.parent === window) return;
    const receive = (event: MessageEvent) => {
      const data = event.data;
      if (
        event.source === window.parent &&
        event.origin === parent &&
        data?.type === "everunfold:workspace-entry" &&
        data.node === localNode &&
        typeof data.entry === "string" &&
        /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(data.entry)
      )
        setEntry(data.entry);
    };
    const report = (visible: boolean) =>
      window.parent.postMessage(
        { type: "everunfold:workspace-switcher", node: localNode, visible },
        parent,
      );
    window.addEventListener("message", receive);
    report(true);
    return () => {
      window.removeEventListener("message", receive);
      report(false);
    };
  }, [allowed, parent, localNode]);
  if (!context || !allowed) return null;
  const { selected, select, local, nodes, error } = context;
  const entries: { value: string; label: string; node?: NodePresence }[] =
    nodes.map((n) => ({ value: n.node_id, label: n.node_id, node: n }));
  const entryNode = parent ? entry : local;
  if (entryNode && !entries.some((e) => e.value === entryNode))
    entries.unshift({ value: entryNode, label: entryNode });
  if (!entries.some((e) => e.value === selected))
    entries.unshift({ value: selected, label: selected, node: undefined });
  const stateLabel = (node?: NodePresence) =>
    t(error ? "状态未更新" : labels[node?.state ?? "unknown"]);
  return (
    <Select
      className={styles.switcher}
      id="admin-managed-node"
      name="managed-node"
      label={[
        t("管理节点"),
        selected,
        stateLabel(entries.find((e) => e.value === selected)?.node),
      ].join(" · ")}
      value={selected}
      onValueChange={select}
      options={entries}
      panelMinWidth={228}
      renderOption={(option, compact) => {
        const node = entries.find(
          (entry) => entry.value === option.value,
        )?.node;
        const state = stateLabel(node);
        const isLocal = option.value === entryNode;
        return (
          <span
            className={styles.item}
            title={[
              option.label,
              state,
              node?.connection_ip,
              node && adminDateTime(node.checked_at, { zone: true }),
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <span className={styles.line}>
              <strong className={styles.name}>
                <span
                  aria-hidden="true"
                  className={styles.dot}
                  data-state={error ? "stale" : (node?.state ?? "unknown")}
                />
                {option.label}
              </strong>
              {!compact && <small className={styles.state}>{state}</small>}
            </span>
            {!compact && (node?.connection_ip || isLocal) && (
              <small className={styles.meta}>
                {node?.connection_ip && (
                  <code title={t("最近的同步连接 IP")}>
                    IP {node.connection_ip}
                  </code>
                )}
                {isLocal && <span>{t("本机")}</span>}
              </small>
            )}
          </span>
        );
      }}
    />
  );
}

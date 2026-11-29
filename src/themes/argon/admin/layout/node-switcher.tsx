"use client";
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
  if (!context || context.pinned || !can(user, "settings:read")) return null;
  const { selected, select, local, nodes, error } = context;
  const entries: { value: string; label: string; node?: NodePresence }[] =
    nodes.map((n) => ({ value: n.node_id, label: n.node_id, node: n }));
  if (!entries.some((e) => e.value === local))
    entries.unshift({ value: local, label: local });
  if (!entries.some((e) => e.value === selected))
    entries.unshift({ value: selected, label: selected, node: undefined });
  return (
    <Select
      className={styles.switcher}
      id="admin-managed-node"
      name="managed-node"
      label={t("管理节点") + " · " + selected}
      value={selected}
      onValueChange={select}
      options={entries}
      panelMinWidth={270}
      renderOption={(option, compact) => {
        const n = entries.find((e) => e.value === option.value)?.node;
        const status = error ? "stale" : (n?.state ?? "unknown");
        const state = t(error ? "状态未更新" : labels[status]);
        return (
          <span
            className={styles.item}
            title={[
              option.label,
              state,
              n?.base_url,
              n && new Date(n.checked_at).toLocaleString(),
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <i aria-hidden="true" className={styles.dot} data-state={status} />
            <span>
              <strong>{option.label}</strong>
              {compact ? (
                <small className={styles.compact}>{state}</small>
              ) : (
                <small>
                  {[
                    state,
                    option.value === local ? t("本机") : "",
                    n?.base_url,
                    n && new Date(n.checked_at).toLocaleTimeString(),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </span>
          </span>
        );
      }}
    />
  );
}

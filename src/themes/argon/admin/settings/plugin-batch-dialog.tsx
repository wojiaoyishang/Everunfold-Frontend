"use client";
import { useEffect, useId, useMemo, useState } from "react";
import type {
  ExtensionCatalog,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import {
  planPluginBatch,
  pluginBatchKey,
  type PluginBatch,
} from "@/core/plugins/plugin-batch";
import type { ManagedPlugin } from "@/core/plugins/node-management";
import { UiText, useT } from "@/core/i18n/provider";
import { Checkbox } from "../../components/ui/checkbox";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Select } from "../../components/ui/select";
import styles from "./plugins.module.css";

export type PluginBatchRequest = {
  action: "enable" | "disable" | "recommended";
  groups: readonly ManagedPlugin[];
  scope: "current" | "all" | "backend";
  includeBackend?: boolean;
  retries?: ReadonlySet<string>;
};

export function PluginBatchDialog({
  request,
  catalog,
  currentNode,
  localNode,
  localTheme,
  online,
  pinned,
  onClose,
  onApply,
}: {
  request: PluginBatchRequest;
  catalog: ExtensionCatalog;
  currentNode?: NodeExtensionInventory;
  localNode?: string;
  localTheme?: string;
  online: ReadonlySet<string>;
  pinned: boolean;
  onClose: () => void;
  onApply: (batch: PluginBatch, request: PluginBatchRequest) => boolean;
}) {
  const t = useT();
  const id = useId();
  const [scope, setScope] = useState(request.scope);
  const [includeBackend, setIncludeBackend] = useState(
    request.includeBackend ?? false,
  );
  const recommended = request.action === "recommended";
  const nodes = useMemo(
    () =>
      scope === "backend"
        ? []
        : scope === "all" && !pinned
          ? catalog.nodes.filter((node) => node.enabled)
          : currentNode
            ? [currentNode]
            : [],
    [catalog.nodes, scope, pinned, currentNode],
  );
  const themeTargets = recommended
    ? nodes
        .filter(
          (node) =>
            online.has(node.node_id) &&
            !(node.node_id === localNode && localTheme),
        )
        .map((node) => node.node_id)
    : [];
  const targetKey = themeTargets.join("/");
  const requestedNodes = useMemo(
    () => (targetKey ? targetKey.split("/") : []),
    [targetKey],
  );
  const [resolved, setResolved] = useState<{
    nodes: readonly string[];
    themes: ReadonlyMap<string, string>;
  }>();
  useEffect(() => {
    if (!requestedNodes.length) return;
    const controller = new AbortController();
    void Promise.all(
      requestedNodes.map(
        async (node): Promise<[string, string] | undefined> => {
          try {
            const response = await fetch(
              "/__plugins/node-catalog?" +
                new URLSearchParams({ __ew_node: node }),
              {
                signal: AbortSignal.any([
                  controller.signal,
                  AbortSignal.timeout(8000),
                ]),
                cache: "no-store",
                redirect: "error",
              },
            );
            if (
              !response.ok ||
              response.headers.get("x-everunfold-admin-node") !== node
            )
              return;
            const value: unknown = await response.json();
            if (
              value &&
              typeof value === "object" &&
              "protocol" in value &&
              value.protocol === "plugin-catalog-2" &&
              "revision" in value &&
              value.revision !== "repair" &&
              "theme" in value &&
              typeof value.theme === "string"
            )
              return [node, value.theme];
          } catch {}
        },
      ),
    ).then((values) => {
      if (!controller.signal.aborted)
        setResolved({
          nodes: requestedNodes,
          themes: new Map(values.filter((value) => value !== undefined)),
        });
    });
    return () => controller.abort();
  }, [requestedNodes]);
  const reading =
    requestedNodes.length > 0 && requestedNodes !== resolved?.nodes;
  const themes = new Map(
    resolved?.nodes === requestedNodes ? resolved.themes : undefined,
  );
  if (localNode && localTheme) themes.set(localNode, localTheme);
  const batch = planPluginBatch({
    catalog,
    nodes,
    online,
    groups: request.groups,
    backend: recommended ? includeBackend : scope === "backend",
    enabled: request.action !== "disable",
    ...(recommended ? { themes } : {}),
  });
  if (request.retries) {
    batch.entries = batch.entries.filter((item) =>
      request.retries!.has(pluginBatchKey(item)),
    );
    batch.skipped = batch.skipped.filter((item) =>
      request.retries!.has(pluginBatchKey(item)),
    );
  }
  const frontendCount = batch.entries.filter((item) => item.node).length;
  const backendCount = batch.entries.length - frontendCount;
  const unresolvedNodes = batch.skipped.filter(({ id }) => !id);
  const scopeDescription = [
    scope === "all"
      ? t("全部前端节点")
      : scope === "current"
        ? currentNode?.node_id
        : undefined,
    (scope === "backend" || (recommended && includeBackend)) && t("后端全站"),
  ]
    .filter(Boolean)
    .join(" · ");
  const options = [
    ...(currentNode
      ? [
          {
            value: "current",
            label: t("当前节点") + " · " + currentNode.node_id,
          },
        ]
      : []),
    ...(!pinned && catalog.nodes.some((node) => node.enabled)
      ? [{ value: "all", label: t("全部前端节点") }]
      : []),
    ...(!recommended ? [{ value: "backend", label: t("后端全站") }] : []),
  ];
  return (
    <ConfirmDialog
      open
      title={
        recommended
          ? "启用主题推荐插件"
          : batch.enabled
            ? "批量启用"
            : "批量停用"
      }
      confirmLabel={
        batch.entries.length || reading
          ? batch.enabled
            ? "启用"
            : "停用"
          : "查看结果"
      }
      description={t("作用范围") + " · " + scopeDescription}
      confirmDisabled={
        reading || (!batch.entries.length && !batch.skipped.length)
      }
      onCancel={onClose}
      onConfirm={() => onApply(batch, { ...request, scope, includeBackend })}
      onConfirmed={onClose}
    >
      <div className={styles.batchFields}>
        {!request.retries && options.length > 1 && (
          <Select
            name={id}
            label="作用范围"
            value={scope}
            options={options}
            onValueChange={(value) => {
              if (value === "current" || value === "all" || value === "backend")
                setScope(value);
            }}
          />
        )}
        {recommended && !request.retries && (
          <label className={styles.selectAll}>
            <Checkbox
              checked={includeBackend}
              onChange={(event) =>
                setIncludeBackend(event.currentTarget.checked)
              }
            />
            <UiText text="同时启用后端全站推荐及依赖" />
          </label>
        )}
        <p className={styles.recommendationStatus} role="status">
          {reading
            ? t("正在确认节点主题…")
            : [
                frontendCount > 0 &&
                  t("前端 {count} 项", { count: frontendCount }),
                backendCount > 0 &&
                  t("后端 {count} 项", { count: backendCount }),
                batch.skipped.length > 0 &&
                  t("跳过 {count} 项", { count: batch.skipped.length }),
                !batch.entries.length &&
                  !batch.skipped.length &&
                  t("没有需要更改的插件。"),
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
        {!reading && unresolvedNodes.length > 0 && (
          <ul className={styles.recommendationStatus}>
            {unresolvedNodes.map(({ title, reason }) => (
              <li key={title}>
                <bdi>{title}</bdi>
                {reason && (
                  <>
                    {" "}
                    · <UiText text={reason} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </ConfirmDialog>
  );
}

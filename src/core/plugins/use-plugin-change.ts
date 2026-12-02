"use client";
import { RequestError } from "@/core/http/request";
import { useLayoutEffect, useRef, useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { useT } from "@/core/i18n/provider";
import {
  queryExtensionUsage,
  readExtensions,
  saveBackendPlugin,
  saveNodePlugin,
  type ExtensionCatalog,
  type FrontendPluginInfo,
  type NodeExtensionInventory,
  type PluginUsage,
} from "@/core/contracts/settings";
import {
  nodePluginApplication,
  type PluginWorkerProgress,
} from "./node-management";

const applyWaitMs = 12_000;
const applyPollMs = 1_500;
const saveUnknown = "无法确认插件设置是否已保存。请核对最新状态后再试。";

export const pluginChangeProgress = {
  saving: "正在保存插件设置…",
  applying: "正在等待前端节点应用插件…",
  refreshing: "正在刷新插件清单…",
} as const;

export const pluginChangeNotice = {
  saved: "{node} 设置已保存",
  applied: "{node} 插件设置已应用。",
  pending: "{node} 设置已保存，仍在等待节点应用。",
  blocked: "{node} 设置已保存，但节点未能应用。请查看插件状态。",
} as const;
type Outcome = keyof typeof pluginChangeNotice;
type Phase = keyof typeof pluginChangeProgress;
type ReportProgress = (phase: Phase, workers?: PluginWorkerProgress) => void;
type ChangeResult = { outcome: Outcome } | { error: string };

export type ChangeTarget = {
  node: NodeExtensionInventory;
  packages: FrontendPluginInfo[];
};
export type PluginActivation = {
  baseUrl: string;
  title: string;
  target?: ChangeTarget;
  targetNode?: string;
  backendEpoch?: string;
  returnFocus?: HTMLElement | null;
  pluginIds: string[];
  backendIds: string[];
  phase: "applying" | "submitted" | "failed";
  revision?: number;
  error?: string;
};
export type Activation = {
  baseUrl: string;
  title: string;
  enabled: boolean;
  target?: ChangeTarget;
  backendIds: string[];
  usage: PluginUsage[];
  siteRevision: number;
};

async function waitForApplication(
  baseUrl: string,
  { node, packages }: ChangeTarget,
  revision: number,
  enabled: boolean,
  signal: AbortSignal,
  report: (workers?: PluginWorkerProgress) => void,
): Promise<Exclude<Outcome, "saved">> {
  const deadline = performance.now() + applyWaitMs;
  let previous: PluginWorkerProgress | undefined;
  while (!signal.aborted && performance.now() < deadline) {
    try {
      const { data } = await readExtensions(baseUrl, {
        signal,
        timeoutMs: Math.min(2_500, deadline - performance.now()),
      });
      if (signal.aborted || performance.now() >= deadline) break;
      const { status, workers } = nodePluginApplication(
        data.nodes.find((entry) => entry.node_id === node.node_id),
        node.source_epoch!,
        revision,
        packages,
        enabled,
      );
      if (
        previous?.ready !== workers?.ready ||
        previous?.total !== workers?.total
      ) {
        previous = workers;
        report(workers);
      }
      if (status !== "pending") return status;
    } catch (error) {
      if (
        error instanceof RequestError &&
        (error.status === 401 ||
          error.status === 403 ||
          error.kind === "invalid")
      )
        break;
    }
    const delay = Math.min(applyPollMs, deadline - performance.now());
    if (delay <= 0 || signal.aborted) break;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, delay);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
    });
  }
  return "pending";
}

export function usePluginChange(
  catalog: ExtensionCatalog | null,
  refresh: (signal?: AbortSignal) => Promise<void>,
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const t = useT();
  const [activation, setActivation] = useState<Activation>();
  const [status, setStatus] = useState<PluginActivation>();
  const [preparing, setPreparing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const pending = activation?.baseUrl === baseUrl ? activation : undefined;
  const busy = preparing || applying;
  useLayoutEffect(() => () => operation.current?.abort(), [baseUrl]);

  async function prepare(
    title: string,
    enabled: boolean,
    target?: ChangeTarget,
    backendId?: string,
  ) {
    if (!catalog || pending || status?.baseUrl === baseUrl || operation.current)
      return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPreparing(true);
    setError("");
    try {
      const backendIds = backendId ? [backendId] : [];
      const ids = [
        ...new Set([
          ...backendIds,
          ...(target?.packages.map((p) => p.id) ?? []),
        ]),
      ];
      const change: Activation = {
        baseUrl,
        title,
        enabled,
        target,
        backendIds,
        usage: [],
        siteRevision: catalog.site_revision ?? 0,
      };
      if (enabled) {
        setStatus({
          baseUrl,
          title,
          target,
          targetNode: target?.node.node_id,
          returnFocus: returnFocus.current,
          pluginIds: ids,
          backendIds,
          phase: "applying",
        });
        const submitted = (
          revision: number | undefined,
          backendEpoch?: string,
        ) => {
          if (!signal.aborted)
            setStatus(
              (current) =>
                current && {
                  ...current,
                  phase: "submitted",
                  revision,
                  backendEpoch,
                },
            );
        };
        const result = await run(change, signal, () => {}, submitted);
        if (result && "error" in result && !signal.aborted) {
          setStatus(
            (current) =>
              current && { ...current, phase: "failed", error: result.error },
          );
          setError(result.error);
        }
      } else {
        const { data } = await queryExtensionUsage(
          baseUrl,
          { plugin_ids: ids },
          csrfToken,
          { signal },
        );
        if (!signal.aborted) setActivation({ ...change, usage: data.plugins });
      }
    } catch {
      if (!signal.aborted) {
        const message = t(
          enabled ? saveUnknown : "无法读取插件使用情况，请稍后重试。",
        );
        if (enabled)
          setStatus(
            (current) =>
              current && { ...current, phase: "failed", error: message },
          );
        setError(message);
      }
    } finally {
      operation.current = null;
      setPreparing(false);
    }
  }

  function apply(
    onProgress: ReportProgress,
    onComplete: (result: ChangeResult) => void,
  ) {
    if (!pending || operation.current || error) return false;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setApplying(true);
    void run(pending, signal, onProgress)
      .catch(() => ({ error: t(saveUnknown) }))
      .then((result) => {
        if (result && !signal.aborted) onComplete(result);
      })
      .finally(() => {
        operation.current = null;
        setApplying(false);
      });
    return true;
  }

  async function run(
    pending: Activation,
    signal: AbortSignal,
    report: ReportProgress,
    onSubmitted?: (revision: number | undefined, backendEpoch?: string) => void,
  ): Promise<ChangeResult | undefined> {
    report("saving");
    let saved = 0;
    let result: Outcome = "saved";
    let failure: { cause: unknown } | undefined;
    let revision = pending.target?.node.revision;
    try {
      let siteRevision = pending.siteRevision;
      let backendEpoch: string | undefined;
      for (const id of pending.backendIds) {
        const { data } = await saveBackendPlugin(
          baseUrl,
          id,
          {
            expected_revision: siteRevision,
            enabled: pending.enabled,
            include_dependencies: pending.enabled,
          },
          csrfToken,
          { signal },
        );
        backendEpoch =
          data.nodes.find((node) => node.source_epoch)?.source_epoch ??
          undefined;
        siteRevision = data.site_revision ?? siteRevision;
        saved++;
      }
      if (pending.target) {
        const { node, packages } = pending.target;
        if (!node.source_epoch || revision === undefined)
          throw new RequestError("http", 409);
        for (const plugin of packages) {
          const { data } = await saveNodePlugin(
            baseUrl,
            node.node_id,
            plugin.id,
            {
              source_epoch: node.source_epoch,
              expected_revision: revision,
              expected_build: plugin.build,
              enabled: pending.enabled,
            },
            csrfToken,
            { signal },
          );
          revision = data.revision;
          saved++;
        }
      }
      if (onSubmitted)
        onSubmitted(pending.target ? revision : siteRevision, backendEpoch);
      else if (pending.target && revision !== undefined && !signal.aborted) {
        report("applying");
        result = await waitForApplication(
          baseUrl,
          pending.target,
          revision,
          pending.enabled,
          signal,
          (workers) => report("applying", workers),
        );
      }
    } catch (cause) {
      failure = { cause };
    }
    if (signal.aborted) return;
    report("refreshing");
    const status =
      failure?.cause instanceof RequestError ? failure.cause.status : undefined;
    // A lost response may still represent a committed write; never repeat it here.
    if (saved || (failure && status === undefined))
      window.dispatchEvent(new Event("everunfold:workspace-updated"));
    await refresh(signal);
    if (signal.aborted) return;
    if (failure) {
      const prefix = saved
        ? t("已保存 {count} 项。", { count: saved }) + " "
        : "";
      const summary =
        status === 409
          ? t("配置或插件版本已更改。请核对最新状态后重试。")
          : t(saveUnknown);
      return { error: prefix + summary };
    }
    return { outcome: result };
  }
  function clear() {
    setActivation(undefined);
    setError("");
  }
  return {
    pending,
    activation: status?.baseUrl === baseUrl ? status : undefined,
    closeStatus: () => setStatus(undefined),
    busy,
    error,
    returnFocus,
    prepare,
    apply,
    clear,
  };
}

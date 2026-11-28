"use client";
import { RequestError } from "@/core/http/request";
import { useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import {
  queryExtensionUsage,
  saveBackendPlugin,
  saveNodePlugin,
  type ExtensionCatalog,
  type FrontendPluginInfo,
  type NodeExtensionInventory,
  type PluginUsage,
} from "@/core/contracts/settings";

export type ChangeTarget = {
  node: NodeExtensionInventory;
  packages: FrontendPluginInfo[];
};
export type Activation = {
  title: string;
  enabled: boolean;
  target?: ChangeTarget;
  backendIds: string[];
  usage: PluginUsage[];
  siteRevision: number;
};
export function usePluginChange(
  catalog: ExtensionCatalog | null,
  refresh: () => Promise<void>,
) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [pending, setPending] = useState<Activation>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function prepare(
    title: string,
    enabled: boolean,
    target?: ChangeTarget,
    backendId?: string,
  ) {
    if (!catalog || busy) return;
    setBusy(true);
    setError("");
    try {
      const dependencies =
        target?.packages
          .map((p) => p.id)
          .filter(
            (id) =>
              enabled &&
              catalog.backend_plugins?.some((b) => b.id === id) &&
              !catalog.backend_enabled?.includes(id),
          ) ?? [];
      const backendIds = backendId ? [backendId] : dependencies;
      const ids = [
        ...new Set([
          ...backendIds,
          ...(target?.packages.map((p) => p.id) ?? []),
        ]),
      ];
      const { data } = await queryExtensionUsage(
        baseUrl,
        { plugin_ids: ids },
        csrfToken,
      );
      setPending({
        title,
        enabled,
        target,
        backendIds,
        usage: data.plugins,
        siteRevision: catalog.site_revision ?? 0,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取插件使用情况失败");
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!pending || busy) return false;
    setBusy(true);
    setError("");
    let applied = 0;
    try {
      let rev = pending.siteRevision;
      for (const id of pending.backendIds) {
        const { data } = await saveBackendPlugin(
          baseUrl,
          id,
          {
            expected_revision: rev,
            enabled: pending.enabled,
            include_dependencies: pending.enabled,
          },
          csrfToken,
        );
        rev = data.site_revision ?? rev;
        applied++;
      }
      if (pending.target) {
        const { node, packages } = pending.target;
        let revision = node.revision!;
        for (const plugin of packages) {
          const { data } = await saveNodePlugin(
            baseUrl,
            node.node_id,
            plugin.id,
            {
              source_epoch: node.source_epoch!,
              expected_revision: revision,
              expected_build: plugin.build,
              enabled: pending.enabled,
            },
            csrfToken,
          );
          revision = data.revision;
          applied++;
        }
      }
      window.dispatchEvent(new Event("everunfold:workspace-updated"));
      await refresh();
      return true;
    } catch (e) {
      setError(
        (applied ? "已完成 " + applied + " 项。" : "") +
          (e instanceof RequestError && e.status === 409
            ? "配置或插件版本已更改。请关闭确认框，核对最新状态后重试。"
            : e instanceof Error
              ? e.message
              : "保存失败"),
      );
      await refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    pending,
    busy,
    error,
    prepare,
    apply,
    clear: () => {
      setPending(undefined);
      setError("");
    },
  };
}

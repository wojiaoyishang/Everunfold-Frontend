import { useEffect, useEffectEvent, useId, useState } from "react";
import { useAdminAccount } from "@/core/admin/account-context";
import { useManagedNode } from "@/core/admin/managed-node";
import type { WorkspacePluginAction } from "@/core/admin/workspace-plugin-actions";
import type {
  FrontendPluginInfo,
  NodeExtensionInventory,
} from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import {
  hasDeliverySettings,
  nodePluginFields,
} from "@/core/plugins/node-management";
import { useExtensionCatalog } from "@/core/plugins/use-catalog";
import { usePluginChange } from "@/core/plugins/use-plugin-change";
import { PluginActivationStatus } from "./plugin-activation-status";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Modal } from "../../components/ui/modal";
import { useToast } from "../../components/ui/toast/toast-provider";
import { AdminLoadingState } from "../components/loading-state";
import { NodePluginSettings } from "./node-plugin-settings";
import type { usePluginChangeToast } from "./use-plugin-change-toast";

export function RemotePluginAction({
  request,
  onClose,
  applyWithToast,
}: {
  request: WorkspacePluginAction;
  onClose: () => void;
  applyWithToast: ReturnType<typeof usePluginChangeToast>;
}) {
  const { targetNode, pluginId, action } = request;
  const t = useT();
  const toast = useToast();
  const configurationToast = useId();
  const account = useAdminAccount();
  const managed = useManagedNode();
  const { catalog, loading, error, reload } = useExtensionCatalog();
  const change = usePluginChange(catalog, reload);
  const [form, setForm] = useState<{
    node: NodeExtensionInventory;
    plugin: FrontendPluginInfo;
  }>();
  const [closing, setClosing] = useState(false);
  const [exited, setExited] = useState(false);

  const node = catalog?.nodes.find((entry) => entry.node_id === targetNode);
  const plugin = node?.inventory?.plugins?.find((pkg) => pkg.id === pluginId);
  const report = node?.inventory?.management;
  const online =
    !managed?.error &&
    managed?.nodes.some(
      (entry) => entry.node_id === targetNode && entry.state === "online",
    );
  const configuring = action === "configure";
  const enabling = action === "enable";
  const settings = plugin?.management;
  const fields = nodePluginFields(settings, node?.policy?.enabled);
  const configurable =
    plugin &&
    !hasDeliverySettings(plugin) &&
    (fields.length || (settings?.panel_html && !settings.fields?.length));
  const enabled = node?.policy?.enabled?.includes(pluginId) ?? false;
  const service = node?.policy?.services?.includes(pluginId) ?? false;
  const alreadySet = enabling
    ? enabled && (service || !plugin?.server_entry)
    : !enabled && !service;
  const pending = change.pending;
  const prepared = pending?.target;
  const changed =
    prepared &&
    (prepared.node.revision !== node?.revision ||
      prepared.node.source_epoch !== node?.source_epoch ||
      prepared.packages[0]?.build !== plugin?.build);
  const issue =
    account.role !== "admin" || account.must_change_password
      ? "没有执行此操作的权限。"
      : error ||
        (loading
          ? ""
          : !node || !plugin
            ? "此节点未安装插件"
            : !node.enabled
              ? "节点已停用"
              : !node.policy ||
                  !node.source_epoch ||
                  !node.revision ||
                  !plugin.build ||
                  report?.source_epoch !== node.source_epoch
                ? "需升级或等待登记"
                : !online
                  ? "离线"
                  : configuring && !configurable
                    ? "此版本未提供远程配置面板"
                    : "");
  const unavailable =
    issue ||
    change.error ||
    (!change.busy && changed
      ? "配置或插件版本已更改。请核对最新状态后重试。"
      : !configuring && !change.busy && !loading && alreadySet
        ? enabling
          ? "已启用"
          : "未启用"
        : "");

  const prepare = useEffectEvent(() => {
    if (!node || !plugin) return;
    if (configuring) setForm({ node, plugin });
    else if (!enabling)
      void change.prepare(plugin.title, false, { node, packages: [plugin] });
  });
  const ready =
    !enabling &&
    !exited &&
    !closing &&
    !loading &&
    !unavailable &&
    !pending &&
    !form;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    queueMicrotask(() => {
      if (active) prepare();
    });
    return () => {
      active = false;
    };
  }, [ready]);

  const finish = useEffectEvent(onClose);
  useEffect(() => {
    if (exited && !change.busy) finish();
  }, [exited, change.busy]);

  if (exited) return null;
  if (change.activation) {
    return (
      <PluginActivationStatus
        activation={change.activation}
        onClose={() => setExited(true)}
      />
    );
  }
  if (form) {
    return (
      <NodePluginSettings
        {...form}
        latestNode={node}
        latestPlugin={node?.enabled ? plugin : undefined}
        refresh={reload}
        remember={() => {}}
        onSaved={() => {
          toast.show({
            id: configurationToast,
            title: t("{node} 配置已保存，等待节点确认", { node: targetNode }),
            tone: "success",
            placement: "top-center",
          });
        }}
        onClose={onClose}
      />
    );
  }

  const scope = (
    <span>
      <UiText text="作用范围" /> · <bdi>{targetNode}</bdi>
    </span>
  );
  const waiting = <AdminLoadingState label="正在读取设置…" compact showLabel />;
  if (configuring) {
    return (
      <Modal
        title={t("插件管理")}
        closeLabel="关闭配置"
        closing={closing}
        onClose={() => setClosing(true)}
        onExited={onClose}
      >
        <p>{scope}</p>
        {unavailable ? <p role="alert">{t(unavailable)}</p> : waiting}
      </Modal>
    );
  }
  return (
    <ConfirmDialog
      open
      title={
        plugin
          ? t(enabling ? "启用 {name}" : "停用 {name}", { name: plugin.title })
          : t("插件管理")
      }
      description={scope}
      confirmDisabled={
        (enabling ? !node || !plugin || loading : !pending) || !!unavailable
      }
      confirmLabel={enabling ? "启用" : "确认"}
      error={unavailable ? t(unavailable) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        !unavailable && (enabling || applyWithToast(change, targetNode))
      }
      onConfirmed={() => {
        // A request from a sandboxed workspace needs a user action in the trusted entry.
        if (enabling && node && plugin) {
          void change.prepare(plugin.title, true, { node, packages: [plugin] });
        } else setExited(true);
      }}
    >
      {plugin && <bdi>{plugin.id}</bdi>}
      {(enabling ? loading : !pending) && !unavailable && waiting}
      {enabling &&
        plugin?.server_entry &&
        !report?.server_allowed.includes(pluginId) && (
          <p>
            <UiText text="需要部署授权" />
          </p>
        )}
      {pending?.usage.map((item) => (
        <p key={item.plugin_id}>
          {t("已应用页面")} {item.applied_pages ?? 0} · {t("已发布内容")}{" "}
          {item.published_contents ?? 0} · 定时内容{" "}
          {item.scheduled_contents ?? 0} · 验证码引用{" "}
          {item.captcha_references ?? 0} · 运行任务 {item.active_tasks ?? 0}
        </p>
      ))}
    </ConfirmDialog>
  );
}

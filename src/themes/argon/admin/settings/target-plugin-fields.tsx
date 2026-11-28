"use client";
import { useState } from "react";
import { useAdminAccount } from "@/core/admin/account-context";
import { nodePluginFields } from "@/core/plugins/node-management";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { useManagedNode } from "@/core/admin/managed-node";
import { useExtensionCatalog } from "@/core/plugins/use-catalog";
import { UiText, useT } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { AdminLoadingState } from "../components/loading-state";
import { NodePluginSettings, type PluginDraft } from "./node-plugin-settings";
import type { PluginValues } from "./node-plugin-panel";
import type {
  FrontendPluginInfo,
  NodeExtensionInventory,
} from "@/core/contracts/settings";

export function TargetPluginFields({
  pluginId,
  inherited,
  expectedBuild,
}: {
  pluginId: string;
  inherited?: PluginValues;
  expectedBuild?: string;
}) {
  const { catalog, error, loading, reload } = useExtensionCatalog();
  const managed = useManagedNode(),
    user = useAdminAccount(),
    t = useT();
  const [opened, setOpened] = useState<{
    node: NodeExtensionInventory;
    plugin: FrontendPluginInfo;
  }>();
  const [draft, setDraft] = useState<PluginDraft>();
  useNodeSwitchGuard(!!draft, false);
  const node = catalog?.nodes.find((n) => n.node_id === managed?.selected);
  const plugin = node?.inventory?.plugins?.find((p) => p.id === pluginId);
  const form = plugin?.management;
  const fields = nodePluginFields(form, node?.policy?.enabled);
  const online =
    !managed?.error &&
    !!managed?.nodes.some(
      (n) => n.node_id === node?.node_id && n.state === "online",
    );
  if (loading) return <AdminLoadingState compact />;
  return (
    <section className="admin-settings-section">
      <div className="admin-settings-section-heading">
        <h2>
          {t("节点配置")} · {managed?.selected}
        </h2>
      </div>
      <div className="admin-settings-fields">
        {error ? (
          <p role="alert">
            {error}{" "}
            <Button className="admin-button" onClick={() => void reload()}>
              重试
            </Button>
          </p>
        ) : node &&
          plugin &&
          (!expectedBuild || expectedBuild === plugin.build) &&
          (fields.length > 0 || (form?.panel_html && !form.fields?.length)) ? (
          <>
            <p>{fields.map((f) => t(f.label)).join(" · ")}</p>
            <Button
              className="admin-button"
              disabled={user.role !== "admin"}
              onClick={() => setOpened({ node, plugin })}
            >
              <UiText text={online ? "编辑节点配置" : "查看最近配置"} />
            </Button>
          </>
        ) : (
          <p>
            {t(
              plugin
                ? "此版本未提供远程配置面板"
                : node?.inventory
                  ? "此节点未安装插件"
                  : "节点尚未上报",
            )}
          </p>
        )}
        {expectedBuild && (
          <RouteLink
            href="/admin/settings/plugins"
            className="admin-text-action"
          >
            插件管理
          </RouteLink>
        )}
      </div>
      {opened && (
        <NodePluginSettings
          node={opened.node}
          plugin={opened.plugin}
          latestNode={node}
          latestPlugin={plugin}
          inherited={inherited}
          initial={draft}
          remember={setDraft}
          refresh={reload}
          onSaved={() => void reload()}
          onClose={() => setOpened(undefined)}
        />
      )}
    </section>
  );
}

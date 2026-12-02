"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import {
  readActivePluginContributions,
  type ActivePluginContributions,
  type ExtensionCatalog,
  type InstalledPlugin,
  type NodeExtensionInventory,
} from "@/core/contracts/settings";
import { useAdminRequest } from "@/core/admin/account-context";
import { useGeneralSettingsCatalog } from "@/core/admin/general-settings/page";
import {
  backendContributionTotals,
  frontendContributionTotals,
  type ContributionTotals,
  type ManagedPlugin,
} from "@/core/plugins/node-management";
import { commentMarkdown } from "@/core/rendering/comment-markdown";
import { publicHref } from "@/core/content/urls";
import { Modal } from "../../components/ui/modal";
import { TextLink } from "../../components/ui/primitives";
import { UiText, useT } from "@/core/i18n/provider";
import styles from "./plugins.module.css";

function ContributionCounts({
  scope,
  totals,
}: {
  scope: string;
  totals: ContributionTotals;
}) {
  return (
    <>
      <dt>
        <UiText text="注册内容" /> · {scope}
      </dt>
      <dd className={styles.meta}>
        {(
          [
            [totals.pages, "{count} 个页面"],
            [totals.routes, "{count} 个路由"],
            [totals.shortcodes, "{count} 个短代码"],
            [totals.components, "{count} 个组件"],
          ] as const
        ).map(([count, label]) =>
          count === undefined ? null : (
            <span key={label}>
              <UiText text={label} values={{ count }} />
            </span>
          ),
        )}
      </dd>
    </>
  );
}

export function PluginDetails({
  plugin,
  preview,
  group,
  catalog,
  node,
  onClose,
}: {
  plugin: InstalledPlugin;
  preview: string | null;
  group: ManagedPlugin;
  catalog: ExtensionCatalog;
  node?: NodeExtensionInventory;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false),
    [broken, setBroken] = useState(false);
  const { baseUrl } = useAdminRequest();
  const directory = useGeneralSettingsCatalog();
  const t = useT();
  const [result, setResult] = useState<{
    catalog: ExtensionCatalog;
    data?: ActivePluginContributions;
  }>();
  const backendEnabled =
    !!group.backend && !!catalog.backend_enabled?.includes(group.backend.id);
  const needsReport =
    backendEnabled ||
    node?.inventory?.plugins?.some(
      (pkg) =>
        pkg.server_entry &&
        group.frontend.has(pkg.id) &&
        node.policy?.enabled?.includes(pkg.id),
    );
  useEffect(() => {
    if (!needsReport) return;
    const controller = new AbortController();
    void readActivePluginContributions(baseUrl, {
      signal: controller.signal,
    }).then(
      ({ data }) => {
        if (!controller.signal.aborted) setResult({ catalog, data });
      },
      () => {
        if (!controller.signal.aborted) setResult({ catalog });
      },
    );
    return () => controller.abort();
  }, [baseUrl, catalog, needsReport]);
  const report = result?.catalog === catalog ? result : undefined;
  const frontend = frontendContributionTotals(group, node, report?.data);
  const backend =
    group.backend && backendEnabled
      ? backendContributionTotals(
          group.backend,
          report?.data,
          directory?.node_id === node?.node_id &&
            directory?.source_epoch === node?.source_epoch
            ? directory
            : undefined,
        )
      : undefined;
  const homepage = publicHref(plugin.homepage ?? "");
  return (
    <Modal
      title={plugin.title}
      className={styles.dialog}
      closeLabel="关闭插件详情"
      onClose={() => setClosing(true)}
      closing={closing}
      onExited={onClose}
    >
      <div className={styles.body}>
        {preview && !broken && (
          <div className={styles.hero}>
            <Image
              unoptimized
              width={960}
              height={540}
              src={preview}
              alt={plugin.title}
              onError={() => setBroken(true)}
            />
          </div>
        )}
        <p>{plugin.description}</p>
        <dl>
          <dt>
            <UiText text="版本" />
          </dt>
          <dd>{plugin.version ?? "—"}</dd>
          <dt>
            <UiText text="作者" />
          </dt>
          <dd>{plugin.author || "—"}</dd>
          {frontend && node && (
            <ContributionCounts scope={node.node_id} totals={frontend} />
          )}
          {backend && (
            <ContributionCounts scope={t("后端全站")} totals={backend} />
          )}
          {backendEnabled && report && !report.data && (
            <>
              <dt>
                <UiText text="注册内容" /> · <UiText text="后端全站" />
              </dt>
              <dd>
                <UiText text="暂时无法读取注册统计。" />
              </dd>
            </>
          )}
          <dt>
            <UiText text="许可证" />
          </dt>
          <dd>{plugin.license || "—"}</dd>
        </dl>
        {homepage && (
          <TextLink href={homepage} target="_blank" rel="noopener noreferrer">
            <UiText text="项目主页" />
          </TextLink>
        )}
        <div className={styles.markdown}>
          {commentMarkdown(plugin.readme || "暂无详细介绍。")}
        </div>
        <small>
          {plugin.id} · {plugin.build.slice(0, 12)}
        </small>
      </div>
    </Modal>
  );
}

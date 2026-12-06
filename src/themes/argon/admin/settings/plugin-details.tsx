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
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { Modal } from "../../components/ui/modal";
import { TextLink } from "../../components/ui/primitives";
import { UiText } from "@/core/i18n/provider";
import styles from "./plugins.module.css";

function ContributionCounts({ totals }: { totals: ContributionTotals }) {
  return (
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
  );
}

function RuntimeRegistrations({
  baseUrl,
  group,
  node,
  frontendEnabled,
  backendEnabled,
  needsReport,
}: {
  baseUrl: string;
  group: ManagedPlugin;
  node?: NodeExtensionInventory;
  frontendEnabled: boolean;
  backendEnabled: boolean;
  needsReport: boolean;
}) {
  const [open, setOpen] = useState(false);
  const directory = useGeneralSettingsCatalog();
  const [report, setReport] = useState<ActivePluginContributions>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || !needsReport) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const { data } = await readActivePluginContributions(baseUrl, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setReport(data);
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 10_000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [baseUrl, needsReport, open]);

  const frontend = frontendContributionTotals(group, node, report);
  const backend =
    backendEnabled && group.backend
      ? backendContributionTotals(
          group.backend,
          report,
          directory?.node_id === node?.node_id &&
            directory?.source_epoch === node?.source_epoch
            ? directory
            : undefined,
        )
      : undefined;
  return (
    <details
      className={styles.diagnostics}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <UiText text="运行时注册调试" />
      </summary>
      {open && (
        <>
          <dl>
            {frontendEnabled && node && (
              <>
                <dt>
                  <UiText
                    text="前端节点 · {node}"
                    values={{ node: node.node_id }}
                  />
                </dt>
                {frontend ? (
                  <ContributionCounts totals={frontend} />
                ) : (
                  <dd>
                    <UiText text="等待节点确认注册。" />
                  </dd>
                )}
              </>
            )}
            {backendEnabled && (
              <>
                <dt>
                  <UiText text="后端全站" />
                </dt>
                {backend ? (
                  <ContributionCounts totals={backend} />
                ) : !failed && !report ? (
                  <dd>
                    <LoadingSkeleton
                      label="正在读取注册统计…"
                      className={styles.meta}
                    >
                      {[0, 1, 2, 3].map((column) => (
                        <SkeletonShape
                          key={column}
                          style={{ inlineSize: "4em", marginBlock: ".4em" }}
                        />
                      ))}
                    </LoadingSkeleton>
                  </dd>
                ) : (
                  <dd>
                    <UiText
                      text={
                        report ? "等待后端确认注册。" : "暂时无法读取注册统计。"
                      }
                    />
                  </dd>
                )}
              </>
            )}
          </dl>
          {failed && (report || !backendEnabled) && (
            <small role="status">
              <UiText
                text={
                  report
                    ? "刷新失败，当前显示上次读取的统计。"
                    : "暂时无法读取注册统计。"
                }
              />
            </small>
          )}
        </>
      )}
    </details>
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
  const backendEnabled =
    !!group.backend && !!catalog.backend_enabled?.includes(group.backend.id);
  const frontendPackages = node?.enabled
    ? (node.inventory?.plugins ?? []).filter(
        (pkg) =>
          group.frontend.has(pkg.id) && node.policy?.enabled?.includes(pkg.id),
      )
    : [];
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
        {(backendEnabled || frontendPackages.length > 0) && (
          <RuntimeRegistrations
            key={JSON.stringify([
              baseUrl,
              group.id,
              backendEnabled && group.backend?.build,
              node?.node_id,
              node?.source_epoch,
              frontendPackages.map(({ id, build }) => [id, build]),
            ])}
            baseUrl={baseUrl}
            group={group}
            node={node}
            frontendEnabled={frontendPackages.length > 0}
            backendEnabled={backendEnabled}
            needsReport={
              backendEnabled || frontendPackages.some((pkg) => pkg.server_entry)
            }
          />
        )}
      </div>
    </Modal>
  );
}

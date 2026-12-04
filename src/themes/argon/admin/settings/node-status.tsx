"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import { useRef, useState } from "react";
import { UiText, useT } from "@/core/i18n/provider";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";
import type {
  CacheDiskResource,
  CacheNodeState,
  CacheRebuild,
  DeliverySummary,
} from "@/core/contracts/settings";
import { useCacheManagement } from "@/core/settings/use-cache-management";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { Button } from "../../components/ui/primitives";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Select } from "../../components/ui/select";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { SettingsLayout, SettingsSectionLink } from "./section-navigation";
import { DeliveryBadge, SettingsSection } from "./shared";
import { CachePolicySection } from "./cache-policy";
import { CacheCheckTimes } from "./check-times";
import { QueryCacheSection } from "./query-cache";
import {
  DeploymentSettings,
  type DeploymentSummary,
} from "./deployment-settings";
import { MaintenanceHealthSection, MaintenanceSections } from "./maintenance";
import styles from "./cache.module.css";

type CacheResource = CacheDiskResource["resource"];

const resources: Record<CacheResource, string> = {
  "public-content": "公开内容",
  "public-settings": "站点设置",
  "cache-policy": "节点策略",
};
const receiverLabels: Record<CacheNodeState["receiver"], string> = {
  ready: "接收器在线",
  disabled: "节点已停用",
  not_configured: "未配置接收器",
  credential_missing: "缺少连接凭据",
  unreachable: "无法连接接收器",
  rejected: "接收器拒绝访问",
  unsupported: "请升级节点接收器",
  invalid: "接收器状态无法读取",
  identity_mismatch: "节点身份或来源不匹配",
};
const syncLabels: Record<DeliverySummary["state"], string> = {
  applied: "已确认",
  disabled: "节点已停用",
  failed: "重试已用完",
  not_configured: "未配置接收器",
  pending: "等待同步",
  retrying: "等待重试",
  unqueued: "尚未排队",
};

function bytes(value: number | null | undefined) {
  if (value == null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}`;
}

type CacheAction = CacheRebuild["scope"] | "prune" | "clear";

function SiteDeliverySection({
  rows,
  refreshing,
  error,
  refresh,
}: ReturnType<typeof useCacheManagement>["siteDelivery"]) {
  return (
    <SettingsSection
      id="settings-delivery"
      title="站点与主题发布"
      group="观察"
      description="各节点已应用的版本与后端期望版本。"
    >
      {rows?.length ? (
        <ul className="admin-delivery-list" aria-busy={refreshing}>
          {rows.map((row) => (
            <li key={row.node_id}>
              <span>{row.node_id}</span>
              <span>
                <UiText
                  text="版本 {applied} / {expected}"
                  values={{
                    applied: row.applied_revision ?? "—",
                    expected: row.desired_revision,
                  }}
                />
              </span>
              <DeliveryBadge value={row} />
            </li>
          ))}
        </ul>
      ) : !error ? (
        rows ? (
          <p>
            <UiText text="尚未配置前端节点。" />
          </p>
        ) : (
          <AdminLoadingState label="正在读取发布状态…" compact />
        )
      ) : null}
      {error && (
        <div className="admin-settings-message is-error" role="alert">
          <UiText
            text={
              rows?.length
                ? "发布状态未能刷新，当前显示上次结果。"
                : "尚未取得发布状态。"
            }
          />
          <Button
            className="admin-button"
            onClick={refresh}
            disabled={refreshing}
          >
            <UiText text="重试" />
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}

export function NodeStatusPage({ runtime }: { runtime: DeploymentSummary }) {
  const t = useT();
  const account = useAdminAccount();
  const editable = can(account, "settings:write");
  const localNode = runtime.nodeId;
  const cache = useCacheManagement(localNode);
  const [scope, setScope] = useState<CacheRebuild["scope"]>("all");
  const [confirmation, setConfirmation] = useState<{
    action: CacheAction;
    node: string;
  }>();
  const action =
    confirmation?.node === cache.node ? confirmation?.action : undefined;
  const focus = useRef<HTMLButtonElement>(null);
  const state = cache.state;
  const disk = state?.storage;
  const resourceNames = Object.keys(resources) as CacheResource[];
  const canRebuild =
    editable &&
    state &&
    !["not_configured", "disabled"].includes(state.receiver);
  const reclaimable = disk?.resources.every(
    (item) => item.status !== "unavailable",
  )
    ? disk.resources.reduce(
        (sum, item) => sum + (item.reclaimable_bytes ?? 0),
        0,
      )
    : undefined;
  const canPrune = disk?.resources.some(
    (item) => (item.reclaimable_bytes ?? 0) > 0,
  );
  const prune = action === "prune";
  const clear = action === "clear";
  const label = clear ? "清空缓存" : prune ? "清理旧版本" : "重新同步";
  const open = (operation: CacheAction, button: HTMLButtonElement) => {
    focus.current = button;
    cache.clearActionError();
    setConfirmation({ action: operation, node: cache.node });
  };
  return (
    <SettingsLayout>
      <UnsavedAccountChanges
        dirty={cache.policy.hasChanges}
        busy={cache.policy.saving}
      />
      <AdminPageHeading
        title="节点状态与维护"
        action={
          <SettingsSectionLink
            className={`admin-button ${styles.maintenanceJump}`}
            href="#maintenance-health"
          >
            <UiText text="站点健康" />
          </SettingsSectionLink>
        }
      />
      <SiteDeliverySection {...cache.siteDelivery} />
      <SettingsSection
        id="cache-node"
        title="节点缓存"
        group="观察"
        description="本机版本来自节点磁盘，确认版本来自后端投递回执。"
      >
        {cache.nodes?.length ? (
          <div className={styles.toolbar}>
            <Select
              name="cache-node"
              label="前端节点"
              value={cache.node}
              options={cache.nodes.map(({ node_id }) => ({
                value: node_id,
                label:
                  node_id === localNode ? `${node_id} · ${t("本机")}` : node_id,
              }))}
              onValueChange={cache.select}
              disabled={cache.busy}
            />
            <Button
              className="admin-button"
              onClick={cache.refresh}
              disabled={cache.loading || cache.busy}
            >
              <Icon name="refresh" busy={cache.loading} />
              <UiText text="刷新状态" />
            </Button>
          </div>
        ) : cache.listError ? (
          <div className="admin-settings-inline-actions">
            <p role="alert">
              <UiText text="无法读取节点清单。" />
            </p>
            <Button className="admin-button" onClick={cache.reloadNodes}>
              <UiText text="重试" />
            </Button>
          </div>
        ) : cache.nodes ? (
          <p>
            <UiText text="尚未配置前端节点。" />
          </p>
        ) : (
          <AdminLoadingState label="正在读取节点…" compact />
        )}
        {cache.node && !state && !cache.readError && (
          <AdminLoadingState label="正在读取缓存状态…" />
        )}
        {cache.readError && (
          <p role="alert" className="admin-settings-message is-error">
            <UiText text="无法刷新缓存状态。" />
          </p>
        )}
        {state && (
          <>
            <dl className={styles.summary}>
              <div>
                <dt>
                  <UiText text="接收器" />
                </dt>
                <dd>
                  <UiText text={receiverLabels[state.receiver]} />
                </dd>
              </div>
              <div>
                <dt>
                  <UiText text="内容磁盘剩余" />
                </dt>
                <dd>{bytes(disk?.free_bytes)}</dd>
              </div>
              <div>
                <dt>
                  <UiText text="旧版本可清理" />
                </dt>
                <dd>{bytes(reclaimable)}</dd>
              </div>
              <CacheCheckTimes
                checkedAt={state.checked_at}
                lastSyncCheckAt={disk?.sync_check?.last_checked_at}
                nextSyncCheckAt={cache.nextSyncCheckAt}
              />
            </dl>
            <div className={styles.resources}>
              {resourceNames.map((name) => {
                const local = disk?.resources.find(
                  (item) => item.resource === name,
                );
                const sync = state.sync[name];
                return (
                  <article className={styles.resource} key={name}>
                    <h3>
                      <UiText text={resources[name]} />
                    </h3>
                    <dl>
                      <dt>
                        <UiText text="本机版本" />
                      </dt>
                      <dd>
                        {local?.status === "ready" ? (
                          local.revision
                        ) : (
                          <UiText
                            text={
                              local?.status === "missing"
                                ? "未保存"
                                : "无法读取"
                            }
                          />
                        )}
                      </dd>
                      <dt>
                        <UiText text="磁盘占用" />
                      </dt>
                      <dd>
                        {local && local.files !== null
                          ? t("{size} · {count} 个文件", {
                              size: bytes(local.bytes),
                              count: local.files,
                            })
                          : "—"}
                      </dd>
                      <dt>
                        <UiText text="后端期望版本" />
                      </dt>
                      <dd>{sync?.expected ?? "—"}</dd>
                      <dt>
                        <UiText text="后端确认版本" />
                      </dt>
                      <dd>{sync?.acknowledged ?? "—"}</dd>
                      <dt>
                        <UiText text="同步状态" />
                      </dt>
                      <dd>
                        {sync ? <UiText text={syncLabels[sync.state]} /> : "—"}
                      </dd>
                    </dl>
                    {name === "cache-policy" && (
                      <SettingsSectionLink
                        className="admin-settings-link"
                        href="#settings-nodes"
                      >
                        <UiText
                          text={editable ? "编辑节点策略" : "查看节点策略"}
                        />
                      </SettingsSectionLink>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </SettingsSection>
      <QueryCacheSection />
      <DeploymentSettings runtime={runtime} />
      <MaintenanceHealthSection />
      {editable && state && (
        <SettingsSection
          id="cache-actions"
          title="节点缓存维护"
          group="维护操作"
          action={<span className={styles.policyNode}>{cache.node}</span>}
        >
          <div className="admin-settings-inline-actions">
            <Select
              name="cache-sync-scope"
              label="同步内容"
              value={scope}
              options={[
                { value: "all", label: t("全部副本") },
                ...resourceNames.map((name) => ({
                  value: name,
                  label: t(resources[name]),
                })),
              ]}
              disabled={!canRebuild || cache.busy}
              onValueChange={(value) =>
                setScope(value as CacheRebuild["scope"])
              }
            />
            <Button
              className="admin-button"
              disabled={!canRebuild || cache.busy}
              onClick={(event) => open(scope, event.currentTarget)}
            >
              <UiText text="重新同步" />
            </Button>
            <Button
              className="admin-button"
              disabled={!canPrune || cache.busy}
              onClick={(event) => open("prune", event.currentTarget)}
            >
              <UiText text="清理旧版本" />
            </Button>
            <Button
              className="admin-button"
              disabled={state.receiver !== "ready" || cache.busy}
              onClick={(event) => open("clear", event.currentTarget)}
            >
              <Icon name="trash" />
              <UiText text="清空缓存" />
            </Button>
          </div>

          {cache.result && (
            <p className="admin-settings-message" role="status">
              {cache.result.type === "queued" ? (
                <UiText text="已提交重新同步。" />
              ) : cache.result.type === "cleared" ? (
                <UiText
                  text="已清空节点缓存，删除 {count} 个文件。可在同步状态中查看恢复进度。"
                  values={{ count: cache.result.files }}
                />
              ) : cache.result.files === 0 ? (
                <UiText text="没有需要清理的旧文件。" />
              ) : (
                <UiText
                  text="已清理 {count} 个文件，共 {size}。"
                  values={{
                    count: cache.result.files,
                    size: bytes(cache.result.bytes),
                  }}
                />
              )}
            </p>
          )}
        </SettingsSection>
      )}
      <CachePolicySection
        node={cache.node}
        policy={cache.policy}
        editable={editable}
        busy={cache.busy}
      />
      <MaintenanceSections />
      <ConfirmDialog
        open={action !== undefined}
        title={label}
        description={
          clear ? (
            <UiText
              text="将删除节点 {node} 的公开内容、站点设置和节点策略的全部缓存副本，包括当前版本。后端会重新投递当前版本，期间读者页面可能暂时不可用。"
              values={{ node: cache.node }}
            />
          ) : prune ? (
            `${cache.node} · ${t("每类最多清理 200 个旧文件，保留当前副本和版本记录。")}`
          ) : (
            `${cache.node} · ${action && action !== "all" ? t(resources[action]) : t("全部副本")} · ${t("从后端重新发送当前版本。")}`
          )
        }
        intent={clear ? "danger" : prune ? "warning" : "default"}
        confirmLabel={label}
        error={cache.actionError}
        returnFocus={focus}
        onConfirm={() => (action ? cache.run(action) : false)}
        onConfirmed={() => setConfirmation(undefined)}
        onCancel={() => setConfirmation(undefined)}
      />
    </SettingsLayout>
  );
}

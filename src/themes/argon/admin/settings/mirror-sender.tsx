"use client";
import { adminDateTime } from "@/core/date-time";
import {
  createContext,
  createElement,
  useContext,
  useId,
  useState,
  type ReactNode,
} from "react";
import { useGeneralSaveSource } from "@/core/admin/general-settings/save";
import {
  SettingControl,
  useGeneralPage,
  useGeneralSettingsCatalog,
} from "@/core/admin/general-settings/page";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { useManagedNode } from "@/core/admin/managed-node";
import {
  isFullSyncActive,
  useMediaMirror,
} from "@/core/admin/use-media-mirror";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { randomUUID } from "@/core/browser/crypto";
import { UiText, useT } from "@/core/i18n/provider";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { OptionalPluginBoundary } from "@/core/plugins/runtime/optional-component";
import { AdminLoadingState } from "../components/loading-state";
import { Icon } from "../../components/icon";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Button, Form, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { useToastFeedback } from "../../components/ui/toast/feedback";
import styles from "./mirror-sender.module.css";

type Mirror = ReturnType<typeof useMediaMirror>;
type MirrorState = NonNullable<Mirror["state"]>;
type MirrorNode = MirrorState["nodes"][number];
type ReceiverProps = {
  node: MirrorNode;
  state: MirrorState;
  mirror: Mirror;
  label?: string;
};
type FullSyncProgress = NonNullable<MirrorNode["full_sync"]>;

const receiverPluginId = "core.media-mirror";
const receiverPageId = "settings";
const ReceiverContext = createContext<ReceiverProps | null>(null);

const fullSyncStatus = {
  queued: "正在排队",
  running: "正在同步",
  completed: "全量同步已完成",
  partial: "全量同步部分完成",
  cancelled: "全量同步已取消",
} satisfies Record<FullSyncProgress["status"], string>;

const readiness = {
  node_disabled: "节点已停用",
  unpaired: "节点尚未配对",
  credential_missing: "节点配对凭据不可用",
  not_installed: "节点未安装接收插件",
  deployment_denied: "节点部署已禁止接收服务",
  disabled: "未启用",
  receiver_upgrade_required: "等待升级接收插件",
  receiver_config_error: "节点未能应用策略",
  awaiting_receiver: "等待节点确认策略",
  ready: "接收策略已确认",
} satisfies Record<MirrorNode["readiness"], string>;

const unavailable = [
  "node_disabled",
  "unpaired",
  "credential_missing",
  "not_installed",
  "deployment_denied",
];

const prefixOptions = [
  { value: "inherit", label: "沿用部署配置" },
  { value: "private", label: "仅内部接收" },
  { value: "custom", label: "自定义资源路径" },
] as const;
type PrefixMode = (typeof prefixOptions)[number]["value"];
type Draft = {
  directory: string;
  mode: PrefixMode;
  prefix: string;
  stamp: string;
};

export function SenderSettings() {
  const receiver = useContext(ReceiverContext);
  // Existing receiver bundles call this SDK export inside their contributed page.
  return receiver ? <ReceiverSection {...receiver} /> : <MediaMirrorSettings />;
}

function MediaMirrorSettings() {
  const { baseUrl } = useAdminRequest();
  const selected = useManagedNode()?.selected;
  return (
    <MirrorPanel key={`${baseUrl}:${selected ?? ""}`} selected={selected} />
  );
}

function MirrorPanel({ selected }: { selected?: string }) {
  const mirror = useMediaMirror(selected);
  const { state, readError } = mirror;
  const page = useGeneralPage();
  const effective = useGeneralSettingsCatalog()?.pages.find(
    (p) => p.menu.meta.page_id === page?.menu.meta.page_id,
  );
  const contributions = effective?.components?.filter(
    (c) =>
      c.id === "core.media-mirror-sender.sender" ||
      c.id === "core.media-mirror.receiver",
  );
  const node = state?.nodes.find((item) => item.node_id === selected);
  return (
    <>
      {readError && (
        <div className="admin-settings-fields">
          <p role="alert" className="admin-settings-message is-error">
            <UiText text={readError.message} />
            {readError.automatic && (
              <>
                {" "}
                <UiText text="将自动重新检测。" />
              </>
            )}
          </p>
          <div className="admin-settings-actions">
            <Button
              className="admin-button"
              disabled={mirror.checking}
              onClick={mirror.refresh}
            >
              <Icon name="refresh" />
              <UiText text="重新检测" />
            </Button>
          </div>
        </div>
      )}
      {!state && !readError && (
        <AdminLoadingState compact label="正在检测媒体同步…" />
      )}
      {state &&
        (contributions ? (
          <>
            {!contributions.some(
              (c) => c.id === "core.media-mirror-sender.sender",
            ) && (
              <BackendSender
                state={state}
                mirror={mirror}
                progress={node?.full_sync}
              />
            )}
            {contributions.map((c) =>
              c.id === "core.media-mirror-sender.sender" &&
              c.control === "host.media-mirror.sender" ? (
                <BackendSender
                  key={c.id}
                  label={c.label}
                  state={state}
                  mirror={mirror}
                  progress={node?.full_sync}
                />
              ) : c.id === "core.media-mirror.receiver" ? (
                node?.receiver_enabled ? (
                  <ReceiverContext
                    key={c.id}
                    value={{ node, state, mirror, label: c.label }}
                  >
                    <SettingControl
                      component={c}
                      disabled={false}
                      onChange={() => {}}
                    />
                  </ReceiverContext>
                ) : null
              ) : (
                <SettingControl
                  key={c.id}
                  component={c}
                  disabled={false}
                  onChange={() => {}}
                />
              ),
            )}
          </>
        ) : (
          <>
            <BackendSender
              state={state}
              mirror={mirror}
              progress={node?.full_sync}
            />
            {node?.receiver_enabled && (
              <ReceiverContribution node={node} state={state} mirror={mirror} />
            )}
          </>
        ))}
    </>
  );
}

function ReceiverContribution(props: ReceiverProps) {
  const user = useAdminAccount();
  const { adminPages, catalog, components } = useAdminPluginRuntime();
  const registration = adminPages.find(
    (page) => page.pluginId === receiverPluginId && page.id === receiverPageId,
  );
  const Page =
    registration && components.get(receiverPluginId)?.[registration.component];
  if (!registration || !Page || !can(user, registration.permission, null))
    return null;
  const build = catalog?.plugins.find(
    (plugin) => plugin.id === receiverPluginId,
  )?.build;
  return (
    <OptionalPluginBoundary key={build}>
      <ReceiverContext value={props}>
        {createElement(Page, {
          pluginId: receiverPluginId,
          pageId: receiverPageId,
        })}
      </ReceiverContext>
    </OptionalPluginBoundary>
  );
}

function ReceiverSection(props: ReceiverProps) {
  const id = useId();
  return (
    <section className="admin-settings-section" aria-labelledby={id}>
      <header className="admin-settings-section-heading">
        <h2 id={id}>
          <UiText text={props.label ?? "前端接收"} />
        </h2>
      </header>
      <Receiver {...props} />
    </section>
  );
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>
        <UiText text={label} />
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function MirrorProgress({
  label,
  progress,
  stage,
  waitingFor,
}: {
  label: string;
  progress?: FullSyncProgress | null;
  stage: "queued" | "confirmed";
  waitingFor?: string;
}) {
  const id = useId();
  const t = useT();
  if (!progress) return null;
  const amount = progress[stage];
  const total = progress.total;
  const count = t("{done}/{total} 个文件", { done: amount, total });
  return (
    <div className={styles.progress}>
      <div className={styles.progressHeading}>
        <span id={id}>
          <UiText text={label} />
        </span>
        <span>{count}</span>
      </div>
      {total > 0 && (
        <progress
          aria-labelledby={id}
          aria-valuetext={count}
          value={amount}
          max={total}
        />
      )}
      {stage === "confirmed" && (
        <div className={styles.progressNotes}>
          <UiText
            text={
              waitingFor && isFullSyncActive(progress)
                ? waitingFor
                : fullSyncStatus[progress.status]
            }
          />
          {progress.failed > 0 && (
            <span>{t("{count} 个失败", { count: progress.failed })}</span>
          )}
          {progress.skipped > 0 && (
            <span>{t("{count} 个跳过", { count: progress.skipped })}</span>
          )}
        </div>
      )}
    </div>
  );
}

function BackendSender({
  label = "后端发送",
  state,
  mirror,
  progress,
}: {
  state: MirrorState;
  mirror: Mirror;
  progress?: FullSyncProgress | null;
  label?: string;
}) {
  const t = useT();
  const id = useId();
  const notify = useToastFeedback();
  const config = state.sender_settings;
  const taskState = !state.sender_available
    ? "后端发送插件未登记或版本不符"
    : !state.sender_enabled
      ? "未启用"
      : state.delivery_enabled
        ? "投递任务已就绪"
        : "投递任务未就绪";
  return (
    <section className="admin-settings-section" aria-labelledby={id}>
      <header className="admin-settings-section-heading">
        <div>
          <h2 id={id}>
            <UiText text={label} />
          </h2>
          <p>
            <UiText text="全站 · 部署配置只读" />
          </p>
        </div>
        <label className={styles.toggle}>
          <UiText text="启用后端发送" />
          <Switch
            checked={state.sender_enabled}
            aria-label={t("启用后端发送")}
            disabled={
              mirror.busy || !!mirror.readError || !state.sender_available
            }
            onCheckedChange={async (enabled) => {
              const notice = await mirror.toggleSender(enabled);
              if (notice) notify(notice.message, notice.tone);
            }}
          />
        </label>
      </header>
      <div className="admin-settings-fields">
        <dl className={styles.metrics}>
          {config && (
            <>
              <Metric label="原件目录">
                <code dir="ltr">{config.uploads_path}</code>
              </Metric>
              <Metric label="请求超时">
                {t("{count} 秒", { count: config.request_timeout_seconds })}
              </Metric>
              <Metric label="最大尝试次数">{config.max_attempts}</Metric>
              <Metric label="每批数量">{config.batch_size}</Metric>
            </>
          )}
          <Metric label="投递任务">{t(taskState)}</Metric>
        </dl>
        <MirrorProgress
          stage="queued"
          label="已加入发送队列"
          progress={progress}
        />
        {!config && (
          <p className="admin-settings-hint">
            <UiText text="当前后端版本未提供发送配置。" />
          </p>
        )}
      </div>
    </section>
  );
}

function receiverStatus(node: MirrorNode, state: MirrorState) {
  if (node.readiness !== "ready") return readiness[node.readiness];
  if (node.connection === "rejected") return "接收端拒绝或不支持配对同步";
  if (node.connection === "unreachable") return "接收端无法连接";
  if (node.connection !== "online") return "连接尚未确认";
  if (!state.sender_available || !state.sender_enabled)
    return "接收端在线，后端发送未启用";
  if (!state.delivery_enabled) return "投递任务未就绪";
  if (node.queue.failed) return "存在投递失败";
  if (
    isFullSyncActive(node.full_sync) ||
    node.queue.pending ||
    node.scan_pending
  )
    return "同步中";
  return node.queue.last_success_at ? "已同步" : "接收端在线，暂无待同步文件";
}

function Receiver({ node, state, mirror }: ReceiverProps) {
  const t = useT();
  const id = useId();
  const notify = useToastFeedback();
  const [draft, setDraft] = useState<Draft>();
  const [fullRequest, setFullRequest] = useState<string>();
  const stamp = `${state.source_epoch}:${node.policy_revision}:${node.build}`;
  const settings = node.receiver_settings;
  const prefix = settings?.public_prefix;
  const base: Draft = {
    directory: settings?.receive_directory ?? "",
    mode: prefix == null ? "inherit" : prefix === "" ? "private" : "custom",
    prefix: prefix ?? "",
    stamp,
  };
  const current = draft ?? base;
  const dirty =
    (!settings && !!draft) ||
    current.directory.trim() !== base.directory ||
    current.mode !== base.mode ||
    (current.mode === "custom" && current.prefix.trim() !== base.prefix);
  // A confirmed or reverted draft must not reappear after a later server update.
  if (draft && !dirty) setDraft(undefined);
  const conflict = dirty && current.stamp !== stamp;
  const writable =
    !mirror.busy &&
    !mirror.readError &&
    !!node.build &&
    node.policy_revision > 0 &&
    !unavailable.includes(node.readiness);
  const pathsWritable = writable && !!settings && node.paths_configurable;
  const senderReady =
    state.sender_available && state.sender_enabled && state.delivery_enabled;
  const receiverReady =
    node.readiness === "ready" && node.connection === "online";
  const canSync = writable && senderReady && receiverReady;
  const waitingFor = !senderReady
    ? "等待后端发送就绪"
    : !receiverReady
      ? "等待前端接收就绪"
      : undefined;
  const canStartFull =
    canSync &&
    !dirty &&
    node.full_sync !== undefined &&
    !isFullSyncActive(node.full_sync);
  const defaultDirectory = node.default_receive_directory;
  const effectiveDirectory = node.effective_receive_directory;
  const hasDistinctDirectory =
    !!effectiveDirectory && effectiveDirectory !== defaultDirectory;
  const directoryHelp = [
    defaultDirectory && `${id}-default-directory`,
    hasDistinctDirectory && `${id}-effective-directory`,
  ]
    .filter(Boolean)
    .join(" ");
  useNodeSwitchGuard(dirty);
  const edit = (change: Partial<Draft>) =>
    setDraft({ ...(dirty ? current : base), ...change });

  async function save() {
    if (!pathsWritable || !dirty || conflict) return;
    const path = current.prefix.trim();
    if (current.mode === "custom" && !path) {
      notify("接收目录或前端资源路径无效。");
      return;
    }
    const options: Record<string, string> = {
      receive_directory: current.directory.trim(),
    };
    if (current.mode !== "inherit")
      options.public_prefix = current.mode === "private" ? "" : path;
    const notice = await mirror.changeReceiver(node, { options });
    if (!notice) return false;
    if (notice.tone === "success") setDraft(undefined);
    notify(notice.message, notice.tone);
    return notice.tone === "success";
  }
  const hosted = useGeneralSaveSource({
    dirty,
    busy: mirror.busy,
    invalid:
      conflict ||
      !pathsWritable ||
      (current.mode === "custom" && !current.prefix.trim()),
    save,
    reset: () => setDraft(undefined),
  });
  return (
    <section className="admin-settings-fields" aria-labelledby={id}>
      <div className={styles.targetHeader}>
        <h3 id={id}>
          <bdi>{node.node_id}</bdi>
        </h3>
        <label className={styles.toggle}>
          <UiText text="启用媒体同步" />
          <Switch
            aria-label={`${t("启用媒体同步")} · ${node.node_id}`}
            checked={node.receiver_enabled}
            disabled={!writable || dirty}
            onCheckedChange={async (enabled) => {
              const notice = await mirror.changeReceiver(node, { enabled });
              if (notice) notify(notice.message, notice.tone);
            }}
          />
        </label>
      </div>
      <dl className={styles.metrics}>
        <Metric label="状态">{t(receiverStatus(node, state))}</Metric>
        <Metric label="待投递">{node.queue.pending}</Metric>
        <Metric label="失败">{node.queue.failed}</Metric>
        <Metric label="最近确认">
          {node.queue.last_success_at ? (
            <time dateTime={node.queue.last_success_at}>
              {adminDateTime(node.queue.last_success_at, { zone: true })}
            </time>
          ) : (
            t("暂无回执")
          )}
        </Metric>
      </dl>
      <MirrorProgress
        stage="confirmed"
        label="已确认接收"
        progress={node.full_sync}
        waitingFor={waitingFor}
      />
      <div className={styles.form}>
        {settings ? (
          <Form
            data-general-submit
            id={`${id}-paths`}
            className={styles.pathFields}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div className="admin-settings-field">
              <label htmlFor={`${id}-directory`}>
                <UiText text="媒体库数据接收位置" />
              </label>
              <TextField
                id={`${id}-directory`}
                className={styles.pathInput}
                aria-describedby={directoryHelp || undefined}
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                maxLength={160}
                placeholder={t("使用默认接收目录")}
                value={current.directory}
                disabled={!pathsWritable}
                onChange={(event) => edit({ directory: event.target.value })}
              />
              {defaultDirectory && (
                <p
                  id={`${id}-default-directory`}
                  className={styles.directoryHint}
                >
                  <UiText text="默认接收目录" />{" "}
                  <code dir="ltr">{defaultDirectory}</code>
                </p>
              )}
              {hasDistinctDirectory && (
                <p
                  id={`${id}-effective-directory`}
                  className={styles.directoryHint}
                >
                  <UiText text="当前生效目录" />{" "}
                  <code dir="ltr">{effectiveDirectory}</code>
                </p>
              )}
            </div>
            <div className="admin-settings-field">
              <label htmlFor={`${id}-mode`}>
                <UiText text="资源访问方式" />
              </label>
              <Select
                id={`${id}-mode`}
                name="prefix_mode"
                label="资源访问方式"
                programOptions
                options={prefixOptions}
                value={current.mode}
                disabled={!pathsWritable}
                onValueChange={(mode) => {
                  if (
                    mode === "inherit" ||
                    mode === "private" ||
                    mode === "custom"
                  )
                    edit({ mode });
                }}
              />
              {current.mode === "custom" && (
                <>
                  <label htmlFor={`${id}-prefix`}>
                    <UiText text="前端资源路径" />
                  </label>
                  <TextField
                    id={`${id}-prefix`}
                    className={styles.pathInput}
                    dir="ltr"
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={512}
                    placeholder="/uploads"
                    value={current.prefix}
                    disabled={!pathsWritable}
                    onChange={(event) => edit({ prefix: event.target.value })}
                    required
                  />
                </>
              )}
            </div>
          </Form>
        ) : (
          <p className="admin-settings-hint">
            <UiText text="当前后端版本未提供接收路径设置。" />
          </p>
        )}
        {settings && node.build && !node.paths_configurable && (
          <p className="admin-settings-hint">
            <UiText text="当前接收插件版本不支持编辑路径。" />
          </p>
        )}
        {conflict && (
          <p role="status" className="admin-settings-hint">
            <UiText text="节点配置已更新，你的编辑已保留。" />
          </p>
        )}
        <div className={`admin-settings-actions ${styles.actions}`}>
          {settings && !hosted && (
            <Button
              className="admin-button admin-button-primary"
              type="submit"
              form={`${id}-paths`}
              disabled={!pathsWritable || !dirty || conflict}
            >
              <Icon name="save" />
              <UiText text="保存接收设置" />
            </Button>
          )}
          {dirty && !hosted && (
            <Button
              className="admin-button"
              disabled={mirror.busy}
              onClick={() => setDraft(undefined)}
            >
              <UiText text={conflict ? "载入最新配置" : "放弃修改"} />
            </Button>
          )}
          <div className={styles.syncActions}>
            <Button
              className="admin-button"
              disabled={!canSync || dirty}
              onClick={async () => {
                const notice = await mirror.sync(node);
                if (notice) notify(notice.message, notice.tone);
              }}
            >
              <Icon name="refresh" />
              <UiText text="立即同步" />
            </Button>
            <Button
              className="admin-button"
              disabled={!canStartFull}
              onClick={() => setFullRequest(randomUUID())}
            >
              <Icon name="archive" />
              <UiText text="全量同步" />
            </Button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={!!fullRequest}
        title={t("全量同步到 {node}？", { node: node.node_id })}
        description="将把后端媒体库中的文件重新投递到此节点，包括已确认接收的文件。"
        confirmLabel="开始全量同步"
        confirmDisabled={!canStartFull}
        onCancel={() => setFullRequest(undefined)}
        onConfirmed={() => setFullRequest(undefined)}
        onConfirm={async () => {
          if (!fullRequest || !canStartFull) return false;
          const notice = await mirror.fullSync(node, fullRequest);
          if (notice) notify(notice.message, notice.tone);
          return notice?.tone === "success";
        }}
      />
    </section>
  );
}

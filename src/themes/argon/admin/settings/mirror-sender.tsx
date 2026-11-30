"use client";
import { useId, useState, type ReactNode } from "react";
import { useManagedNode } from "@/core/admin/managed-node";
import { useMediaMirror } from "@/core/admin/use-media-mirror";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { useAdminRequest } from "@/core/admin/account-context";
import { UiText, useT } from "@/core/i18n/provider";
import { AdminLoadingState } from "../components/loading-state";
import { Icon } from "../../components/icon";
import { Button, Form, TextField } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { useToastFeedback } from "../../components/ui/toast/feedback";
import styles from "./mirror-sender.module.css";

type Mirror = ReturnType<typeof useMediaMirror>;
type MirrorState = NonNullable<Mirror["state"]>;
type MirrorNode = MirrorState["nodes"][number];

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
  const { baseUrl } = useAdminRequest();
  const selected = useManagedNode()?.selected;
  return (
    <MirrorPanel key={`${baseUrl}:${selected ?? ""}`} selected={selected} />
  );
}

function MirrorPanel({ selected }: { selected?: string }) {
  const mirror = useMediaMirror();
  const id = useId();
  const { state, readError } = mirror;
  const nodes = state?.nodes.filter(
    (node) => !selected || node.node_id === selected,
  );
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
      {state && (
        <>
          <BackendSender state={state} mirror={mirror} />
          <section className="admin-settings-section" aria-labelledby={id}>
            <header className="admin-settings-section-heading">
              <h2 id={id}>
                <UiText text="前端接收" />
              </h2>
            </header>
            {nodes?.length ? (
              nodes.map((node) => (
                <Receiver
                  key={node.node_id}
                  node={node}
                  state={state}
                  mirror={mirror}
                />
              ))
            ) : (
              <div className="admin-settings-fields">
                <p className="admin-settings-hint">
                  <UiText text="当前没有已登记的目标节点。" />
                </p>
              </div>
            )}
          </section>
        </>
      )}
    </>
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

function BackendSender({
  state,
  mirror,
}: {
  state: MirrorState;
  mirror: Mirror;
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
            <UiText text="后端发送" />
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
  if (node.queue.pending || node.scan_pending) return "同步中";
  return node.queue.last_success_at ? "已同步" : "接收端在线，暂无待同步文件";
}

function Receiver({
  node,
  state,
  mirror,
}: {
  node: MirrorNode;
  state: MirrorState;
  mirror: Mirror;
}) {
  const t = useT();
  const id = useId();
  const notify = useToastFeedback();
  const [draft, setDraft] = useState<Draft>();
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
  const canSync =
    writable &&
    state.sender_available &&
    state.sender_enabled &&
    state.delivery_enabled &&
    node.readiness === "ready" &&
    node.connection === "online";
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
    if (!notice) return;
    if (notice.tone === "success") setDraft(undefined);
    notify(notice.message, notice.tone);
  }

  return (
    <section
      className={`admin-settings-fields ${styles.receiver}`}
      aria-labelledby={id}
    >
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
              {new Date(node.queue.last_success_at).toLocaleString()}
            </time>
          ) : (
            t("暂无回执")
          )}
        </Metric>
      </dl>
      <div className={styles.form}>
        {settings ? (
          <Form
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
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                maxLength={160}
                placeholder={t("使用默认接收目录")}
                value={current.directory}
                disabled={!pathsWritable}
                onChange={(event) => edit({ directory: event.target.value })}
              />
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
        <div className="admin-settings-actions">
          {settings && (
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
          {dirty && (
            <Button
              className="admin-button"
              disabled={mirror.busy}
              onClick={() => setDraft(undefined)}
            >
              <UiText text={conflict ? "载入最新配置" : "放弃修改"} />
            </Button>
          )}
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
        </div>
      </div>
    </section>
  );
}

"use client";
import { useEffect, useId, useState } from "react";
import type {
  MediaMirrorConfig,
  MediaMirrorSettingsState,
  MediaMirrorTarget,
} from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import {
  Button,
  TextField,
  Form,
} from "@/themes/argon/components/ui/primitives";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { Icon } from "@/themes/argon/components/icon";
import { Switch } from "@/themes/argon/components/ui/switch";
import { Select } from "@/themes/argon/components/ui/select";
import { useToast } from "@/themes/argon/components/ui/toast/toast-provider";
import { RouteLink } from "@/themes/argon/components/ui/route-link";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import { useAdminRequest } from "@/core/admin/account-context";
import {
  readMediaMirrorSettings,
  saveMediaMirrorSettings,
} from "@/core/contracts/settings";
import styles from "./mirror-sender.module.css";

type Settings = MediaMirrorSettingsState;

function settingsValue(state: Settings): MediaMirrorConfig {
  return {
    request_timeout_seconds: state.settings?.request_timeout_seconds ?? 180,
    targets: state.settings?.targets ?? {},
  };
}

function TargetFields({
  node,
  value,
  saved,
  onChange,
  onRemove,
}: {
  node: string;
  value: MediaMirrorTarget;
  saved: Settings;
  onChange: (value: MediaMirrorTarget) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const t = useT();
  const status = saved.statuses?.[node];
  const initial = saved.settings?.targets?.[node];
  const tokenReady =
    initial?.token_env === value.token_env
      ? saved.token_configured?.[node]
      : undefined;

  return (
    <section className={styles.target} aria-labelledby={`${id}-title`}>
      <header className={styles.targetHeader}>
        <h3 className={styles.targetTitle} id={`${id}-title`}>
          {node}
        </h3>
        <Button
          className="admin-button"
          onClick={onRemove}
          aria-label={t("移除目标 {node}", { node })}
        >
          <Icon name="trash" />
          <UiText text="移除" />
        </Button>
      </header>
      <div className="admin-settings-two-col">
        <div className="admin-settings-field">
          <label htmlFor={`${id}-origin`}>
            <UiText text="接收地址" />
          </label>
          <TextField
            id={`${id}-origin`}
            type="url"
            value={value.receiver_url}
            maxLength={512}
            placeholder="https://receiver.example.com:3436"
            spellCheck={false}
            autoComplete="off"
            required
            onChange={(event) =>
              onChange({ ...value, receiver_url: event.target.value })
            }
          />
        </div>
        <div className="admin-settings-field">
          <label htmlFor={`${id}-token`}>
            <UiText text="令牌环境变量名" />
          </label>
          <TextField
            id={`${id}-token`}
            value={value.token_env}
            maxLength={150}
            spellCheck={false}
            autoComplete="off"
            required
            onChange={(event) =>
              onChange({ ...value, token_env: event.target.value })
            }
            aria-describedby={`${id}-token-hint`}
          />
          <small id={`${id}-token-hint`}>
            <UiText
              text={
                tokenReady === undefined
                  ? "填入后端部署环境中令牌的变量名。"
                  : tokenReady
                    ? "后端已加载该变量。"
                    : "后端尚未加载该变量。"
              }
            />
          </small>
        </div>
      </div>
      <div className="admin-settings-toggle">
        <label htmlFor={`${id}-private-http`}>
          <UiText text="允许私有地址使用 HTTP" />
        </label>
        <Switch
          id={`${id}-private-http`}
          aria-label={t("允许私有地址使用 HTTP")}
          checked={value.allow_private_http ?? false}
          onCheckedChange={(allow_private_http) =>
            onChange({ ...value, allow_private_http })
          }
        />
      </div>
      {status && (
        <dl className={styles.status}>
          <div>
            <dt>
              <UiText text="待发送" />
            </dt>
            <dd>{status.pending ?? 0}</dd>
          </div>
          <div>
            <dt>
              <UiText text="失败" />
            </dt>
            <dd>{status.failed ?? 0}</dd>
          </div>
          {status.last_success_at && (
            <div>
              <dt>
                <UiText text="最近成功" />
              </dt>
              <dd>
                <time dateTime={status.last_success_at}>
                  {new Date(status.last_success_at).toLocaleString()}
                </time>
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

export function SenderSettings() {
  const { baseUrl } = useAdminRequest();
  const [initial, setInitial] = useState<Settings>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void readMediaMirrorSettings(baseUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setInitial(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("无法读取媒体镜像发送设置。");
      });
    return () => controller.abort();
  }, [baseUrl, attempt]);

  return (
    <section className="admin-settings-section">
      <div className="admin-settings-section-heading">
        <div>
          <h2>
            <UiText text="后端发送" />
          </h2>
          <p>
            <UiText text="选择目标前端节点及其专用接收地址。" />
          </p>
        </div>
      </div>
      {initial ? (
        <SenderEditor initial={initial} />
      ) : (
        <div className="admin-settings-fields">
          {error ? (
            <div role="alert" className="admin-settings-message is-error">
              <UiText text={error} />
              <Button
                className="admin-button"
                onClick={() => {
                  setError("");
                  setAttempt((value) => value + 1);
                }}
              >
                <UiText text="重新读取" />
              </Button>
            </div>
          ) : (
            <AdminLoadingState label="正在读取发送设置…" compact />
          )}
        </div>
      )}
    </section>
  );
}

function SenderEditor({ initial }: { initial: Settings }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const toast = useToast();
  const t = useT();
  const timeoutId = useId();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => settingsValue(initial));
  const [busy, setBusy] = useState<"save" | "read">();
  const [error, setError] = useState("");
  const targets = draft.targets ?? {};
  const entries = Object.entries(targets);
  const timeout = draft.request_timeout_seconds;
  const available = (saved.available_nodes ?? []).filter(
    (node) => !Object.hasOwn(targets, node),
  );
  const [selected, setSelected] = useState("");
  const next = available.includes(selected) ? selected : available[0];
  const dirty = JSON.stringify(draft) !== JSON.stringify(settingsValue(saved));
  useNodeSwitchGuard(dirty, Boolean(busy));
  const valid =
    timeout !== undefined &&
    Number.isInteger(timeout) &&
    timeout >= 10 &&
    timeout <= 240 &&
    entries.every(
      ([, target]) => target.receiver_url.trim() && target.token_env.trim(),
    );

  function adopt(state: Settings) {
    setSaved(state);
    setDraft(settingsValue(state));
  }

  async function refresh() {
    if (busy || dirty) return;
    setBusy("read");
    setError("");
    try {
      adopt((await readMediaMirrorSettings(baseUrl)).data);
    } catch {
      setError(t("无法刷新发送状态。"));
    } finally {
      setBusy(undefined);
    }
  }

  async function save() {
    if (!dirty || !valid || busy) return;
    setBusy("save");
    setError("");
    try {
      const { data } = await saveMediaMirrorSettings(
        baseUrl,
        {
          expected_revision: saved.revision,
          settings: {
            ...draft,
            targets: Object.fromEntries(
              entries.map(([node, target]) => [
                node,
                {
                  ...target,
                  receiver_url: target.receiver_url.trim(),
                  token_env: target.token_env.trim(),
                },
              ]),
            ),
          },
        },
        csrfToken,
      );
      adopt(data);
      toast.show({
        id: "media-mirror-sender",
        title: "发送设置已保存",
        tone: "success",
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("无法保存发送设置。"),
      );
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Form
      className="admin-settings-fields"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {!saved.sender_enabled && (
        <div
          className={`admin-settings-message ${styles.notice}`}
          role="status"
        >
          <UiText text="在插件管理启用「媒体镜像发送」后开始投递。" />
          <RouteLink
            href="/admin/settings/plugins"
            className="admin-settings-link"
          >
            <UiText text="插件管理" />
          </RouteLink>
        </div>
      )}
      {saved.source === "deployment" && (
        <p className="admin-settings-hint">
          <UiText text="当前沿用部署 YAML。保存后以后台设置为准。" />
        </p>
      )}
      <fieldset
        disabled={Boolean(busy)}
        className={`admin-settings-form ${styles.fields}`}
      >
        <div className={`admin-settings-field ${styles.node}`}>
          <label htmlFor={timeoutId}>
            <UiText text="单个文件投递超时（秒）" />
          </label>
          <TextField
            id={timeoutId}
            type="number"
            value={Number.isNaN(timeout) ? "" : timeout}
            min={10}
            max={240}
            step={1}
            required
            onChange={(event) =>
              setDraft({
                ...draft,
                request_timeout_seconds: event.target.valueAsNumber,
              })
            }
          />
        </div>
        {entries.map(([node, target]) => (
          <TargetFields
            key={node}
            node={node}
            saved={saved}
            value={target}
            onChange={(value) =>
              setDraft({ ...draft, targets: { ...targets, [node]: value } })
            }
            onRemove={() => {
              const updated = { ...targets };
              delete updated[node];
              setDraft({ ...draft, targets: updated });
            }}
          />
        ))}
        {next && (
          <div className="admin-settings-inline-actions">
            <Select
              name="media-mirror-target"
              label="目标节点"
              options={available.map((value) => ({ value, label: value }))}
              value={next}
              onValueChange={setSelected}
            />
            <Button
              className="admin-button"
              onClick={() =>
                setDraft({
                  ...draft,
                  targets: {
                    ...targets,
                    [next]: {
                      receiver_url: "",
                      token_env: `EVERUNFOLD_MEDIA_MIRROR_${next.toUpperCase().replace(/[^A-Z0-9_]/g, "_")}_TOKEN`,
                      allow_private_http: false,
                    },
                  },
                })
              }
            >
              <Icon name="plus" />
              <UiText text="添加目标" />
            </Button>
          </div>
        )}
        {!entries.length && !next && (
          <p className="admin-settings-hint">
            <UiText text="请先登记要接收媒体的前端节点。" />
          </p>
        )}
      </fieldset>
      {error && (
        <p
          role="alert"
          className={`admin-settings-message is-error ${styles.notice}`}
        >
          {error}
        </p>
      )}
      <div className="admin-settings-inline-actions">
        <Button
          className="admin-button admin-button-primary"
          type="submit"
          disabled={!dirty || !valid || Boolean(busy)}
        >
          <Icon name={busy === "save" ? "refresh" : "check"} />
          <UiText text={busy === "save" ? "正在保存…" : "保存发送设置"} />
        </Button>
        {dirty ? (
          <Button
            className="admin-button"
            disabled={Boolean(busy)}
            onClick={() => {
              setDraft(settingsValue(saved));
              setError("");
            }}
          >
            <UiText text="撤销修改" />
          </Button>
        ) : (
          <Button
            className="admin-button"
            disabled={Boolean(busy)}
            onClick={() => {
              void refresh();
            }}
          >
            <Icon name="refresh" />
            <UiText text="刷新状态" />
          </Button>
        )}
      </div>
    </Form>
  );
}

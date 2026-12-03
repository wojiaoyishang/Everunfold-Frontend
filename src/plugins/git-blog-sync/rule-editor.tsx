import { useEffect, useRef, useState } from "react";
import {
  Button,
  ConfirmDialog,
  Form,
  Icon,
  RouteLink,
  Select,
  SettingsSaveBar,
  SettingsSectionCard,
  SettingsToggle,
  TextArea,
  TextField,
  randomUUID,
  useAdminRequest,
  useNodeSwitchGuard,
} from "@everunfold/plugin-sdk/client";
import {
  listFiles,
  prefix,
  providerLabel,
  saveRule,
  syncState,
  type Provider,
  type Rule,
  type SyncedFile,
} from "./api";
import styles from "./rules.module.css";

function fields(rule: Rule | null) {
  return {
    provider: rule?.provider ?? ("gitee" as Provider),
    repository: rule?.repository ?? "",
    branch: rule?.branch ?? "main",
    patterns: rule?.paths.join("\n") ?? "README.md",
    enabled: rule?.enabled ?? false,
    secret: "",
    token: "",
    clearToken: false,
  };
}

export function RuleEditor({
  rule,
  onBack,
}: {
  rule: Rule | null;
  onBack: () => void;
}) {
  const admin = useAdminRequest();
  const [id] = useState(() => rule?.id ?? randomUUID());
  const [draft, setDraft] = useState(() => fields(rule));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const savingRequest = useRef<AbortController | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(fields(rule));
  useNodeSwitchGuard(dirty, saving);
  useEffect(() => () => savingRequest.current?.abort(), []);
  const [tab, setTab] = useState<"config" | "files">("config");
  const patterns = draft.patterns
    .split(/\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const changedSource =
    !!rule &&
    (draft.repository.trim().toLowerCase() !== rule.repository.toLowerCase() ||
      draft.provider !== rule.provider);
  const hasSecret = !!rule?.secret_configured && !changedSource;
  const hasToken = !!rule?.token_configured && !changedSource;
  const invalid =
    !/^[\w.-]+\/[\w.-]+$/.test(draft.repository.trim()) ||
    !draft.branch.trim() ||
    !patterns.some((p) => !p.startsWith("!")) ||
    (draft.enabled && !hasSecret && !draft.secret.trim());
  function update(patch: Partial<typeof draft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setError("");
  }
  async function save() {
    if (invalid || savingRequest.current) return false;
    const ctrl = new AbortController();
    savingRequest.current = ctrl;
    setSaving(true);
    setError("");
    try {
      await saveRule(
        admin,
        id,
        {
          provider: draft.provider,
          repository: draft.repository.trim(),
          branch: draft.branch.trim(),
          paths: patterns,
          enabled: draft.enabled,
          revision: rule?.revision ?? 0,
          ...(draft.secret ? { webhook_secret: draft.secret } : {}),
          ...(draft.token
            ? { access_token: draft.token }
            : draft.clearToken
              ? { access_token: "" }
              : {}),
        },
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) onBack();
      return true;
    } catch (e) {
      if (!ctrl.signal.aborted)
        setError(e instanceof Error ? e.message : "保存失败。");
      return false;
    } finally {
      savingRequest.current = null;
      if (!ctrl.signal.aborted) setSaving(false);
    }
  }
  return (
    <Form
      id={`git-sync-rule-${id}`}
      className="admin-settings-form admin-density-controls"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty) void save();
      }}
    >
      <div className={styles.navigation}>
        <Button
          className="admin-button"
          disabled={saving}
          onClick={() => (dirty ? setDiscard(true) : onBack())}
        >
          <Icon name="arrow-left" /> 返回列表
        </Button>
        <h2>{rule ? rule.repository : "新增同步规则"}</h2>
      </div>
      {rule && (
        <div
          className={`admin-draft-tabs ${styles.tabs}`}
          role="group"
          aria-label="规则详情"
        >
          <Button
            aria-pressed={tab === "config"}
            onClick={() => setTab("config")}
          >
            规则设置
          </Button>
          <Button
            aria-pressed={tab === "files"}
            onClick={() => setTab("files")}
          >
            同步结果
          </Button>
        </div>
      )}
      {tab === "files" && rule ? (
        <Results rule={rule} />
      ) : (
        <fieldset className="admin-settings-form" disabled={saving}>
          <SettingsSectionCard id="git-sync-source" title="仓库与文件">
            <SettingsToggle
              label="启用同步"
              value={draft.enabled}
              onChange={(enabled) => update({ enabled })}
              disabled={saving}
            />
            <div className="admin-settings-two-col">
              <div className="admin-settings-field">
                <label htmlFor="git-sync-provider">托管平台</label>
                <Select
                  id="git-sync-provider"
                  name="provider"
                  label="托管平台"
                  disabled={saving}
                  value={draft.provider}
                  options={[
                    { value: "gitee", label: "Gitee" },
                    { value: "github", label: "GitHub" },
                  ]}
                  onValueChange={(value) => {
                    if (value === "github" || value === "gitee")
                      update({ provider: value });
                  }}
                />
              </div>
              <div className="admin-settings-field">
                <label htmlFor="git-sync-branch">分支</label>
                <TextField
                  id="git-sync-branch"
                  autoComplete="off"
                  spellCheck={false}
                  value={draft.branch}
                  onChange={(e) => update({ branch: e.target.value })}
                />
              </div>
            </div>
            <div className="admin-settings-field">
              <label htmlFor="git-sync-repository">仓库</label>
              <TextField
                id="git-sync-repository"
                autoComplete="off"
                spellCheck={false}
                placeholder="owner/repo"
                value={draft.repository}
                onChange={(e) => update({ repository: e.target.value })}
              />
            </div>
            <div className="admin-settings-field">
              <label htmlFor="git-sync-patterns">文件匹配规则</label>
              <TextArea
                id="git-sync-patterns"
                rows={4}
                spellCheck={false}
                value={draft.patterns}
                placeholder={"README.md\ndocs/**/*.md\n!docs/archive/**"}
                onChange={(e) => update({ patterns: e.target.value })}
                aria-describedby="git-sync-globs"
              />
              <small id="git-sync-globs">
                每行一条，相对仓库根目录。<code>*.md</code> 匹配当前目录，
                <code>docs/**/*.md</code> 包含子目录，
                <code>!docs/archive/**</code> 排除归档目录。
              </small>
            </div>
          </SettingsSectionCard>
          <SettingsSectionCard id="git-sync-credentials" title="Webhook 与凭据">
            <div className="admin-settings-field">
              <label htmlFor="git-sync-webhook">Webhook 路径</label>
              <TextField
                id="git-sync-webhook"
                readOnly
                value={prefix + "/webhooks/" + id}
                onFocus={(e) => e.target.select()}
                aria-describedby="git-sync-webhook-help"
              />
              <small id="git-sync-webhook-help">
                在 {providerLabel(draft.provider)} 的 Webhook
                设置中填入后端公开域名和此路径，事件选择 Push。
              </small>
            </div>
            <div className="admin-settings-two-col">
              <div className="admin-settings-field">
                <label htmlFor="git-sync-secret">Webhook 密钥</label>
                <TextField
                  id="git-sync-secret"
                  type="password"
                  value={draft.secret}
                  autoComplete="new-password"
                  onChange={(e) => update({ secret: e.target.value })}
                  placeholder={
                    hasSecret
                      ? "已设置，留空保留"
                      : "与仓库 Webhook 使用相同密钥"
                  }
                />
              </div>
              <div className="admin-settings-field">
                <label htmlFor="git-sync-token">仓库访问令牌</label>
                <TextField
                  id="git-sync-token"
                  type="password"
                  autoComplete="new-password"
                  value={draft.token}
                  onChange={(e) =>
                    update({ token: e.target.value, clearToken: false })
                  }
                  placeholder={
                    hasToken ? "已设置，留空保留" : "公开仓库通常可留空"
                  }
                />
              </div>
            </div>
            {hasToken && (
              <SettingsToggle
                label="清除已保存的访问令牌"
                value={draft.clearToken}
                onChange={(clearToken) => update({ clearToken, token: "" })}
                disabled={saving}
              />
            )}
          </SettingsSectionCard>
        </fieldset>
      )}
      {error && (
        <p className="admin-library-feedback" role="alert">
          {error}
        </p>
      )}
      <SettingsSaveBar
        form={`git-sync-rule-${id}`}
        dirty={dirty}
        invalid={invalid}
        busy={saving}
        status={null}
        onSave={save}
        onReset={() => {
          setDraft(fields(rule));
          setError("");
        }}
      />
      <ConfirmDialog
        open={discard}
        title="放弃未保存的修改？"
        confirmLabel="放弃并返回"
        intent="warning"
        onCancel={() => setDiscard(false)}
        onConfirm={async () => true}
        onConfirmed={onBack}
      />
    </Form>
  );
}

function Results({ rule }: { rule: Rule }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [files, setFiles] = useState<SyncedFile[]>([]);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    listFiles({ baseUrl, csrfToken }, rule.id, ctrl.signal)
      .then((r) => {
        if (!ctrl.signal.aborted) setFiles(r.files);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof Error ? e.message : "读取文件失败。");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setPending(false);
      });
    return () => ctrl.abort();
  }, [baseUrl, csrfToken, rule.id, reload]);
  return (
    <SettingsSectionCard
      id="git-sync-files"
      title="同步结果"
      description={[syncState(rule), rule.last_synced_commit?.slice(0, 8)]
        .filter(Boolean)
        .join(" · ")}
      action={
        <Button
          className="admin-button"
          disabled={pending}
          onClick={() => {
            setPending(true);
            setError("");
            setReload((n) => n + 1);
          }}
        >
          <Icon name="refresh" busy={pending} />
          刷新文件
        </Button>
      }
    >
      {rule.last_error && <p role="status">{rule.last_error}</p>}
      {error && <p role="alert">{error}</p>}
      {files.map((f) => (
        <div className={styles.file} key={f.path}>
          <code>{f.path}</code>
          <span>{f.conflict ? "草稿已在博客修改" : "已同步"}</span>
          <RouteLink
            className="admin-settings-link"
            href={`/admin/content/article/${encodeURIComponent(f.draft_id)}/edit`}
          >
            查看草稿
          </RouteLink>
        </div>
      ))}
      {!pending && !error && !files.length && (
        <p className="admin-settings-hint">暂无已同步的文章。</p>
      )}
    </SettingsSectionCard>
  );
}

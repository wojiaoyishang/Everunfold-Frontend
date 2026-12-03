import { useEffect, useRef, useState } from "react";
import {
  Button,
  ConfirmDialog,
  Form,
  Icon,
  RouteLink,
  Select,
  SettingsSaveBar,
  Switch,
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
      className={styles.editor}
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty) void save();
      }}
    >
      <div className={styles.toolbar}>
        <Button
          className="admin-button"
          disabled={saving}
          onClick={() => (dirty ? setDiscard(true) : onBack())}
        >
          <Icon name="arrow-left" />
          返回列表
        </Button>
        <strong>{rule ? rule.repository : "新增同步规则"}</strong>
      </div>
      {rule && (
        <nav className={styles.actions} aria-label="规则详情">
          <Button
            className="admin-button"
            aria-pressed={tab === "config"}
            onClick={() => setTab("config")}
          >
            规则设置
          </Button>
          <Button
            className="admin-button"
            aria-pressed={tab === "files"}
            onClick={() => setTab("files")}
          >
            同步结果
          </Button>
        </nav>
      )}
      {tab === "files" && rule ? (
        <Results rule={rule} />
      ) : (
        <section className={`admin-panel ${styles.panel}`}>
          <fieldset className={styles.fields} disabled={saving}>
            <legend>仓库与文件</legend>
            <div className={styles.grid}>
              <div>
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
              <label>
                仓库
                <TextField
                  autoComplete="off"
                  placeholder="owner/repo"
                  value={draft.repository}
                  onChange={(e) => update({ repository: e.target.value })}
                />
              </label>
              <label>
                分支
                <TextField
                  value={draft.branch}
                  onChange={(e) => update({ branch: e.target.value })}
                />
              </label>
              <div className={styles.toggle}>
                <span>启用同步</span>
                <Switch
                  aria-label="启用同步"
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => update({ enabled })}
                  disabled={saving}
                />
              </div>
            </div>
            <label>
              文件匹配规则
              <TextArea
                rows={5}
                spellCheck={false}
                value={draft.patterns}
                placeholder={"README.md\ndocs/**/*.md\n!docs/archive/**"}
                onChange={(e) => update({ patterns: e.target.value })}
                aria-describedby="git-sync-globs"
              />
            </label>
            <p className="admin-settings-hint" id="git-sync-globs">
              每行一条，相对仓库根目录。<code>*.md</code> 匹配一层，
              <code>docs/**/*.md</code> 包含子目录，
              <code>!docs/archive/**</code>{" "}
              排除归档目录。匹配的文件同步为文章草稿。
            </p>
          </fieldset>
          <fieldset className={styles.fields} disabled={saving}>
            <legend>Webhook 与凭据</legend>
            <label>
              Webhook 路径
              <TextField
                readOnly
                value={prefix + "/webhooks/" + id}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <p className="admin-settings-hint">
              在 {providerLabel(draft.provider)} 的 Webhook
              设置中填入后端公开域名和以上路径，事件选择 Push。
            </p>
            <div className={styles.grid}>
              <label>
                Webhook 密钥
                <TextField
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
              </label>
              <label>
                仓库访问令牌
                <TextField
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
              </label>
            </div>
            {hasToken && (
              <div className={styles.toggle}>
                <span>清除已保存的访问令牌</span>
                <Switch
                  checked={draft.clearToken}
                  aria-label="清除已保存的访问令牌"
                  onCheckedChange={(clearToken) =>
                    update({ clearToken, token: "" })
                  }
                  disabled={saving}
                />
              </div>
            )}
          </fieldset>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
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
    <section className={`admin-panel ${styles.panel}`}>
      <div className={styles.toolbar}>
        <strong>
          {syncState(rule)} {rule.last_synced_commit?.slice(0, 8)}
        </strong>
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
      </div>
      {rule.last_error && <p role="status">{rule.last_error}</p>}
      {error && <p role="alert">{error}</p>}
      {files.map((f) => (
        <div className={styles.file} key={f.path}>
          <code>{f.path}</code>
          <span>{f.conflict ? "草稿已在博客修改" : "已同步"}</span>
          <RouteLink
            href={`/admin/content/article/${encodeURIComponent(f.draft_id)}/edit`}
          >
            查看草稿
          </RouteLink>
        </div>
      ))}
      {!pending && !error && !files.length && <p>暂无已同步的文章。</p>}
    </section>
  );
}

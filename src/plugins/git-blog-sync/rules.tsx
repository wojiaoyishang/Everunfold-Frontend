import { useEffect, useRef, useState } from "react";
import {
  AdminLoadingState,
  Button,
  ConfirmDialog,
  Icon,
  TextField,
  useAdminRequest,
} from "@everunfold/plugin-sdk/client";
import {
  listRules,
  providerLabel,
  removeRule,
  syncState,
  triggerSync,
  type Rule,
} from "./api";
import { RuleEditor } from "./rule-editor";
import styles from "./rules.module.css";

export function SyncRules() {
  const admin = useAdminRequest();
  return <RuleManager key={admin.baseUrl} />;
}

function RuleManager() {
  const admin = useAdminRequest();
  const { baseUrl, csrfToken } = admin;
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    listRules({ baseUrl, csrfToken }, controller.signal)
      .then(({ rules }) => {
        if (!controller.signal.aborted) {
          setRules(rules);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "读取规则失败。");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [baseUrl, csrfToken, reload]);
  function refresh() {
    setLoading(true);
    setError("");
    setReload((n) => n + 1);
  }
  useEffect(() => {
    if (editing || !rules?.some((rule) => rule.status === "queued")) return;
    const timer = window.setInterval(() => setReload((n) => n + 1), 5000);
    return () => window.clearInterval(timer);
  }, [editing, rules]);
  async function perform(rule: Rule, remove: boolean) {
    if (pending.current) return false;
    const controller = new AbortController();
    pending.current = controller;
    setAction(rule.id);
    setError("");
    try {
      if (remove) await removeRule(admin, rule, controller.signal);
      else await triggerSync(admin, rule.id, controller.signal);
      if (controller.signal.aborted) return false;
      refresh();
      return true;
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "操作失败。");
      return false;
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setAction("");
    }
  }
  function finish() {
    setEditing(null);
    refresh();
  }
  if (editing)
    return (
      <RuleEditor
        key={editing === "new" ? "new" : editing.id}
        rule={editing === "new" ? null : editing}
        onBack={finish}
      />
    );
  if (rules === null && !error)
    return <AdminLoadingState label="正在读取同步规则…" />;
  const filtered = (rules ?? []).filter((r) =>
    [r.repository, providerLabel(r.provider), r.branch].some((text) =>
      text.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  return (
    <section
      className={`admin-panel ${styles.panel}`}
      aria-label="仓库同步规则"
    >
      <div className={styles.toolbar}>
        <TextField
          type="search"
          aria-label="搜索同步规则"
          placeholder="搜索仓库、平台或分支"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className={styles.actions}>
          <Button
            className="admin-button"
            disabled={loading || !!action}
            onClick={refresh}
          >
            <Icon name="refresh" busy={loading} />
            刷新
          </Button>
          <Button
            className="admin-button admin-button-primary"
            disabled={!!action}
            onClick={() => setEditing("new")}
          >
            <Icon name="plus" />
            新增规则
          </Button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={styles.table} role="table" aria-label="同步规则列表">
        <div className={styles.row} role="row" data-head>
          <span role="columnheader">仓库 / 分支</span>
          <span role="columnheader">匹配规则</span>
          <span role="columnheader">同步状态</span>
          <span role="columnheader">操作</span>
        </div>
        {filtered.map((rule) => (
          <div key={rule.id} className={styles.row} role="row">
            <div role="cell">
              <Button
                className={styles.link}
                disabled={!!action}
                onClick={() => setEditing(rule)}
              >
                {rule.repository}
              </Button>
              <small>
                {providerLabel(rule.provider)} · {rule.branch}
              </small>
            </div>
            <div role="cell">
              <code>{rule.paths[0]}</code>
              {rule.paths.length > 1 && (
                <small>共 {rule.paths.length} 条</small>
              )}
            </div>
            <div role="cell">
              {syncState(rule)}
              {rule.last_synced_commit && (
                <small>
                  <code>{rule.last_synced_commit.slice(0, 8)}</code>
                </small>
              )}
            </div>
            <div role="cell" className={styles.actions}>
              <Button
                className="admin-button"
                disabled={!rule.enabled || !!action || rule.status === "queued"}
                onClick={() => void perform(rule, false)}
              >
                立即同步
              </Button>
              <Button
                className={styles.link}
                disabled={!!action}
                onClick={() => {
                  setError("");
                  setDeleting(rule);
                }}
              >
                删除
              </Button>
            </div>
          </div>
        ))}
      </div>
      {rules && !filtered.length && (
        <p>{rules.length ? "没有匹配的规则。" : "尚未添加仓库同步规则。"}</p>
      )}
      {deleting && (
        <ConfirmDialog
          open
          title="删除同步规则？"
          description={`${deleting.repository} 的现有草稿和媒体文件会保留。`}
          intent="danger"
          confirmLabel="删除规则"
          busy={!!action}
          error={error}
          onCancel={() => setDeleting(null)}
          onConfirm={() => perform(deleting, true)}
          onConfirmed={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

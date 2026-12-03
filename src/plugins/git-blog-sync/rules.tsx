import { useEffect, useRef, useState } from "react";
import {
  AdminActionButton,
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
    <section className="admin-draft-collection" aria-label="仓库同步规则">
      <div className="admin-draft-list-toolbar">
        <label className="admin-search">
          <Icon name="search" />
          <TextField
            type="search"
            aria-label="搜索同步规则"
            placeholder="搜索仓库、平台或分支"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className={styles.actions}>
          <Button
            className="admin-button"
            disabled={loading || !!action}
            onClick={refresh}
          >
            <Icon name="refresh" busy={loading} /> 刷新
          </Button>
          <Button
            className="admin-button admin-button-primary"
            disabled={!!action}
            onClick={() => setEditing("new")}
          >
            <Icon name="plus" /> 新增规则
          </Button>
        </div>
      </div>
      {error && (
        <p className="admin-library-feedback" role="alert">
          {error}
        </p>
      )}
      {filtered.length > 0 && (
        <div role="list" aria-label="同步规则列表">
          {filtered.map((rule) => (
            <div key={rule.id} role="listitem" className="admin-draft-row">
              <div className="admin-draft-row-main">
                <div className="admin-draft-row-title">
                  <Button
                    className="admin-draft-title"
                    disabled={!!action}
                    onClick={() => setEditing(rule)}
                  >
                    {rule.repository}
                  </Button>
                  <span
                    className="admin-badge admin-status-badge"
                    data-tone={
                      !rule.enabled
                        ? "neutral"
                        : rule.last_error || rule.status === "failed"
                          ? "warning"
                          : rule.last_synced_commit && rule.status !== "queued"
                            ? "positive"
                            : "accent"
                    }
                  >
                    {syncState(rule)}
                  </span>
                </div>
                <p>
                  {providerLabel(rule.provider)} · {rule.branch}
                </p>
                <div className="admin-draft-meta">
                  <code>{rule.paths[0]}</code>
                  {rule.paths.length > 1 && (
                    <span>共 {rule.paths.length} 条</span>
                  )}
                  {rule.last_synced_commit && (
                    <code>{rule.last_synced_commit.slice(0, 8)}</code>
                  )}
                </div>
              </div>
              <div className={styles.actions}>
                <AdminActionButton
                  icon="refresh"
                  disabled={
                    !rule.enabled || !!action || rule.status === "queued"
                  }
                  onClick={() => void perform(rule, false)}
                >
                  立即同步
                </AdminActionButton>
                <AdminActionButton
                  icon="trash"
                  tone="danger"
                  disabled={!!action}
                  onClick={() => {
                    setError("");
                    setDeleting(rule);
                  }}
                >
                  删除
                </AdminActionButton>
              </div>
            </div>
          ))}
        </div>
      )}
      {rules && !filtered.length && (
        <p className="admin-library-empty">
          {rules.length ? "没有匹配的规则。" : "尚未添加仓库同步规则。"}
        </p>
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

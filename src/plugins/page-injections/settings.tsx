import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PageInjection, PageInjectionState } from "@everunfold/plugin-sdk";
import {
  AdminLoadingState,
  Button,
  ConfirmDialog,
  Icon,
  UiText,
  randomUUID,
  readPageInjectionSettings,
  savePageInjectionSettings,
  useGeneralSaveSource,
  useGeneralSaveConfirmation,
  GeneralNativeSection,
  useNodeSwitchGuard,
  useAdminRequest,
  useT,
  useToast,
} from "@everunfold/plugin-sdk/client";
import { RuleDetail, scopes, types, codeTabs, languages } from "./rule-detail";
import styles from "./settings.module.css";

export function PageInjectionSettings() {
  const { baseUrl } = useAdminRequest();
  return <RuleLoader key={baseUrl} baseUrl={baseUrl} />;
}

function RuleLoader({ baseUrl }: { baseUrl: string }) {
  const [load, setLoad] = useState<number>(0);
  const [state, setState] = useState<PageInjectionState>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void readPageInjectionSettings(baseUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [baseUrl, load]);
  if (!state)
    return failed ? (
      <section className={`admin-panel ${styles.panel}`}>
        <p role="alert">
          <UiText text="暂时无法读取页面代码规则。" />
        </p>
        <Button
          className="admin-button"
          onClick={() => {
            setFailed(false);
            setLoad((n) => n + 1);
          }}
        >
          <UiText text="重试" />
        </Button>
      </section>
    ) : (
      <AdminLoadingState label="正在载入页面代码规则…" />
    );
  return <RuleEditor initial={state} />;
}

function RuleEditor({ initial }: { initial: PageInjectionState }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const toast = useToast();
  const t = useT();
  const editorId = useId();
  const [saved, setSaved] = useState(initial);
  const [rules, setRules] = useState<PageInjection[]>(initial.rules ?? []);
  const [selection, setSelection] = useState<string | null>(null);
  const focusTarget = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focusTarget.current) {
      document.getElementById(focusTarget.current)?.focus();
      focusTarget.current = null;
    }
  }, [selection]);
  const open = (id: string) => {
    focusTarget.current = editorId + "-detail";
    setSelection(id);
  };
  const back = (id?: string) => {
    focusTarget.current = id ? editorId + "-row-" + id : editorId + "-add";
    setSelection(null);
  };
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rule = rules.find((item) => item.id === selection);
  const dirty = JSON.stringify(saved.rules ?? []) !== JSON.stringify(rules);
  useNodeSwitchGuard(dirty, saving);
  const invalid = rules.some(
    (item) =>
      !item.name.trim() ||
      (item.path &&
        (!item.path.startsWith("/") ||
          item.path.startsWith("//") ||
          /[?#\\\s]/.test(item.path) ||
          item.path.includes("***") ||
          item.path.split("*").length > 17)),
  );
  const large =
    new TextEncoder().encode(
      rules
        .flatMap((item) => codeTabs.map((lang) => item[lang] ?? ""))
        .join(""),
    ).length > 64000;
  const patch = (changes: Partial<PageInjection>) => {
    setRules((items) =>
      items.map((item) =>
        item.id === rule?.id ? { ...item, ...changes } : item,
      ),
    );
    setError("");
  };
  const add = () => {
    const id = randomUUID();
    setRules([
      ...rules,
      {
        id,
        name: t("新规则"),
        enabled: false,
        scope: "public",
        page_type: "",
        path: "",
        html: "",
        css: "",
        javascript: "",
      },
    ]);
    open(id);
    setError("");
  };
  const save = async () => {
    if (!dirty || invalid || large) return false;
    setSaving(true);
    setError("");
    try {
      const response = await savePageInjectionSettings(
        baseUrl,
        { expected_revision: saved.revision ?? 0, rules },
        csrfToken,
      );
      setSaved(response.data);
      setRules(response.data.rules ?? []);
      toast.show({
        id: "page-injections-saved",
        title: "页面代码规则已保存",
        tone: "success",
      });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("保存失败"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const confirmation = useGeneralSaveConfirmation(() => setConfirm(true));
  const hosted = useGeneralSaveSource({
    dirty,
    busy: saving,
    invalid: invalid || large,
    reset: () => {
      if (selection && !saved.rules?.some((item) => item.id === selection))
        back();
      setRules(saved.rules ?? []);
      setError("");
    },
    save: confirmation.request,
  });
  return (
    <GeneralNativeSection section="injection-rules">
      <section className={`admin-panel ${styles.panel}`}>
        <div className={styles.heading}>
          {rule ? (
            <div className={styles.detailHeading}>
              <Button className={styles.back} onClick={() => back(rule.id)}>
                <Icon name="arrow-left" />
                <UiText text="返回规则列表" />
              </Button>
              <h2 id={editorId + "-detail"} tabIndex={-1}>
                {rule.name.trim() || t("未命名规则")}
              </h2>
            </div>
          ) : (
            <div>
              <h2>
                <UiText text="注入规则" />
              </h2>
              <p className="admin-settings-hint">
                <UiText text="按页面范围、类型和 URL 指定匹配规则。公开页的更改随站点设置同步。" />
              </p>
            </div>
          )}
          <div className={styles.actions}>
            {!rule && (
              <Button
                id={editorId + "-add"}
                className="admin-button admin-button-primary"
                onClick={add}
                disabled={saving || rules.length >= 32}
              >
                <Icon name="plus" /> <UiText text="添加规则" />
              </Button>
            )}
            {!hosted && (
              <Button
                className="admin-button admin-button-primary"
                onClick={() => {
                  setError("");
                  setConfirm(true);
                }}
                disabled={!dirty || invalid || large || saving}
              >
                <Icon name="save" /> <UiText text="保存规则" />
              </Button>
            )}
          </div>
        </div>
        {invalid && (
          <p role="status" className={styles.error}>
            <UiText text="请填写名称和有效的站内路径。" />
          </p>
        )}
        {large && (
          <p role="status" className={styles.error}>
            <UiText text="全部代码合计不能超过 64 KB。" />
          </p>
        )}
        {rule ? (
          <RuleDetail
            key={rule.id}
            rule={rule}
            patch={patch}
            saving={saving}
            onRemove={() => {
              const next = rules.filter((item) => item.id !== rule.id);
              setRules(next);
              back(next[Math.min(rules.indexOf(rule), next.length - 1)]?.id);
            }}
          />
        ) : rules.length ? (
          <div>
            <div aria-hidden="true" className={styles.columns}>
              <span>
                <UiText text="规则名称" />
              </span>
              <span>
                <UiText text="匹配页面" />
              </span>
              <span>
                <UiText text="URL 路径" />
              </span>
              <span>
                <UiText text="状态" />
              </span>
            </div>
            <ul className={styles.list}>
              {rules.map((item) => {
                const scope = scopes.find(
                  (scope) => scope.value === item.scope,
                );
                const type = types.find(
                  (type) => type.value === item.page_type,
                );
                const sources = codeTabs
                  .filter((key) => item[key]?.trim())
                  .map((key) => languages[key]);
                return (
                  <li key={item.id}>
                    <Button
                      id={editorId + "-row-" + item.id}
                      className={styles.row}
                      onClick={() => open(item.id)}
                    >
                      <span className={styles.name}>
                        <strong>{item.name.trim() || t("未命名规则")}</strong>
                        {sources.length > 0 && (
                          <small>{sources.join(" · ")}</small>
                        )}
                      </span>
                      <span className={styles.match}>
                        {scope && t(scope.label)}
                        {type?.value && " · " + t(type.label)}
                      </span>
                      <span className={styles.path}>
                        {item.path ? <code>{item.path}</code> : t("不限路径")}
                      </span>
                      <span
                        className={styles.state}
                        data-enabled={item.enabled}
                      >
                        {t(item.enabled ? "已启用" : "已停用")}
                      </span>
                      <Icon name="chevron" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className={styles.empty}>
            <UiText text="还没有规则。" />
          </p>
        )}
        <ConfirmDialog
          open={confirm}
          title="保存页面代码规则？"
          description="启用的代码会在匹配的站点页面上运行。请只保存你信任的代码，后台规则可影响已登录的操作。"
          intent="warning"
          confirmLabel="保存规则"
          busy={saving}
          error={error}
          onCancel={() => {
            setConfirm(false);
            confirmation.finish(false);
          }}
          onConfirm={save}
          onConfirmed={() => {
            setConfirm(false);
            confirmation.finish(true);
          }}
        />
      </section>
    </GeneralNativeSection>
  );
}

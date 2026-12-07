import { useId, useState } from "react";
import type { PageInjection } from "@everunfold/plugin-sdk";
import {
  AdminSourceEditor,
  Button,
  Icon,
  Select,
  Switch,
  TextField,
  UiText,
  useT,
} from "@everunfold/plugin-sdk/client";
import styles from "./settings.module.css";

export const scopes = [
  { value: "all", label: "所有站点页面" },
  { value: "public", label: "所有前台页面" },
  { value: "admin", label: "所有后台页面" },
  { value: "account", label: "账号中心" },
  { value: "top-menu", label: "有顶部菜单的前台页面" },
] as const;
export const types = [
  { value: "", label: "任意页面类型" },
  { value: "home", label: "首页" },
  { value: "article", label: "文章详情" },
  { value: "moment", label: "说说详情" },
  { value: "page", label: "独立页面" },
  { value: "archive", label: "归档与内容列表" },
  { value: "search", label: "搜索结果" },
  { value: "glossary", label: "术语页面" },
  { value: "admin", label: "后台工作台" },
  { value: "account", label: "账号中心" },
] as const;
export const languages = {
  html: "HTML",
  css: "CSS",
  javascript: "JavaScript",
} as const;
type Language = keyof typeof languages;
export const codeTabs = Object.keys(languages) as Language[];

function allowedTypes(scope: PageInjection["scope"]) {
  if (scope === "all") return types;
  if (scope === "admin" || scope === "account")
    return types.filter(({ value }) => !value || value === scope);
  return types.filter(({ value }) => value !== "admin" && value !== "account");
}

export function RuleDetail({
  rule,
  saving,
  patch,
  onRemove,
}: {
  rule: PageInjection;
  saving: boolean;
  patch: (changes: Partial<PageInjection>) => void;
  onRemove: () => void;
}) {
  const editorId = useId();
  const nameId = editorId + "-name";
  const scopeId = editorId + "-scope";
  const typeId = editorId + "-type";
  const pathId = editorId + "-path";
  const pathHintId = editorId + "-path-hint";
  const t = useT();
  const [language, setLanguage] = useState<Language>("html");
  return (
    <>
      <div className={styles.detailActions}>
        <label className={styles.ruleState}>
          <Switch
            checked={rule.enabled}
            aria-label={t("启用规则")}
            disabled={saving}
            onCheckedChange={(enabled) => patch({ enabled })}
          />
          <UiText text="启用规则" />
        </label>
        <Button className="admin-button" disabled={saving} onClick={onRemove}>
          <Icon name="trash" />
          <UiText text="移除规则" />
        </Button>
      </div>
      <div className={`admin-density-controls ${styles.fields}`}>
        <div className="admin-settings-field">
          <label htmlFor={nameId}>
            <UiText text="规则名称" />
          </label>
          <TextField
            id={nameId}
            value={rule.name}
            maxLength={120}
            disabled={saving}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </div>
        <div className="admin-settings-field">
          <label htmlFor={scopeId}>
            <UiText text="页面范围" />
          </label>
          <Select
            id={scopeId}
            label="页面范围"
            name={scopeId}
            programOptions
            disabled={saving}
            options={scopes}
            value={rule.scope}
            onValueChange={(value) => {
              const scope = scopes.find((item) => item.value === value)?.value;
              if (scope)
                patch({
                  scope,
                  page_type: allowedTypes(scope).some(
                    (item) => item.value === rule.page_type,
                  )
                    ? rule.page_type
                    : "",
                });
            }}
          />
        </div>
        <div className="admin-settings-field">
          <label htmlFor={typeId}>
            <UiText text="页面类型" />
          </label>
          <Select
            id={typeId}
            label="页面类型"
            name={typeId}
            programOptions
            disabled={saving}
            options={allowedTypes(rule.scope)}
            value={rule.page_type ?? ""}
            onValueChange={(value) => {
              const page_type = types.find(
                (item) => item.value === value,
              )?.value;
              if (page_type !== undefined) patch({ page_type });
            }}
          />
        </div>
        <div className="admin-settings-field">
          <label htmlFor={pathId}>
            <UiText text="URL 路径（可选）" />
          </label>
          <TextField
            id={pathId}
            value={rule.path ?? ""}
            placeholder="/archives 或 /articles/**"
            aria-describedby={pathHintId}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={512}
            disabled={saving}
            onChange={(event) => patch({ path: event.target.value })}
          />
        </div>
      </div>
      <p id={pathHintId} className="admin-settings-hint">
        <UiText text="* 匹配一层路径，** 可跨层。全部已填写的条件须同时满足。" />
      </p>
      <div className={styles.codeTabs} role="group" aria-label={t("代码类型")}>
        {codeTabs.map((lang) => (
          <Button
            key={lang}
            className="admin-button"
            aria-pressed={lang === language}
            onClick={() => setLanguage(lang)}
          >
            {languages[lang]}
          </Button>
        ))}
      </div>
      <div className={styles.editor}>
        <AdminSourceEditor
          key={language}
          kind={language}
          label={languages[language]}
          limit={16000}
          value={rule[language] ?? ""}
          disabled={saving}
          onChange={(value) => patch({ [language]: value })}
        />
      </div>
    </>
  );
}

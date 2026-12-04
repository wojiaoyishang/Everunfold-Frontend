"use client";
import { useId, useRef, useState } from "react";
import type { InstalledTheme } from "@/core/contracts/settings";
import { useSettingsEditor } from "@/core/settings/editor";
import { useExtensionCatalog } from "@/core/plugins/use-catalog";
import { useAdminPluginRuntime } from "@/core/plugins/runtime/context";
import { UiText, useT } from "@/core/i18n/provider";
import { AdminLoadingState } from "../components/loading-state";
import { SettingsSection } from "./shared";
import { Button } from "../../components/ui/primitives";
import { ThemeOption } from "./theme-card";
import { ThemeDetails } from "./theme-details";
import styles from "./theme-card.module.css";

export function InstalledThemeSection() {
  const editor = useSettingsEditor();
  const deployed = useExtensionCatalog();
  const { catalog } = useAdminPluginRuntime();
  const group = useId();
  const applying = useRef(false);
  const [candidate, setCandidate] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [details, setDetails] = useState<InstalledTheme | null>(null);
  const t = useT();
  const saved = editor.saved?.value.extensions?.theme ?? "";
  const available = (id: string) =>
    !id || deployed.themes.some((theme) => theme.id === id);
  const choice = candidate !== null && available(candidate) ? candidate : saved;
  const ready = !deployed.loading && !deployed.error;
  const canApply =
    !!editor.saved && !editor.busy && choice !== saved && (!choice || ready);
  const currentName =
    deployed.themes.find((theme) => theme.id === catalog?.theme)?.title ??
    catalog?.theme;
  async function apply() {
    if (applying.current || !canApply) return;
    applying.current = true;
    setAttempt(choice);
    try {
      if (await editor.activateTheme(choice)) {
        setCandidate(null);
        setAttempt(null);
      }
    } finally {
      applying.current = false;
    }
  }

  return (
    <SettingsSection
      id="settings-installed-theme"
      title="已安装主题"
      description="可选主题已在所有启用节点安装。应用后随节点同步生效。"
    >
      {deployed.loading && <AdminLoadingState label="正在读取部署清单…" />}
      {deployed.error && (
        <div role="alert">
          <p>
            <UiText text={deployed.error} />
          </p>
          <Button
            className="admin-button"
            onClick={() => void deployed.reload()}
          >
            <UiText text="重新读取" />
          </Button>
        </div>
      )}
      <fieldset className={styles.options}>
        <legend className="sr-only">
          <UiText text="前台主题" />
        </legend>
        <ThemeOption
          group={group}
          title={t("沿用实例默认")}
          description={t("使用每个前端节点部署时指定的主题。")}
          value=""
          checked={choice === ""}
          saved={saved === ""}
          onChoose={setCandidate}
        />
        {ready &&
          deployed.themes.map((theme) => (
            <ThemeOption
              key={theme.id}
              group={group}
              title={theme.title}
              description={t(theme.description || "")}
              theme={theme}
              value={theme.id}
              checked={choice === theme.id}
              saved={saved === theme.id}
              onChoose={setCandidate}
              onDetails={() => setDetails(theme)}
            />
          ))}
      </fieldset>
      {ready && !deployed.themes.length && (
        <p role="status">
          <UiText text="没有可用的已安装主题。" />
        </p>
      )}
      {ready && !available(saved) && (
        <p role="status">
          <UiText text="所选主题尚未在所有启用节点完成部署。" /> {saved}
        </p>
      )}
      {attempt === choice && editor.error && (
        <p role="status">
          <UiText text={editor.error} />
        </p>
      )}
      <div className={styles.apply}>
        <span>
          <UiText text="应用到所有已启用的前端节点" />
        </span>
        {currentName && (
          <span>
            <UiText
              text="当前节点使用 {theme}"
              values={{ theme: currentName }}
            />
          </span>
        )}
        <Button
          className="admin-button admin-button-primary"
          disabled={!canApply}
          onClick={() => void apply()}
        >
          <UiText
            text={editor.busy && attempt === choice ? "正在启用…" : "应用主题"}
          />
        </Button>
      </div>
      {details && (
        <ThemeDetails theme={details} onClose={() => setDetails(null)} />
      )}
    </SettingsSection>
  );
}

"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import {
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
} from "react";

import { useSettingsEditor } from "./editor";
import {
  activeThemeId,
  fontScaleLimits,
  themeProfile,
  updateThemeProfile,
} from "./theme-options";
import {
  SettingsFrame,
  SettingsSection,
} from "@/themes/argon/admin/settings/shared";
import { themeSettingsGroups } from "@/themes/argon/admin/settings/section-workspace";
import { InstalledThemeSection } from "@/themes/argon/admin/settings/installed-theme";
import { NodeThemeFields } from "@/themes/argon/admin/settings/node-theme-fields";
import { ThemeDisplaySettings } from "@/themes/argon/admin/settings/theme-display";
import { WheelScrollFields } from "@/themes/argon/components/wheel-scroll-fields";
import { RangeField } from "@/themes/argon/components/ui/range-field";
import { useManagedNode } from "@/core/admin/managed-node";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { UiText } from "@/core/i18n/provider";
import { Icon } from "@/themes/argon/components/icon";
import type { Taxonomy } from "@/core/content/types";

export type ThemeSettingsProps = {
  instanceTheme?: string;
  taxonomies?: readonly Pick<Taxonomy, "id" | "kind" | "name" | "slug">[];
};
type ThemeSettingsModule = { default: ComponentType<ThemeSettingsProps> };
const modules = import.meta.glob<ThemeSettingsModule>(
  "/src/themes/*/theme-settings.tsx",
);
const panels = new Map<
  string,
  LazyExoticComponent<ComponentType<ThemeSettingsProps>>
>(
  Object.entries(modules).map(([file, load]) => [
    /\/src\/themes\/([^/]+)\//.exec(file)?.[1] ?? "",
    lazy(load),
  ]),
);

function ThemeUnavailable({ id }: { id: string }) {
  return (
    <SettingsSection
      id="settings-theme-unavailable"
      title="当前主题没有可用设置面板"
    >
      <Icon name="cloud-off" />
      <p>{id}</p>
    </SettingsSection>
  );
}

export function ThemeSettingsHost(props: ThemeSettingsProps) {
  const node = useManagedNode()?.selected;
  const { draft, setDraft, saved } = useSettingsEditor();
  const writable = can(useAdminAccount(), "settings:write");
  const theme = activeThemeId(draft, props.instanceTheme);
  const profile = themeProfile(draft, theme);
  const Panel = panels.get(theme);
  const savedOptions = saved?.value.theme_options ?? {};
  const draftOptions = draft?.theme_options ?? {};
  const changedThemes = [
    ...new Set([...Object.keys(savedOptions), ...Object.keys(draftOptions)]),
  ].filter(
    (id) =>
      JSON.stringify(savedOptions[id]) !== JSON.stringify(draftOptions[id]),
  );

  return (
    <SettingsFrame
      title="主题设置"
      searchable
      workspaces={themeSettingsGroups}
      scope={
        <>
          <UiText text="正在编辑主题 {theme}" values={{ theme }} />
          {node && <> · {node}</>}
        </>
      }
      saveScope={
        <>
          <UiText text="全站设置" />
          {changedThemes.length > 0 && (
            <> · {changedThemes.join(", ")}</>
          )} · <UiText text="同步到所有已启用节点" />
        </>
      }
    >
      <InstalledThemeSection />
      {profile && (
        <>
          <ThemeDisplaySettings
            theme={profile}
            writable={writable}
            staticHome={Boolean(draft?.site.reading?.home_page_id)}
            update={(patch) =>
              setDraft((current) =>
                current ? updateThemeProfile(current, theme, patch) : current,
              )
            }
          />
          <NodeThemeFields themeId={theme} defaults={profile} />
        </>
      )}
      {profile && (
        <SettingsSection
          id="settings-font-scale"
          title="全站字号缩放"
          description="按比例调整所有前台文字的大小，访客可以在阅读设置中调整。"
        >
          <label className="admin-settings-field">
            <span>
              <span id="default-font-scale-label">
                <UiText text="默认字号比例" />
              </span>{" "}
              <output>{profile.font_scale_percent}%</output>
            </span>
            <RangeField
              aria-labelledby="default-font-scale-label"
              aria-valuetext={`${profile.font_scale_percent}%`}
              disabled={!writable}
              min={fontScaleLimits.min}
              max={fontScaleLimits.max}
              value={profile.font_scale_percent}
              onChange={(event) => {
                const font_scale_percent = event.currentTarget.valueAsNumber;
                setDraft((current) =>
                  current
                    ? updateThemeProfile(current, theme, { font_scale_percent })
                    : current,
                );
              }}
            />
          </label>
        </SettingsSection>
      )}
      {profile && (
        <SettingsSection
          id="settings-wheel-scroll"
          title="滚轮惯性"
          description="惯性时长越短，滚动停止越快。访客可在阅读设置中调整。"
        >
          <WheelScrollFields
            value={profile.wheel_scroll}
            disabled={!writable}
            onChange={(patch) =>
              setDraft((current) =>
                current
                  ? updateThemeProfile(current, theme, {
                      wheel_scroll: {
                        ...themeProfile(current, theme)?.wheel_scroll,
                        ...patch,
                      },
                    })
                  : current,
              )
            }
          />
        </SettingsSection>
      )}
      {draft ? (
        Panel ? (
          <Suspense fallback={<AdminLoadingState label="正在读取主题设置…" />}>
            {createElement(Panel, props)}
          </Suspense>
        ) : (
          <ThemeUnavailable id={theme} />
        )
      ) : (
        <AdminLoadingState label="正在读取主题设置…" />
      )}
    </SettingsFrame>
  );
}

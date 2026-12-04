"use client";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

import { lazy, Suspense, type ComponentType } from "react";

import { useSettingsEditor } from "./editor";
import {
  activeThemeId,
  themeProfile,
  updateThemeProfile,
} from "./theme-options";
import {
  SettingsFrame,
  SettingsSection,
} from "@/themes/argon/admin/settings/shared";
import { InstalledThemeSection } from "@/themes/argon/admin/settings/installed-theme";
import { NodeThemeFields } from "@/themes/argon/admin/settings/node-theme-fields";
import { ThemeDisplaySettings } from "@/themes/argon/admin/settings/theme-display";
import { WheelScrollFields } from "@/themes/argon/components/wheel-scroll-fields";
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
type ThemeSettingsModule = {
  default: ComponentType<ThemeSettingsProps>;
  ReadingSettings?: ComponentType<ThemeSettingsProps>;
};
const modules = import.meta.glob<ThemeSettingsModule>(
  "/src/themes/*/theme-settings.tsx",
);
const panels = new Map(
  Object.entries(modules).map(
    ([file, load]) =>
      [
        /\/src\/themes\/([^/]+)\//.exec(file)?.[1] ?? "",
        {
          Display: lazy(load),
          Reading: lazy<ComponentType<ThemeSettingsProps>>(async () => ({
            default: (await load()).ReadingSettings ?? (() => null),
          })),
        },
      ] as const,
  ),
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
  const panel = panels.get(theme);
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
      regionNavigation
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
      <div data-settings-region="已安装主题">
        <InstalledThemeSection />
      </div>
      {profile && (
        <>
          <ThemeDisplaySettings
            theme={profile}
            writable={writable}
            staticHome={Boolean(draft?.site.reading?.home_page_id)}
            readingSettings={
              panel && (
                <Suspense fallback={null}>
                  <panel.Reading {...props} />
                </Suspense>
              )
            }
            update={(patch) =>
              setDraft((current) =>
                current ? updateThemeProfile(current, theme, patch) : current,
              )
            }
          />
        </>
      )}
      <div data-settings-region="站点部件">
        {profile && <NodeThemeFields themeId={theme} defaults={profile} />}
        {draft ? (
          panel ? (
            <Suspense
              fallback={<AdminLoadingState label="正在读取主题设置…" />}
            >
              <panel.Display {...props} />
            </Suspense>
          ) : (
            <ThemeUnavailable id={theme} />
          )
        ) : (
          <AdminLoadingState label="正在读取主题设置…" />
        )}
      </div>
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
    </SettingsFrame>
  );
}

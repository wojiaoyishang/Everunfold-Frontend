"use client";
import { createContext } from "react";

export interface SettingsGroup {
  title: string;
  sections?: readonly string[];
}

export const themeSettingsGroups: readonly SettingsGroup[] = [
  { title: "已安装主题", sections: ["settings-installed-theme"] },
  {
    title: "阅读排版",
    sections: [
      "settings-fonts",
      "settings-theme-typography",
      "settings-font-scale",
      "settings-article",
      "settings-code",
    ],
  },
  {
    title: "站点部件",
    sections: [
      "settings-theme-header-height",
      "settings-theme-display",
      "settings-footer",
      "settings-node-display",
      "settings-brand-images",
      "settings-feed",
      "settings-sidebar-profile",
      "settings-hero",
      "settings-sidebar-navigation",
      "settings-sidebar-menu",
      "settings-background",
      "settings-appearance",
      "settings-paper",
    ],
  },
  // New theme and extension sections stay reachable without a host release.
  { title: "高级行为" },
];

export function groupForSection(groups: readonly SettingsGroup[], id: string) {
  return (
    groups.find((g) => g.sections?.includes(id)) ??
    groups.find((g) => !g.sections)
  );
}

export const SettingsWorkspace = createContext<{
  groups: readonly SettingsGroup[];
  active: string;
} | null>(null);

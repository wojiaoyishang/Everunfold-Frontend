"use client";

import { createElement, type ComponentType } from "react";
import type { PluginAdminSettingsProps } from "@/core/forms/admin-field-types";
import { useAdminPluginRuntime } from "./runtime/context";

function pluginAdminSettings(
  { catalog, components }: ReturnType<typeof useAdminPluginRuntime>,
  pluginId: string,
) {
  const name = `${pluginId}.settings`;
  const plugin = catalog?.plugins.find((item) => item.id === pluginId);
  if (
    !plugin?.components.includes(name) ||
    catalog?.disabled.includes(pluginId)
  )
    return null;
  return (
    (components.get(pluginId)?.[name] as
      ComponentType<PluginAdminSettingsProps> | undefined) ?? null
  );
}

export function useAvailablePluginAdminSettings<T extends { id: string }>(
  plugins: readonly T[],
) {
  const runtime = useAdminPluginRuntime();
  return plugins.filter(({ id }) => pluginAdminSettings(runtime, id));
}

export function PluginAdminSettings(props: PluginAdminSettingsProps) {
  const Settings = pluginAdminSettings(useAdminPluginRuntime(), props.pluginId);
  return Settings ? createElement(Settings, props) : null;
}

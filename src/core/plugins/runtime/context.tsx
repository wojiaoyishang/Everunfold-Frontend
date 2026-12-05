"use client";
import { createContext, useContext, type ComponentType } from "react";
import type { RegisteredWorkspaceCard } from "@/core/workspace/types";
import { assetUrl, frontendAssetForDisplay } from "../asset-urls";
import type { RuntimeCatalog } from "./types";
import type { RegisteredAdminFormFieldHook } from "@/core/forms/admin-field-types";
import type {
  RegisteredPluginAdminPage,
  RegisteredPluginAdminMenuGroup,
} from "../admin-page-types";

export type RuntimeComponents = ReadonlyMap<
  string,
  Record<string, ComponentType<Record<string, unknown>>>
>;
export const RuntimeContext = createContext<{
  catalog: RuntimeCatalog | null;
  components: RuntimeComponents;
  loading: boolean;
}>({ catalog: null, components: new Map(), loading: false });
export const usePluginRuntime = () => useContext(RuntimeContext);

export const AdminPluginRuntimeContext = createContext<{
  backendPlugins: readonly string[] | null;
  catalog: RuntimeCatalog | null;
  components: RuntimeComponents;
  loading: boolean;
  fieldHooks: readonly RegisteredAdminFormFieldHook[];
  settingControls: Readonly<Record<string, string>>;
  workspaceCards: readonly RegisteredWorkspaceCard[];
  adminPages: readonly RegisteredPluginAdminPage[];
  adminMenuGroups: readonly RegisteredPluginAdminMenuGroup[];
}>({
  catalog: null,
  components: new Map(),
  loading: false,
  backendPlugins: null,
  fieldHooks: [],
  settingControls: {},
  workspaceCards: [],
  adminPages: [],
  adminMenuGroups: [],
});

export const useAdminPluginRuntime = () =>
  useContext(AdminPluginRuntimeContext);

/** Browser plugins opt individual setting fields into their surface catalog. */
export function usePluginSettings(id: string) {
  const publicRuntime = usePluginRuntime();
  const admin = useAdminPluginRuntime();
  return (admin.catalog ?? publicRuntime.catalog)?.options?.[id] ?? {};
}

/** Resolve a browser plugin's public files using the selected node's public origins. */
export function usePluginAssetUrl(id: string) {
  const local = usePluginRuntime();
  const admin = useAdminPluginRuntime();
  const origins = (admin.catalog ?? local.catalog)?.assetOrigins;
  return (ref: string) =>
    assetUrl(ref, { id, side: "frontend" }, origins, frontendAssetForDisplay);
}

"use client";
import * as React from "react";
import { UiText } from "@/core/i18n/provider";
import { Button } from "@/themes/argon/components/ui/primitives";
import * as ReactDOM from "react-dom";
import * as jsx from "react/jsx-runtime";
import * as jsxDev from "react/jsx-dev-runtime";
import { SDK_RUNTIME_KEY, SDK_CLIENT_EXPORTS } from "@/sdk/protocol";
import { useActiveBackendPlugins } from "./backend-activation";
import type { FrontendPlugin } from "../types";
import type {
  RegisteredPluginAdminPage,
  RegisteredPluginAdminMenuGroup,
} from "../admin-page-types";
import { createPluginRegistry } from "../create-registry";
import { compareAdminFormFieldHooks } from "@/core/forms/admin-field-hooks";
import { installRuntimePlugins } from "./store";
import {
  AdminPluginRuntimeContext,
  RuntimeContext,
  type RuntimeComponents,
} from "./context";
import type { PublicPluginPackage, RuntimeCatalog } from "./types";
import { RuntimeComponent } from "./view";
import { isPluginEditingRoute, packageSetChanged } from "./update-policy";
import { publicPluginAvailable } from "./catalog-scope";
import { activateBrowserComponents } from "./browser-components";
import { resolvePackageFonts } from "./manifest";
import { packageRegistryKey, stagePackageBatch } from "./package-batch";
import styles from "./runtime.module.css";
import { isAdminEntryPath } from "@/core/admin/pathname";
import { RegisteredFontsProvider } from "@/core/fonts/provider";

function packageRoot(surface?: "admin") {
  if (surface) return "/__plugins/admin/";
  if (
    typeof window !== "undefined" &&
    !frameAssets() &&
    isAdminEntryPath(window.location.pathname)
  )
    return "/__plugins/admin/public/";
  return "/__plugins/";
}

function frameAssets() {
  return (window as Window & { __ewAsset?: (path: string) => string })
    .__ewAsset;
}

function assetURL(plugin: PublicPluginPackage, file: string) {
  const path =
    packageRoot(plugin.surface) +
    `assets/${encodeURIComponent(plugin.directory)}/${encodeURIComponent(file)}`;
  return (typeof window !== "undefined" && frameAssets()?.(path)) || path;
}
import type { RegisteredWorkspaceCard } from "@/core/workspace/types";
interface Loaded {
  build: string;
  components: Record<string, React.ComponentType<Record<string, unknown>>>;
  plugin: FrontendPlugin;
  fieldHooks: ReturnType<typeof createPluginRegistry>["adminFormFieldHooks"];
  settingControls: Readonly<Record<string, string>>;
  workspaceCards: readonly RegisteredWorkspaceCard[];
  adminPages: readonly RegisteredPluginAdminPage[];
  adminMenuGroups: readonly RegisteredPluginAdminMenuGroup[];
  dispose: () => void;
  css?: string;
}
interface RefreshRuntime {
  injectIntoGlobalHook(global: typeof globalThis): void;
  register(type: unknown, id: string): void;
  createSignatureFunctionForTransform: () => unknown;
  performReactRefresh(): unknown;
}
let refresh: RefreshRuntime | undefined;
async function prepareSDK(development: boolean) {
  if (process.env.NODE_ENV !== "production" && development && !refresh) {
    refresh =
      (await import("next/dist/compiled/react-refresh/runtime")) as unknown as RefreshRuntime;
    refresh.injectIntoGlobalHook(globalThis);
  }
  const client = await import("@/sdk/client");
  for (const name of SDK_CLIENT_EXPORTS)
    if (!(name in client)) throw new Error(`Missing SDK export: ${name}`);
  Object.defineProperty(globalThis, Symbol.for(SDK_RUNTIME_KEY), {
    configurable: true,
    value: { react: React, reactDOM: ReactDOM, jsx, jsxDev, client, refresh },
  });
}
async function stylesheet(plugin: PublicPluginPackage, signal: AbortSignal) {
  if (!plugin.entries.css) return;
  const url = assetURL(plugin, plugin.entries.css);
  if (
    Array.from(document.querySelectorAll("link[data-plugin-css]")).some(
      (link) => link.getAttribute("href") === url,
    )
  )
    return;
  await new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    link.dataset.pluginCss = plugin.id;
    link.dataset.pluginSurface = plugin.surface ?? "public";
    function abort() {
      link.remove();
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    link.onload = () => {
      signal.removeEventListener("abort", abort);
      resolve();
    };
    link.onerror = () => {
      signal.removeEventListener("abort", abort);
      link.remove();
      reject(new Error("插件样式加载失败"));
    };
    document.head.append(link);
  });
}

function usePackageRuntime(initial: RuntimeCatalog | null, surface?: "admin") {
  const [value, setValue] = React.useState<{
    catalog: RuntimeCatalog | null;
    components: RuntimeComponents;
    loading: boolean;
    fieldHooks: ReturnType<typeof createPluginRegistry>["adminFormFieldHooks"];
    settingControls: Readonly<Record<string, string>>;
    workspaceCards: readonly RegisteredWorkspaceCard[];
    adminPages: readonly RegisteredPluginAdminPage[];
    adminMenuGroups: readonly RegisteredPluginAdminMenuGroup[];
  }>({
    catalog: initial,
    components: new Map(),
    loading: true,
    fieldHooks: [],
    settingControls: {},
    workspaceCards: [],
    adminPages: [],
    adminMenuGroups: [],
  });
  const initialRef = React.useRef(initial);
  const [updatePending, setUpdatePending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [dismissed, setDismissed] = React.useState("");
  React.useEffect(() => {
    const initial = initialRef.current;
    const styleNodes = () =>
      document.querySelectorAll<HTMLLinkElement>(
        `link[data-plugin-surface="${surface ?? "public"}"]`,
      );
    let stopped = false;
    const controller = new AbortController(),
      loaded = new Map<string, Loaded>();
    const failedImports = new Map<string, number>();
    async function importAsset(plugin: PublicPluginPackage, file: string) {
      const url = assetURL(plugin, file);
      const attempt = failedImports.get(url) ?? 0;
      const target = new URL(url, window.location.href);
      // Browsers remember failed module imports by URL for the lifetime of the document.
      if (attempt) target.searchParams.set("ew_retry", String(attempt));
      try {
        return await import(
          /* webpackIgnore: true */ /* turbopackIgnore: true */ target.href
        );
      } catch (error) {
        if (!controller.signal.aborted) failedImports.set(url, attempt + 1);
        throw error;
      }
    }
    let accepted = "";
    let suspended = "";
    let declaredBuilds: Map<string, string> | undefined;
    const apply = async (catalog: RuntimeCatalog) => {
      if (
        catalog.protocol !== "plugin-catalog-2" ||
        new Set(catalog.plugins.map(({ id }) => id)).size !==
          catalog.plugins.length ||
        catalog.plugins.some(
          (item) => item.protocol !== "plugin-package-3" || item.sdk !== 2,
        )
      )
        throw new Error("插件目录与当前运行时不兼容");
      if (catalog.revision === accepted && !suspended) {
        setUpdatePending(false);
        return;
      }
      const local = catalog.plugins.filter(
        (item) =>
          item.surface === surface && !catalog.disabled.includes(item.id),
      );
      if (
        declaredBuilds &&
        !catalog.development &&
        isPluginEditingRoute(location.pathname) &&
        packageSetChanged(declaredBuilds, local)
      ) {
        if (!surface && suspended !== catalog.revision) {
          // Keep local editor modules mounted, but do not offer a contribution
          // that has been disabled or no longer matches the confirmed package.
          const available = new Map(
            local
              .filter((item) => publicPluginAvailable(catalog, item.id))
              .map(({ id, build }) => [id, build]),
          );
          const blocked = [...loaded].flatMap(([id, item]) =>
            available.get(id) === item.build ? [] : [id],
          );
          installRuntimePlugins(
            [...loaded.values()].map((item) => item.plugin),
            blocked,
            catalog.revision + ":editor",
            catalog.assetOrigins,
          );
          setValue((current) =>
            current.catalog
              ? {
                  ...current,
                  catalog: {
                    ...current.catalog,
                    sharedDisabled: blocked,
                  },
                }
              : current,
          );
          suspended = catalog.revision;
        }
        setUpdatePending(true);
        return;
      }
      suspended = "";
      const enabled = surface
        ? local
        : local.filter((item) => publicPluginAvailable(catalog, item.id));
      if (enabled.some((item) => item.entries.browser))
        await prepareSDK(catalog.development);
      const next = new Map<string, Loaded>();
      let complete: boolean;
      try {
        complete = await stagePackageBatch(
          enabled,
          loaded,
          next,
          load,
          controller.signal,
          (id, previous) => {
            for (const link of styleNodes()) {
              if (
                link.dataset.pluginCss === id &&
                previous?.css !== link.getAttribute("href")
              )
                link.remove();
            }
          },
          surface ? undefined : catalog.sharedBuilds,
        );
        if (!surface && !stopped)
          installRuntimePlugins(
            [...next.values()].map((item) => item.plugin),
            [...catalog.disabled, ...(catalog.sharedDisabled ?? [])],
            packageRegistryKey(catalog.revision, next, complete),
            catalog.assetOrigins,
          );
      } catch (error) {
        for (const [id, item] of next)
          if (loaded.get(id) !== item) item.dispose();
        // An obsolete effect may reject after a new one has started loading.
        // Its pending styles were removed by abort; leave the new links alone.
        if (!controller.signal.aborted) {
          for (const link of styleNodes()) {
            if (
              ![...loaded.values()].some(
                (item) => item.css === link.getAttribute("href"),
              )
            )
              link.remove();
          }
        }
        throw error;
      }

      async function load(plugin: PublicPluginPackage): Promise<Loaded> {
        const shared = await importAsset(plugin, plugin.entries.shared);
        controller.signal.throwIfAborted();
        const declaration: FrontendPlugin = shared.default;
        if (declaration.id !== plugin.id || declaration.surface !== surface)
          throw new Error(
            "Plugin browser declaration does not match its manifest",
          );
        const registry = surface ? createPluginRegistry([declaration]) : null;
        await stylesheet(plugin, controller.signal);
        const entryModule = plugin.entries.browser
          ? await importAsset(plugin, plugin.entries.browser)
          : { default: {} };
        controller.signal.throwIfAborted();
        const { components, dispose } = activateBrowserComponents(
          plugin,
          entryModule,
        );
        return {
          build: plugin.build,
          css: plugin.entries.css
            ? assetURL(plugin, plugin.entries.css)
            : undefined,
          components,
          plugin: declaration,
          fieldHooks: registry?.adminFormFieldHooks ?? [],
          settingControls: registry?.settingControls ?? {},
          workspaceCards: registry?.workspaceCards ?? [],
          adminPages: registry?.adminPages ?? [],
          adminMenuGroups: registry?.adminMenuGroups ?? [],
          dispose,
        };
      }
      if (stopped) {
        for (const [id, item] of next)
          if (loaded.get(id) !== item) item.dispose();
        return;
      }
      const fieldHooks = [...next.values()]
        .flatMap((item) => item.fieldHooks)
        .sort(compareAdminFormFieldHooks);
      refresh?.performReactRefresh();
      for (const [id, item] of loaded)
        if (next.get(id) !== item) item.dispose();
      loaded.clear();
      for (const [id, item] of next) loaded.set(id, item);
      const components = new Map(
        [...next].map(([id, item]) => [id, item.components]),
      );
      setValue({
        catalog,
        components,
        loading: false,
        fieldHooks,
        settingControls: Object.assign(
          {},
          ...[...next.values()].map((p) => p.settingControls),
        ),
        workspaceCards: [...next.values()].flatMap((item) =>
          item.workspaceCards.filter((card) => item.components[card.component]),
        ),
        adminPages: [...next.values()].flatMap((item) =>
          item.adminPages.filter((page) => item.components[page.component]),
        ),
        adminMenuGroups: [...next.values()].flatMap(
          (item) => item.adminMenuGroups,
        ),
      });
      setUpdatePending(false);
      for (const link of styleNodes()) {
        const css = loaded.get(link.dataset.pluginCss ?? "")?.css;
        if (!css || link.getAttribute("href") !== css) link.remove();
      }
      // A failed import is still declared in this catalog and may succeed on the next poll.
      declaredBuilds = new Map(local.map(({ id, build }) => [id, build]));
      if (complete) accepted = catalog.revision;
      else accepted = "";
      setError(
        complete
          ? ""
          : surface
            ? "部分后台扩展加载失败，当前表单可以继续使用。"
            : "部分扩展加载失败，其他内容仍可使用。",
      );
    };
    let polling = false;
    const poll = async (first = false) => {
      if (stopped || polling) return;
      polling = true;
      try {
        const catalog: RuntimeCatalog | null =
          first && initial
            ? initial
            : await fetch(packageRoot(surface) + "catalog", {
                cache: "no-store",
                credentials: "same-origin",
                signal: controller.signal,
              }).then(async (response) => {
                if (!response.ok) throw new Error("插件目录暂不可用");
                return response.json();
              });
        if (catalog && !stopped) await apply(catalog);
      } catch {
        if (!stopped) {
          setError("插件更新暂未完成，当前内容已保留。");
          setValue((current) => ({ ...current, loading: false }));
        }
      } finally {
        polling = false;
      }
    };
    let timer: ReturnType<typeof setTimeout>;
    const development =
      initial?.development ?? process.env.NODE_ENV !== "production";
    const pollDelay = surface ? 10_000 : development ? 15_000 : 60_000;
    const cycle = async () => {
      if (development || document.visibilityState !== "hidden") await poll();
      if (!stopped) timer = setTimeout(cycle, pollDelay);
    };
    const refreshed = () => void poll();
    if (surface)
      window.addEventListener("everunfold:workspace-updated", refreshed);
    void poll(true).then(() => {
      if (!stopped) timer = setTimeout(cycle, pollDelay);
    });
    return () => {
      stopped = true;
      if (surface)
        window.removeEventListener("everunfold:workspace-updated", refreshed);
      controller.abort();
      clearTimeout(timer);
      for (const item of loaded.values()) item.dispose();
      if (surface) for (const link of styleNodes()) link.remove();
    };
  }, [surface]);
  const diagnostics = value.catalog?.development
    ? [
        ...value.catalog.errors.map(
          (item) => `${item.directory}：${item.message}`,
        ),
        ...(error ? [error] : []),
      ].join("\n")
    : "";
  return {
    value,
    updatePending,
    diagnostics: diagnostics === dismissed ? "" : diagnostics,
    setDismissed,
  };
}

export function PluginRuntimeProvider({
  initial,
  children,
}: {
  initial: RuntimeCatalog;
  children: React.ReactNode;
}) {
  const { value, updatePending, diagnostics, setDismissed } =
    usePackageRuntime(initial);
  const fonts = React.useMemo(
    () =>
      value.catalog?.plugins
        .filter((plugin) => !value.catalog?.disabled.includes(plugin.id))
        .flatMap((plugin) =>
          resolvePackageFonts(plugin, value.catalog?.assetOrigins),
        ) ?? [],
    [value.catalog],
  );
  return (
    <RuntimeContext.Provider value={value}>
      <RegisteredFontsProvider fonts={fonts}>
        {children}
      </RegisteredFontsProvider>
      {updatePending && (
        <aside className={styles.error} role="status">
          <UiText text="扩展已更新，重新打开编辑器后应用。当前编辑内容已保留。" />
        </aside>
      )}
      <PluginRuntimeDiagnostics
        message={diagnostics}
        onDismiss={setDismissed}
      />
    </RuntimeContext.Provider>
  );
}

export function AdminPluginRuntimeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const backendPlugins = useActiveBackendPlugins();
  const { value, updatePending, diagnostics, setDismissed } = usePackageRuntime(
    null,
    "admin",
  );
  return (
    <AdminPluginRuntimeContext.Provider value={{ ...value, backendPlugins }}>
      {children}
      {updatePending && (
        <aside className={styles.error} role="status">
          <UiText text="后台插件已更新，重新打开编辑器后应用。当前编辑内容已保留。" />
        </aside>
      )}
      <PluginRuntimeDiagnostics
        message={diagnostics}
        onDismiss={setDismissed}
      />
    </AdminPluginRuntimeContext.Provider>
  );
}

function PluginRuntimeDiagnostics({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: (message: string) => void;
}) {
  return (
    message && (
      <aside className={styles.error} role="alert">
        <strong>
          <UiText text="插件开发状态" />
        </strong>
        <pre>{message}</pre>
        <Button onClick={() => onDismiss(message)}>关闭提示</Button>
      </aside>
    )
  );
}

// Exported from one stable module so runtime-owned implementations do not recreate the wrapper.
export { RuntimeComponent };

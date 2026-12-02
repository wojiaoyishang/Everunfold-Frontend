import { createPluginRegistry } from "../../src/core/plugins/create-registry";
import {
  builtinSettingsTemplates,
  pluginTemplates,
} from "../../src/core/admin/general-settings/templates";
import { generalSettings } from "../../src/core/admin/general-settings/catalog";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import settingsSchema from "../../var/cache/contracts/settings-v1.schema.json";
import type {
  CachePolicy,
  GeneralEdit,
  GeneralPage,
  PluginManagementReport,
} from "../../src/core/contracts/settings";
import type { FrontendConfiguration } from "../../src/core/config/schema";
import { configurationEnvironment } from "../../src/core/config/deployment";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runtimeLog } from "../../src/server/runtime-log";
import { readConfigurationFiles } from "../../src/core/config/files";
import { FileSettingsStore } from "../../src/server/settings/store";
import {
  activateInstalledPlugins,
  readPluginManifests,
} from "../../src/server/plugins/packages";
import {
  syncErrorDetails,
  syncFailure,
  syncTarget,
  SyncValidationError,
} from "../../src/server/sync-diagnostics";

const inventoryErrors: Partial<Record<number, string>> = {
  403: "inventory_forbidden",
  404: "inventory_endpoint_not_found",
  413: "inventory_too_large",
  422: "inventory_schema_invalid",
};

const ajv = new Ajv({ strict: false });
addFormats(ajv);
ajv.addSchema(settingsSchema, "settings");
const validPage = ajv.compile<GeneralPage>({
  $ref: "settings#/$defs/GeneralPage",
});
type Registration = { templates?: GeneralPage[] };
async function registration(
  response: Response,
  node: string,
): Promise<Registration | undefined> {
  const reader = response.body?.getReader();
  if (!reader) return;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 2 * 1024 * 1024) return;
      chunks.push(part.value);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (
      value?.success !== true ||
      value.code !== response.status ||
      value.data?.node_id !== node ||
      value.data?.registered !== true
    )
      return;
    const templates: unknown = value.data.templates;
    if (templates === undefined) return {};
    if (
      Array.isArray(templates) &&
      templates.length <= 200 &&
      templates.every((p) => validPage(p))
    )
      return { templates };
  } finally {
    await reader.cancel();
  }
}

function workspaceDeclaration(
  registry: ReturnType<typeof createPluginRegistry>,
  manifest: import("../../src/core/contracts/settings").GeneralManifest,
) {
  return {
    ...(manifest.pages?.length || manifest.edits?.length
      ? { general_settings: manifest }
      : {}),
    pages: registry.adminPages.map(({ id, label, permission, menu }) => ({
      id,
      label,
      permission,
      menu: menu !== false,
      ...(menu ? { group: menu.group, order: menu.order } : {}),
    })),
    groups: registry.adminMenuGroups.map(({ id, label, parent, order }) => ({
      id,
      label,
      parent,
      order,
    })),
  };
}

export async function appliedPluginSelection(
  root: string,
  config: FrontendConfiguration,
) {
  if (!config.settings.sourceEpoch) return [];
  const store = new FileSettingsStore(
    path.resolve(root, config.settings.directory),
    config.frontendNodeId,
    config.settings.sourceEpoch,
  );
  const snapshot = await store.read("cache-policy");
  return (snapshot?.value as CachePolicy | undefined)?.plugins?.enabled ?? [];
}

export async function readInventory(
  root: string,
  pluginDirectory?: string,
  pairedTemplates: readonly GeneralPage[] = [],
  enabled: readonly string[] = [],
) {
  const themes = JSON.parse(
    await readFile(
      path.join(root, "var/cache/build/theme-catalog.json"),
      "utf8",
    ),
  );
  const installed = await readPluginManifests(
    pluginDirectory ?? path.join(root, "plugins"),
    path.join(root, "var/cache/plugin-packages"),
  );
  const active = await activateInstalledPlugins(installed, (p) =>
    enabled.includes(p.id),
  );
  const byId = new Map(active.packages.map((p) => [p.manifest.id, p]));
  const admin = new Map(
    active.packages
      .filter((p) => p.manifest.surface === "admin")
      .map((p) => [p.manifest.id, p.registry] as const),
  );
  const templates = [
    ...builtinSettingsTemplates,
    ...Array.from(admin.values()).flatMap((r) => pluginTemplates(r.adminPages)),
  ];
  const byPage = new Map(pairedTemplates.map((p) => [p.menu.meta.page_id, p]));
  let composed = [
    ...templates.map((page) => byPage.get(page.menu.meta.page_id) ?? page),
    ...pairedTemplates.filter((p) =>
      p.menu.meta.page_id.startsWith("backend."),
    ),
  ];
  const workspaces = new Map(
    [...admin]
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([id, r]) => {
        const edits: GeneralEdit[] = [];
        for (const contribute of r.settingsContributions) {
          const directory = generalSettings(composed, id);
          try {
            contribute(directory);
            composed = directory.snapshot();
            edits.push(...directory.operations());
          } catch {
            runtimeLog("warn", "plugins", "通用设置贡献无效", {
              plugin_id: id,
            });
          }
        }
        return [
          id,
          workspaceDeclaration(r, {
            pages: pluginTemplates(r.adminPages),
            edits,
          }),
        ] as const;
      }),
  );
  return {
    protocol: "extensions-1",
    general_settings: { pages: builtinSettingsTemplates },
    themes,
    plugins: installed.packages.map(({ manifest }) => {
      const current = byId.get(manifest.id);
      const p = current?.manifest ?? manifest;
      const registry = current?.registry;
      return {
        ...(p.surface === "admin" ? { workspace: workspaces.get(p.id) } : {}),
        id: p.id,
        title: p.title,
        description: p.description,
        version: p.version ?? "1.0.0",
        author: p.author ?? "",
        homepage: p.homepage ?? "",
        license: p.license ?? "",
        preview: p.preview ?? "",
        readme: p.readme ?? "",
        build: p.build,
        server_entry: Boolean(p.entries.server),
        ...(current?.plugin.management
          ? { management: current.plugin.management }
          : {}),
        page_ids: registry?.pages.map((page) => page.registration.id) ?? [],
        components: registry?.componentNames ?? [],
        shortcodes:
          registry?.shortcodes.map((shortcode) => shortcode.definition.name) ??
          [],
      };
    }),
    pages: {
      protocol: "pages-1",
      pages: active.packages.flatMap((p) =>
        p.registry.pages.map((page) => page.registration),
      ),
    },
  };
}
/** Metadata only: no executable code, configuration secrets or private page data leave Node. */
export function watchInventory(
  root: string,
  pluginDirectory?: string,
  runtime?: (
    node: string,
    epoch: string,
  ) => Pick<PluginManagementReport, "workers" | "expected_workers">,
  project = root,
) {
  let stopped = false,
    timer: ReturnType<typeof setTimeout>,
    accepted = "",
    acceptedToken = "",
    lastReport = 0,
    lastFailure = "",
    lastErrorLog = 0;
  let paired:
    | {
        target: string;
        token: string;
        templates: GeneralPage[];
        routeCounts: boolean;
      }
    | undefined;
  const cycle = async () => {
    const context: Parameters<typeof syncFailure>[0] = {
      direction: "frontend_to_backend",
      operation: "register extensions",
    };
    // An individual attempt has a fresh ID. Keep it out of the retry throttle.
    let started: number | undefined;
    const trace: { sync_request_id?: string; sync_id_echoed?: boolean } = {};
    const attempt = () => ({
      ...context,
      ...trace,
      ...(started === undefined
        ? {}
        : { duration_ms: Math.round(performance.now() - started) }),
    });
    let failure = "inventory_config_invalid";
    try {
      const {
        settings: config,
        file,
        connections,
      } = readConfigurationFiles(project);
      context.config_file = file.filename;
      context.profile = connections?.active;
      context.token_env = config.backend.nextjsToFastapiTokenEnv;
      const url = `${config.backend.baseUrl}/internal/extensions/${encodeURIComponent(config.frontendNodeId)}`;
      context.target = syncTarget(url);
      context.target_source = config.internalBackendUrlSource;
      context.node_id = config.frontendNodeId;
      context.operation = "POST /internal/extensions/{node_id}";
      const token =
        configurationEnvironment(config)[
          config.backend.nextjsToFastapiTokenEnv ?? ""
        ];
      failure = "inventory_token_missing";
      if (!token) throw new SyncValidationError(failure);
      failure = "inventory_read_failed";
      const target = JSON.stringify([
        url,
        config.settings.sourceEpoch,
        config.frontendNodeId,
      ]);
      if (paired && (paired.target !== target || paired.token !== token))
        paired = undefined;
      const inventory = await readInventory(
        root,
        pluginDirectory ?? path.resolve(root, config.plugins.directory),
        paired?.templates ?? [],
        await appliedPluginSelection(project, config),
      );
      const state = config.settings.sourceEpoch
        ? runtime?.(config.frontendNodeId, config.settings.sourceEpoch)
        : undefined;
      const body = JSON.stringify({
        ...inventory,
        ...(state
          ? {
              management: {
                ...state,
                source_epoch: config.settings.sourceEpoch,
                server_allowed: config.plugins.serverEnabled,
                workers: paired?.routeCounts
                  ? state.workers
                  : state.workers?.map((worker) => {
                      const legacy = { ...worker };
                      if ("route_counts" in legacy) delete legacy.route_counts;
                      return legacy;
                    }),
              },
            }
          : {}),
      });
      const destination = [
        config.frontendNodeId,
        config.backend.baseUrl,
        config.settings.sourceEpoch,
        config.publicSiteUrl,
      ];
      const report = JSON.stringify([destination, body]);
      if (
        lastFailure ||
        report !== accepted ||
        token !== acceptedToken ||
        Date.now() - lastReport > 60000
      ) {
        failure = "backend_network";
        started = performance.now();
        trace.sync_request_id = randomUUID();
        // Each successful receipt negotiates the optional fields on the next POST.
        if (paired) paired.routeCounts = false;
        const response = await fetch(url, {
          method: "POST",
          redirect: "manual",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "X-Everunfold-General-Settings": "1",
            "X-Everunfold-Sync-Id": trace.sync_request_id,
            "X-Everunfold-Public-Url": config.publicSiteUrl ?? "",
          },
          body,
          signal: AbortSignal.timeout(5000),
        });
        context.status = response.status;
        trace.sync_id_echoed =
          response.headers.get("X-Everunfold-Sync-Id") ===
          trace.sync_request_id;
        if (!response.ok) {
          failure = inventoryErrors[response.status] ?? "backend_http";
          await response.body?.cancel();
          throw new SyncValidationError(failure);
        }
        failure = "inventory_invalid_response";
        const receipt = await registration(response, config.frontendNodeId);
        if (!receipt) throw new SyncValidationError(failure);
        paired = {
          target,
          token,
          templates: receipt.templates ?? [],
          routeCounts:
            response.headers.get("X-Everunfold-Plugin-Route-Counts") === "1",
        };
        if (lastFailure || report !== accepted)
          runtimeLog(
            "info",
            "sync",
            lastFailure ? "扩展清单上报已恢复" : "扩展清单上报成功",
            {
              ...attempt(),
              code: "inventory_registered",
            },
          );
        lastFailure = "";
        accepted = report;
        acceptedToken = token;
        lastReport = Date.now();
      }
    } catch (error) {
      const signature = JSON.stringify([
        context,
        failure,
        syncErrorDetails(error),
      ]);
      // Keep retrying; show changed failures immediately and repeat unchanged failures every 30s.
      if (signature !== lastFailure || Date.now() - lastErrorLog >= 30000) {
        syncFailure(attempt(), failure, error);
        lastErrorLog = Date.now();
      }
      lastFailure = signature;
    }
    if (!stopped) timer = setTimeout(() => void cycle(), 3000);
  };
  void cycle();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

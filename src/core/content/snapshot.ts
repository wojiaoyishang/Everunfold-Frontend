import "server-only";
import { publicCoverKey } from "./cover";
import { currentPublicRequest, publicReadOnce } from "@/server/public-request";
import { readRuntimeCatalog } from "@/server/plugins/current";

import { themeProfile } from "@/core/settings/theme-options";
import { cache } from "react";
import { readAppliedSettings } from "@/server/settings/current";
import { readPageConfiguration } from "@/core/config/server";
import { publicShortcodeExcerpt } from "@/core/shortcodes/public-excerpt";
import type { PublicSnapshot } from "./types";
import {
  FileContentStore,
  MissingPublicContent,
  readLegacySnapshot,
} from "@/server/content/store";
import { syncFailure } from "@/server/sync-diagnostics";
import { glossaryEnabled } from "@/core/glossary/activation";
import { originResourceUrl } from "@/core/assets/urls";
import { readPublicResourceResolver } from "@/server/assets/current";
import { projectPublicResources } from "./public-resources";
import {
  availablePageDefinitions,
  hasPageImplementation,
} from "@/core/pages/registry";

export class SnapshotUnavailable extends Error {
  constructor(
    readonly reason: "unsynced" | "unreadable",
    options?: ErrorOptions,
  ) {
    super(
      reason === "unsynced" ? "公开内容尚未同步" : "无法读取公开副本",
      options,
    );
    this.name = "SnapshotUnavailable";
  }
}

const lastReadFailure: Partial<Record<SnapshotUnavailable["reason"], number>> =
  {};

async function readContentReplica(
  configuration: ReturnType<typeof readPageConfiguration>,
) {
  try {
    const received = await new FileContentStore(
      configuration.cache.directory,
      configuration.frontendNodeId,
      configuration.settings.sourceEpoch ?? "",
      configuration.cache.maxSnapshotBytes,
    ).read();
    // Legacy snapshots do not carry a deployment binding for explicit profiles.
    return (
      received ??
      (configuration.connections
        ? null
        : await readLegacySnapshot(
            configuration.cache.directory,
            configuration.cache.maxSnapshotBytes,
          ))
    );
  } catch (error) {
    if (
      error instanceof MissingPublicContent ||
      (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT"
    )
      throw new SnapshotUnavailable("unsynced", { cause: error });
    throw error;
  }
}

export const readPublicSnapshot = cache(() =>
  publicReadOnce("snapshot", loadPublicSnapshot),
);

async function loadPublicSnapshot(): Promise<PublicSnapshot> {
  let nodeId: string | undefined;
  let settingsRevision: number | undefined;
  let contentRevision: number | undefined;
  try {
    const configuration = readPageConfiguration();
    nodeId = configuration.frontendNodeId;
    const [catalog, applied, snapshot, resolve] = await Promise.all([
      readRuntimeCatalog(),
      readAppliedSettings(),
      readContentReplica(configuration),
      readPublicResourceResolver(),
    ]);
    settingsRevision = applied.revision;
    contentRevision = snapshot?.generation;
    if (!snapshot) throw new SnapshotUnavailable("unsynced");
    // A hit must still pass the verified replica read, including withdrawal barriers.
    const request = currentPublicRequest();
    if (
      request?.http &&
      configuration.settings.sourceEpoch &&
      snapshot.source_epoch === configuration.settings.sourceEpoch &&
      !catalog.errors.length
    ) {
      request.pageCache = {
        site: configuration.publicSiteUrl,
        directory: configuration.cache.directory,
      };
      request.version = JSON.stringify([
        nodeId,
        snapshot.source_epoch,
        snapshot.generation,
        configuration.file.revision,
        configuration.connections?.revision,
        applied.revision,
        applied.policyRevision,
        catalog.revision,
        resolve === originResourceUrl,
      ]);
    }
    const availablePages = availablePageDefinitions(catalog);
    const pages = snapshot.pages?.filter((page) =>
      hasPageImplementation(page, availablePages),
    );
    const visible = new Set(pages);
    const unavailablePluginPagePaths = [
      ...(snapshot.unavailable_plugin_page_paths ?? []),
      ...(snapshot.pages ?? [])
        .filter((page) => !visible.has(page))
        .map((page) => page.path),
    ];
    const cachePolicy = applied.policy ? { ...applied.policy } : null;
    if (cachePolicy) delete cachePolicy.plugins;
    const value = applied.publicSettings;
    const coverRoots = new Set([
      "/media",
      "/uploads",
      configuration.backendBaseUrl + "/media",
    ]);
    if (configuration.publicSiteUrl)
      coverRoots.add(
        configuration.publicSiteUrl.replace(/\/$/, "") + "/uploads",
      );
    if (value?.cdn?.media_base_url)
      coverRoots.add(value.cdn.media_base_url.replace(/\/$/, ""));
    const publicView: PublicSnapshot = {
      ...snapshot,
      contents: snapshot.contents.map((item) => {
        const excerpt = publicShortcodeExcerpt(item, value);
        const coverKey = publicCoverKey(item, coverRoots);
        return coverKey
          ? { ...item, excerpt, coverKey }
          : excerpt === item.excerpt
            ? item
            : { ...item, excerpt };
      }),
      pages,
      glossary: glossaryEnabled(value ?? undefined) ? snapshot.glossary : [],
      site: {
        ...snapshot.site,
        unavailablePluginPagePaths,
        ...(value
          ? {
              name: value.site.name,
              description: value.site.description,
              author: value.site.author,
              avatar_url: value.site.avatar_url || null,
              notice: themeProfile(value)?.notice ?? "",
              navigation: (value.site.navigation ?? []).map((item) => ({
                label: item.label,
                href: item.href,
                icon: item.icon ?? "link",
              })),
              hero_title: value.theme.hero_title ?? "",
              hero_subtitle: value.theme.hero_subtitle ?? "",
              hero_url: value.theme.background_url || null,
              settings: value,
              settingsRevision: applied.revision,
            }
          : {}),
        ...(cachePolicy ? { cachePolicy } : {}),
      },
    };
    return resolve === originResourceUrl || !value?.cdn?.media_base_url
      ? publicView
      : projectPublicResources(publicView, resolve);
  } catch (error) {
    const failure =
      error instanceof SnapshotUnavailable
        ? error
        : new SnapshotUnavailable("unreadable", { cause: error });
    // Visitors and readiness probes can reach this path repeatedly while a node starts.
    const now = Date.now();
    const last = lastReadFailure[failure.reason];
    if (last === undefined || now - last >= 60_000) {
      lastReadFailure[failure.reason] = now;
      syncFailure(
        {
          direction: "local",
          operation: "read public snapshot",
          status: 503,
          node_id: nodeId,
          settings_revision: settingsRevision,
          content_revision: contentRevision,
        },
        failure.reason === "unsynced"
          ? "public_data_not_synced"
          : "replica_unavailable",
        failure.cause,
      );
    }
    throw failure;
  }
}

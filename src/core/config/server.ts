import "server-only";
import {
  verifiedWorkspace,
  workspaceHeader,
} from "@/server/settings/workspace-render";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { headers } from "next/headers";
import { cache } from "react";

import { bindEnvironment, configurationEnvironment } from "./deployment";
import { ConfigurationError } from "./schema";
import { contentDirectory, readConfigurationFiles } from "./files";
import { browserBackendBaseUrl, browserProtocolHeader } from "./browser-api";

export function projectRoot(): string {
  const candidates = [
    process.env.EVERUNFOLD_PROJECT_ROOT,
    process.cwd(),
    path.dirname(fileURLToPath(import.meta.url)),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    // Runtime configuration is mounted separately; it must not be traced into build output.
    let current = path.resolve(/* turbopackIgnore: true */ candidate);
    for (let level = 0; level < 12; level += 1) {
      try {
        const metadata = JSON.parse(
          fs.readFileSync(path.join(current, "package.json"), "utf8"),
        ) as { name?: string };
        if (metadata.name === "everunfold-frontend") return current;
      } catch {
        /* A candidate ancestor may not be the project root. */
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new ConfigurationError("无法定位前端项目配置根目录");
}

export function readConfiguration() {
  const root = projectRoot();
  const { settings, connections, file } = readConfigurationFiles(root);
  return bindEnvironment(
    {
      ...settings,
      file,
      connections,
      plugins: {
        ...settings.plugins,
        directory: path.resolve(root, settings.plugins.directory),
      },
      settings: {
        ...settings.settings,
        directory: path.resolve(root, settings.settings.directory),
      },
      cache: {
        ...settings.cache,
        directory: path.resolve(
          root,
          contentDirectory(settings, !!connections),
        ),
      },
    },
    configurationEnvironment(settings),
  );
}

export const readPageConfiguration = cache(readConfiguration);

export const readWorkspaceContext = cache(async () => {
  const marker = (await headers()).get(workspaceHeader);
  if (!marker) return null;
  const config = readPageConfiguration();
  return verifiedWorkspace(
    marker,
    configurationEnvironment(config)[
      config.backend.fastapiToNextjsTokenEnv ?? ""
    ] ?? "",
    config.frontendNodeId,
  );
});

export const readBrowserBackendBaseUrl = cache(async () => {
  const workspace = await readWorkspaceContext();
  if (workspace) return workspace.origin;
  const request = await headers();
  return browserBackendBaseUrl(
    readPageConfiguration(),
    request.get("host"),
    request.get(browserProtocolHeader),
  );
});

/** Workspace API calls use the entry relay. Immutable public media uses the backend origin. */
export const readBrowserMediaBaseUrl = cache(async () =>
  (await readWorkspaceContext())
    ? readPageConfiguration().backendBaseUrl
    : readBrowserBackendBaseUrl(),
);

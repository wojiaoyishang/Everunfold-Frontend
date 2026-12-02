import type { IncomingMessage, ServerResponse } from "node:http";
import type { FrontendConfiguration } from "@/core/config/schema";
import type { CachePolicy } from "@/core/contracts/settings";

export interface PluginRouteContext {
  request: IncomingMessage;
  response: ServerResponse;
  params: Readonly<Record<string, string>>;
  url: URL;
}

export type PublicPluginPrefix = () =>
  string | undefined | Promise<string | undefined>;

interface RouteDefinition {
  methods: readonly string[];
  path: string;
  handler(context: PluginRouteContext): void | Promise<void>;
}

export type PluginHttpRoute = RouteDefinition &
  (
    | { listener?: "web"; publicPrefix?: PublicPluginPrefix }
    | { listener: "paired"; publicPrefix?: never }
    | {
        listener: "internal";
        internalAuth: { allowedPeerIps: readonly string[]; token: string };
      }
  );

type Environment = Readonly<Record<string, string | undefined>>;

export interface ServerPluginContext {
  root: string;
  /** Read-only root of the independently published package. */
  pluginDir: string;
  assetUrl(ref: string): string | null;
  activePluginDirectories(): Promise<Readonly<Record<string, string>>>;
  configuration: FrontendConfiguration;
  environment: Environment;
  readEnvironment(): Environment;
  /** Call a paired backend plugin from this physical node. Only server code can use the credential. */
  requestBackend(
    path: string,
    options?: {
      method?: "GET" | "POST" | "PATCH" | "DELETE";
      json?: unknown;
      signal?: AbortSignal;
    },
  ): Promise<Response>;
  readPluginSettings(): Readonly<Record<string, string | boolean>>;
  /** Read this plugin's durable overrides; null means the policy disables its service. */
  readCurrentPluginSettings?(): Promise<Readonly<
    Record<string, string | boolean>
  > | null>;
  readNodePolicy(): Promise<Readonly<CachePolicy> | null>;
  routes: { register(route: PluginHttpRoute): void };
  validatePublicPrefix(prefix: string): void;
  write<T>(action: () => Promise<T>): Promise<T>;
}

export type SetupServerPlugin = (
  context: ServerPluginContext,
) => void | Promise<void>;

export function defineServerPlugin(
  setup: SetupServerPlugin,
): SetupServerPlugin {
  return setup;
}

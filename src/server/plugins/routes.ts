import { createHash, timingSafeEqual } from "node:crypto";
import { readdir } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { BlockList, isIP } from "node:net";
import path from "node:path";
import { configurationEnvironment } from "@/core/config/deployment";
import { readConfigurationFiles, receiverPairing } from "@/core/config/files";
import type { FrontendConfiguration } from "@/core/config/schema";
import type { PluginHttpRoute, SetupServerPlugin } from "@/sdk/server";
import type { NodePluginPolicy } from "@/core/contracts/settings";
import { assetUrl } from "@/core/plugins/asset-urls";
import { readPluginManifests } from "./packages";
import { runtimeLog } from "../runtime-log";
import { clearRequestBodyDeadline } from "../http";
import { markHTTPFailure } from "../http-access";
import { FileSettingsStore } from "../settings/store";

type Dispatch = (
  request: IncomingMessage,
  response: ServerResponse,
) => Promise<boolean>;
type Segment = { literal: string } | { name: string; tail?: true };
interface CompiledRoute {
  pluginId: string;
  definition: PluginHttpRoute;
  pattern: Segment[];
  methods: Set<string>;
  authorize?: (request: IncomingMessage) => boolean;
}

const nativeRequire = createRequire(import.meta.url);
const literal = /^[A-Za-z0-9._~-]{1,160}$/;
const parameter = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const reserved = [
  "account",
  "admin",
  "api",
  "archives",
  "article",
  "atom.xml",
  "categories",
  "category",
  "favicon.ico",
  "feed.xml",
  "glossary",
  "health",
  "internal",
  "login",
  "logs",
  "metrics",
  "plugin-assets",
  "robots.txt",
  "search",
  "sitemap.xml",
  "ss",
  "tag",
  "tags",
  "v1",
];
const allowedMethods = new Set([
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

function validSegment(segment: string) {
  return literal.test(segment) && segment !== "." && segment !== "..";
}

function compile(pattern: string): Segment[] {
  if (!pattern.startsWith("/") || pattern.length > 512)
    throw new Error("插件路由必须使用绝对 URL 路径");
  const parts = pattern.slice(1).split("/");
  const names = new Set<string>();
  return parts.map((part, index) => {
    if (validSegment(part)) return { literal: part };
    const name = part.slice(1);
    if (
      !parameter.test(name) ||
      names.has(name) ||
      (part[0] !== ":" && !(part[0] === "*" && index === parts.length - 1))
    )
      throw new Error("插件路由含有无效或重复的路径段");
    names.add(name);
    return { name, ...(part[0] === "*" ? { tail: true } : {}) };
  });
}

function overlaps(a: Segment[], b: Segment[]): boolean {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const x = a[index],
      y = b[index];
    if (("name" in x && x.tail) || ("name" in y && y.tail)) return true;
    if ("literal" in x && "literal" in y && x.literal !== y.literal)
      return false;
  }
  return a.length === b.length;
}

function match(pattern: Segment[], parts: string[]) {
  if (parts.length < pattern.length) return;
  const params: Record<string, string> = Object.create(null);
  for (let index = 0; index < pattern.length; index++) {
    const segment = pattern[index];
    if ("literal" in segment) {
      if (segment.literal !== parts[index]) return;
    } else if (segment.tail) {
      params[segment.name] = parts.slice(index).join("/");
      return params;
    } else params[segment.name] = parts[index];
  }
  if (parts.length === pattern.length) return params;
}

function requestParts(raw: string): string[] | undefined {
  if (!raw.startsWith("/") || raw.length > 8192) return;
  const parts = raw.split("?", 1)[0].slice(1).split("/");
  try {
    const decoded = parts.map((part) => decodeURIComponent(part));
    if (
      decoded.every(
        (part) =>
          part &&
          part !== "." &&
          part !== ".." &&
          !/[/\\\x00-\x20\x7f?#]/.test(part),
      )
    )
      return decoded;
  } catch {
    // Leave malformed URLs to the host's normal router.
  }
}

function authorizer({
  allowedPeerIps,
  token,
}: Extract<PluginHttpRoute, { listener: "internal" }>["internalAuth"]) {
  if (
    typeof token !== "string" ||
    !/^[!-~]{32,512}$/.test(token) ||
    !Array.isArray(allowedPeerIps) ||
    !allowedPeerIps.length
  )
    throw new Error("内部插件路由需要来源 IP 白名单和独立令牌");
  const peers = new BlockList();
  for (const rule of allowedPeerIps) {
    const [address, prefix, extra] = rule.split("/");
    const family = isIP(address);
    if (
      !family ||
      extra !== undefined ||
      (prefix !== undefined &&
        (!/^\d{1,3}$/.test(prefix) ||
          Number(prefix) < 1 ||
          Number(prefix) > (family === 4 ? 32 : 128)))
    )
      throw new Error("内部插件路由包含无效的 IP 或网段");
    const type = family === 4 ? "ipv4" : "ipv6";
    if (prefix === undefined) peers.addAddress(address, type);
    else peers.addSubnet(address, Number(prefix), type);
  }
  const expected = createHash("sha256").update(`Bearer ${token}`).digest();
  return (request: IncomingMessage) => {
    const peer = request.socket.remoteAddress?.replace(/^::ffff:/i, "") ?? "";
    const ip = isIP(peer);
    const received = createHash("sha256")
      .update(request.headers.authorization ?? "")
      .digest();
    return (
      timingSafeEqual(expected, received) &&
      ip !== 0 &&
      peers.check(peer, ip === 4 ? "ipv4" : "ipv6")
    );
  };
}

function error(
  response: ServerResponse,
  status: number,
  code: string,
  cause?: unknown,
) {
  markHTTPFailure(response, code, cause);
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    Connection: "close",
  });
  response.end(JSON.stringify({ error: code }));
}

export async function loadPluginHttpRoutes(
  root: string,
  configuration: FrontendConfiguration,
  sharedWrite: (<T>(action: () => Promise<T>) => Promise<T>) | undefined,
  services: readonly string[],
  options?: NodePluginPolicy["options"],
  active: readonly string[] = services,
  packages?: Awaited<ReturnType<typeof readPluginManifests>>,
) {
  const routes: CompiledRoute[] = [];
  services = services.filter((id) =>
    configuration.plugins.serverEnabled.includes(id),
  );
  if (!services.length) return undefined;
  const pairing = receiverPairing(configuration);
  const paired = new Set<string>();
  const policyStore = configuration.settings.sourceEpoch
    ? new FileSettingsStore(
        path.resolve(root, configuration.settings.directory),
        configuration.frontendNodeId,
        configuration.settings.sourceEpoch,
      )
    : undefined;
  const blocked = new Set([
    ...reserved,
    ...(
      await readdir(path.join(root, "public")).catch(
        (cause: NodeJS.ErrnoException) => {
          if (cause.code === "ENOENT") return [];
          throw cause;
        },
      )
    ).map((name) => name.toLowerCase()),
  ]);
  const checkWebRoot = (first?: Segment) => {
    if (
      !first ||
      !("literal" in first) ||
      first.literal.startsWith("_") ||
      blocked.has(first.literal.toLowerCase())
    )
      throw new Error("插件公开路由与宿主或静态资源路径冲突");
  };
  const publicPrefix = (prefix: string) => {
    const segments = compile(prefix);
    if (!segments.every((segment) => "literal" in segment))
      throw new Error("资源访问前缀必须由固定路径段组成");
    checkWebRoot(segments[0]);
    return segments;
  };

  let writes: Promise<unknown> = Promise.resolve();
  const write = <T>(action: () => Promise<T>): Promise<T> => {
    const pending = writes.then(() =>
      sharedWrite ? sharedWrite(action) : action(),
    );
    writes = pending.catch(() => {});
    return pending;
  };
  const installed =
    packages ??
    (await readPluginManifests(
      path.resolve(root, configuration.plugins.directory),
      path.join(root, "var/cache/plugin-packages"),
    ));
  const currentPluginConfiguration = (id: string) => {
    const current = readConfigurationFiles(root).settings;
    if (
      current.frontendNodeId !== configuration.frontendNodeId ||
      current.settings.sourceEpoch !== configuration.settings.sourceEpoch ||
      current.plugins.directory !== configuration.plugins.directory ||
      (paired.has(id) && !pairing.matches(current)) ||
      !current.plugins.serverEnabled.includes(id)
    )
      throw new Error("服务端插件配置已更改，需要重启");
    return current;
  };
  const routeCounts: Record<string, number> = {};
  for (const id of services) {
    const packageInfo = installed.packages.find(
      ({ manifest }) => manifest.id === id,
    );
    const item = await packageInfo?.verify();
    if (!item?.serverEntry || !packageInfo)
      throw new Error(`未安装可用的服务端插件 ${id}`);
    const setup = (
      nativeRequire(item.serverEntry) as { default?: SetupServerPlugin }
    ).default;
    if (typeof setup !== "function")
      throw new Error(`插件 ${id} 缺少服务端注册函数`);
    async function readCachePolicy() {
      if (!policyStore) return null;
      const current = currentPluginConfiguration(id);
      if (
        path.resolve(root, current.settings.directory) !== policyStore.directory
      )
        throw new Error("Server plugin node policy configuration changed");
      const policy = await policyStore.read("cache-policy");
      if (!policy && (await policyStore.hasClearedRevision("cache-policy")))
        throw new Error("Server plugin node policy has not been restored");
      return policy && !("site" in policy.value) ? policy.value : null;
    }
    const start = routes.length;
    let registering = true;
    await setup({
      root,
      pluginDir: packageInfo.source,
      assetUrl: (ref) => {
        const current = currentPluginConfiguration(id);
        return assetUrl(
          ref,
          { id, side: "frontend" },
          {
            frontend: current.publicSiteUrl,
            backend: new URL(current.backendBaseUrl).origin,
          },
        );
      },
      async activePluginDirectories() {
        const policy = (await readCachePolicy())?.plugins;
        const current = await readPluginManifests(
          path.resolve(root, configuration.plugins.directory),
          path.join(root, "var/cache/plugin-packages"),
        );
        return Object.fromEntries(
          current.packages
            .filter(
              ({ manifest }) =>
                active.includes(manifest.id) &&
                (!policy || policy.enabled?.includes(manifest.id)),
            )
            .map(({ manifest, source }) => [manifest.id, source]),
        );
      },
      configuration,
      environment: configurationEnvironment(configuration),
      readEnvironment: () =>
        configurationEnvironment(currentPluginConfiguration(id)),
      async requestBackend(path, options = {}) {
        if (
          path.length > 2048 ||
          !/^\/v1\/[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)*\/?$/.test(path)
        )
          throw new Error("请输入后端业务接口路径");
        const current = currentPluginConfiguration(id);
        const token =
          configurationEnvironment(current)[
            current.backend.nextjsToFastapiTokenEnv ?? ""
          ];
        if (!token) throw new Error("前端节点凭据未配置");
        const signal = AbortSignal.timeout(
          current.backend.requestTimeoutSeconds * 1000,
        );
        return fetch(current.backend.baseUrl + path, {
          method: options.method ?? "GET",
          redirect: "error",
          cache: "no-store",
          credentials: "omit",
          headers: {
            Authorization: `Bearer ${token}`,
            "X-Everunfold-Node-Id": current.frontendNodeId,
            ...(options.json === undefined
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body:
            options.json === undefined
              ? undefined
              : JSON.stringify(options.json),
          signal: options.signal
            ? AbortSignal.any([signal, options.signal])
            : signal,
        });
      },
      readPluginSettings: () => ({ ...options?.[id] }),
      async readCurrentPluginSettings() {
        const plugins = (await readCachePolicy())?.plugins;
        if (!plugins) return {};
        if (!plugins.enabled?.includes(id) || !plugins.services?.includes(id))
          return null;
        return { ...plugins.options?.[id] };
      },
      async readNodePolicy() {
        const policy = await readCachePolicy();
        if (!policy) return null;
        const cachePolicy = { ...policy };
        delete cachePolicy.plugins;
        return cachePolicy;
      },
      validatePublicPrefix: (prefix) => {
        const pattern = publicPrefix(prefix);
        if (
          routes.some(
            ({ definition, pattern: existing }) =>
              definition.listener !== "internal" &&
              !definition.publicPrefix &&
              overlaps([...pattern, { name: "path", tail: true }], existing),
          )
        )
          throw new Error("资源访问前缀与其他插件路由冲突");
      },
      write,
      routes: {
        register(definition) {
          if (!registering || routes.length >= 256)
            throw new Error("服务端插件路由须在启动注册期间声明");
          if (
            (definition.listener !== undefined &&
              definition.listener !== "web" &&
              definition.listener !== "paired" &&
              definition.listener !== "internal") ||
            typeof definition.handler !== "function" ||
            (definition.listener !== "internal" &&
              "internalAuth" in definition) ||
            ((definition.listener === "internal" ||
              definition.listener === "paired") &&
              "publicPrefix" in definition) ||
            ("publicPrefix" in definition &&
              definition.publicPrefix !== undefined &&
              typeof definition.publicPrefix !== "function")
          )
            throw new Error("插件路由监听器或处理器声明无效");
          const pattern = compile(definition.path);
          const methods = new Set(definition.methods);
          if (
            !methods.size ||
            ![...methods].every((method) => allowedMethods.has(method))
          )
            throw new Error("插件路由 HTTP 方法无效");
          let authorize: CompiledRoute["authorize"];
          const privateRoute =
            definition.listener === "internal" ||
            definition.listener === "paired";
          if (privateRoute) {
            if (!definition.path.startsWith(`/internal/plugins/${id}/`))
              throw new Error("内部路由必须在所属插件的命名空间内");
            if (definition.listener === "internal")
              authorize = authorizer(definition.internalAuth);
            else paired.add(id);
          } else if (!definition.publicPrefix) checkWebRoot(pattern[0]);
          const dynamic =
            definition.listener !== "internal" && definition.publicPrefix;
          if (
            !dynamic &&
            routes.some(
              (existing) =>
                (existing.definition.listener === "internal" ||
                  existing.definition.listener === "paired") === privateRoute &&
                !(
                  existing.definition.listener !== "internal" &&
                  existing.definition.publicPrefix
                ) &&
                [...existing.methods].some((method) => methods.has(method)) &&
                overlaps(existing.pattern, pattern),
            )
          )
            throw new Error("插件路由重复或重叠");
          routes.push({
            pluginId: id,
            definition,
            pattern,
            methods,
            authorize,
          });
        },
      },
    });
    registering = false;
    routeCounts[id] = routes.length - start;
  }

  const handler =
    (listener: "web" | "internal" | "paired"): Dispatch =>
    async (request, response) => {
      const raw = request.url ?? "/";
      const parts = requestParts(raw);
      if (!parts) return false;
      const allowed = new Set<string>();
      let found:
        { route: CompiledRoute; params: Record<string, string> } | undefined;
      for (const route of routes) {
        if ((route.definition.listener ?? "web") !== listener) continue;
        let pattern = route.pattern;
        if (
          route.definition.listener !== "internal" &&
          route.definition.publicPrefix
        ) {
          try {
            const prefix = await route.definition.publicPrefix();
            if (!prefix) continue;
            pattern = [...publicPrefix(prefix), ...pattern];
          } catch {
            continue;
          }
        }
        const params = match(pattern, parts);
        if (!params) continue;
        for (const method of route.methods) allowed.add(method);
        if (!route.methods.has(request.method ?? "")) continue;
        if (found) {
          error(response, 503, "plugin_route_conflict");
          return true;
        }
        found = { route, params };
      }
      if (!found) {
        if (!allowed.size) return false;
        response.setHeader("Allow", [...allowed].sort().join(", "));
        error(response, 405, "method_not_allowed");
        return true;
      }
      if (found.route.authorize && !found.route.authorize(request)) {
        runtimeLog("warn", "sync", "内部插件路由拒绝访问", {
          peer_ip: request.socket.remoteAddress,
          method: request.method,
          route: found.route.definition.path,
        });
        error(response, 403, "forbidden");
        return true;
      }
      if (listener !== "web") {
        try {
          currentPluginConfiguration(found.route.pluginId);
        } catch {
          error(response, 503, "plugin_restart_required");
          return true;
        }
      }
      try {
        if (listener === "paired") clearRequestBodyDeadline(request);
        await found.route.definition.handler({
          request,
          response,
          params: found.params,
          url: new URL(raw, "http://localhost"),
        });
      } catch (cause) {
        runtimeLog("error", "plugin_http", "服务端插件请求失败", {
          route: found.route.definition.path,
        });
        if (response.headersSent) {
          markHTTPFailure(response, "plugin_request_failed", cause);
          response.destroy();
        } else error(response, 500, "plugin_request_failed", cause);
      }
      return true;
    };
  return {
    routeCounts,
    web: handler("web"),
    internal: handler("internal"),
    paired: handler("paired"),
  };
}

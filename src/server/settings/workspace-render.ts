import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const workspaceHeader = "x-everunfold-verified-workspace";
type Context = { origin: string; parent: string; node: string; until: number };
export type WorkspaceRenderer = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<unknown>;

function origin(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.origin === value && ["https:", "http:"].includes(parsed.protocol)
    );
  } catch {
    return false;
  }
}

export function verifiedWorkspace(
  marker: string | null,
  secret: string,
  node: string,
): Context | null {
  if (!marker || marker.length > 4096 || secret.length < 32) return null;
  const [encoded, mac, extra] = marker.split(".");
  if (!encoded || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest();
  const digest = Buffer.from(mac, "base64url");
  if (digest.length !== expected.length || !timingSafeEqual(expected, digest))
    return null;
  try {
    const value = JSON.parse(
      Buffer.from(encoded, "base64url").toString(),
    ) as Context;
    return value.node === node &&
      value.until >= Date.now() &&
      origin(value.origin) &&
      origin(value.parent)
      ? value
      : null;
  } catch {
    return null;
  }
}

const forward = [
  "content-type",
  "content-length",
  "next-action",
  "accept",
  "accept-language",
  "range",
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
  "if-none-match",
  "if-modified-since",
  "if-range",
  "sec-fetch-dest",
];

export async function renderWorkspace(
  req: IncomingMessage,
  res: ServerResponse,
  identity: { node_id: string; source_epoch: string },
  secret: string,
  render: WorkspaceRenderer,
) {
  const h = req.headers;
  const url = h["x-everunfold-workspace-path"];
  const workspace = h["x-everunfold-workspace-origin"],
    parent = h["x-everunfold-workspace-parent"];
  if (
    identity.node_id !== h["x-everunfold-node-id"] ||
    identity.source_epoch !== h["x-everunfold-source-epoch"]
  ) {
    res.writeHead(409).end();
    return;
  }
  if (
    !origin(workspace) ||
    !origin(parent) ||
    workspace === parent ||
    typeof url !== "string" ||
    !url.startsWith("/") ||
    url.startsWith("//") ||
    /[\\\r\n#]/.test(url)
  ) {
    res.writeHead(400).end();
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, workspace).pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (
    /\\|%|\/\//.test(pathname) ||
    Array.from(pathname).some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    ) ||
    /^\/(?:internal|metrics|logs|_nodes|admin\/_nodes|health|api|v1|ws|__workspace)(?:\/|$)/.test(
      pathname,
    )
  ) {
    res.writeHead(404).end();
    return;
  }
  const encoded = Buffer.from(
    JSON.stringify({
      origin: workspace,
      parent,
      node: identity.node_id,
      until: Date.now() + 60000,
    }),
  ).toString("base64url");
  const headers: IncomingMessage["headers"] = {
    host: new URL(workspace).host,
    [workspaceHeader]:
      encoded +
      "." +
      createHmac("sha256", secret).update(encoded).digest("base64url"),
  };
  if (req.method !== "GET" && req.method !== "HEAD") headers.origin = workspace;
  for (const name of forward)
    if (h[name] !== undefined) headers[name] = h[name];
  const localeCookies = [
    "everunfold-admin-locale",
    "everunfold-admin-ui",
  ].flatMap((name) => {
    const value = h["x-" + name];
    return typeof value === "string" && /^[a-zA-Z0-9-]{1,32}$/.test(value)
      ? [name + "=" + value]
      : [];
  });
  if (localeCookies.length) headers.cookie = localeCookies.join("; ");
  req.url = url;
  req.headers = headers;
  req.rawHeaders = Object.entries(headers).flatMap(([name, value]) => [
    name,
    String(value),
  ]);
  res.removeHeader("Content-Type");
  res.setHeader("x-everunfold-render-node", identity.node_id);
  await render(req, res);
}

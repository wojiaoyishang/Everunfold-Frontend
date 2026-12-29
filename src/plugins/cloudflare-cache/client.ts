export type Binding = {
  hostname: string;
  zone: string;
  zone_id: string;
  enabled: boolean;
  home: boolean;
  token?: string;
};
export type Config = {
  revision: number;
  bindings: Binding[];
  history: {
    date: string;
    revision: number;
    status: string;
    message: string;
  }[];
};
export async function request<T>(
  baseUrl: string,
  csrf: string,
  endpoint: "configuration" | "debug" | "targets" | "purge",
  input?: object,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(
    baseUrl.replace(/\/$/, "") +
      "/v1/plugins/core.cloudflare-cache/" +
      endpoint,
    {
      method: endpoint === "configuration" ? (input ? "PUT" : "GET") : "POST",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
        : AbortSignal.timeout(12000),
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: input ? JSON.stringify(input) : undefined,
    },
  );
  const result = await res.json();
  if (!res.ok || result.success !== true)
    throw new Error(
      res.status === 422 && result.code !== 42289
        ? "请检查域名、32 位 Zone ID 和令牌格式"
        : result.msg || result.message || "请检查域名、Zone ID 和令牌权限",
    );
  return result.data;
}

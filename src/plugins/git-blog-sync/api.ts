export const prefix = "/v1/plugins/core.git-blog-sync";
export type Provider = "gitee" | "github";
export interface Rule {
  id: string;
  revision: number;
  provider: Provider;
  repository: string;
  branch: string;
  paths: string[];
  enabled: boolean;
  secret_configured: boolean;
  token_configured: boolean;
  status: "idle" | "queued" | "synced" | "failed";
  last_error: string | null;
  last_synced_commit: string | null;
}
export interface SyncedFile {
  path: string;
  draft_id: string;
  revision: number;
  current_revision: number;
  conflict: boolean;
}
export interface WriteRule {
  revision: number;
  provider: Provider;
  repository: string;
  branch: string;
  paths: string[];
  enabled: boolean;
  webhook_secret?: string;
  access_token?: string;
}
export interface AdminRequest {
  baseUrl: string;
  csrfToken: string;
}
async function request<T>(
  admin: AdminRequest,
  path: string,
  method: "GET" | "PUT" | "POST" | "DELETE",
  signal: AbortSignal,
  input?: WriteRule,
): Promise<T> {
  const deadline = AbortSignal.timeout(15000);
  let response: Response;
  let result: { success?: boolean; data?: T; msg?: string } | null;
  try {
    response = await fetch(admin.baseUrl.replace(/\/$/, "") + prefix + path, {
      method,
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([signal, deadline]),
      headers: {
        Accept: "application/json",
        ...(method === "GET" ? {} : { "X-CSRF-Token": admin.csrfToken }),
        ...(input ? { "Content-Type": "application/json" } : {}),
      },
      body: input ? JSON.stringify(input) : undefined,
    });
    result = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
  } catch (error) {
    signal.throwIfAborted();
    const reason =
      deadline.aborted ||
      (error instanceof Error && error.name === "TimeoutError")
        ? "请求超时"
        : "连接中断";
    throw new Error(
      method === "GET"
        ? `读取规则时${reason}，请重试。`
        : `${reason}，请重新读取规则确认操作结果。`,
    );
  }
  if (!response.ok || result?.success !== true || !result.data) {
    const fallback =
      response.ok && !result
        ? "服务返回了无法读取的响应，请重新读取规则。"
        : response.status === 409
          ? "配置已更新，请重新读取后再试。"
          : response.status === 403
            ? "当前账号没有此操作的权限。"
            : "仓库同步请求失败，请重试。";
    throw new Error(
      typeof result?.msg === "string" && !response.ok ? result.msg : fallback,
    );
  }
  return result.data;
}
const configuration = (id: string) =>
  "/configuration/" + encodeURIComponent(id);
export const listRules = (a: AdminRequest, s: AbortSignal) =>
  request<{ rules: Rule[] }>(a, "/configuration", "GET", s);
export const saveRule = (
  a: AdminRequest,
  id: string,
  input: WriteRule,
  s: AbortSignal,
) => request<Rule>(a, configuration(id), "PUT", s, input);
export const removeRule = (a: AdminRequest, r: Rule, s: AbortSignal) =>
  request<{ deleted: boolean }>(
    a,
    configuration(r.id) + "?revision=" + r.revision,
    "DELETE",
    s,
  );
export const triggerSync = (a: AdminRequest, id: string, s: AbortSignal) =>
  request<Rule>(a, configuration(id) + "/sync", "POST", s);
export const listFiles = (a: AdminRequest, id: string, s: AbortSignal) =>
  request<{ files: SyncedFile[] }>(a, configuration(id) + "/files", "GET", s);
export const providerLabel = (p: Provider) =>
  p === "github" ? "GitHub" : "Gitee";
export const syncState = (r: Rule) =>
  !r.enabled
    ? "已暂停"
    : r.status === "queued"
      ? "等待同步"
      : r.status === "failed"
        ? "同步失败"
        : r.last_error
          ? "需要检查"
          : r.last_synced_commit
            ? "已同步"
            : "等待首次同步";

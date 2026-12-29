import { useState, useEffect } from "react";
import {
  useAdminRequest,
  useT,
  Button,
  Switch,
  TextField,
  useNodeSwitchGuard,
} from "@everunfold/plugin-sdk/client";
import styles from "./settings.module.css";
type Binding = {
  hostname: string;
  zone: string;
  zone_id: string;
  enabled: boolean;
  home: boolean;
  token?: string;
};
type Config = {
  revision: number;
  bindings: Binding[];
  history: {
    date: string;
    revision: number;
    status: string;
    message: string;
  }[];
};
const fields = {
  hostname: "公开域名",
  zone: "托管区域（Zone）",
  zone_id: "Zone ID",
  token: "API Token",
};
async function request<T>(
  baseUrl: string,
  csrf: string,
  method: string,
  input?: object,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(
    baseUrl.replace(/\/$/, "") +
      "/v1/plugins/core.cloudflare-cache/" +
      (method === "POST" ? "test" : "configuration"),
    {
      method,
      signal: signal ?? AbortSignal.timeout(12000),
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
      result.msg || result.message || "请检查域名、Zone ID 和令牌权限",
    );
  return result.data;
}
function CloudflareSettings() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const t = useT();
  const [config, set] = useState<Config>();
  const [busy, lock] = useState(false);
  const [dirty, mark] = useState(false);
  const [message, notify] = useState("");
  const [path, changePath] = useState("/");
  useNodeSwitchGuard(dirty, busy);
  useEffect(() => {
    const ctrl = new AbortController();
    request<Config>(baseUrl, csrfToken, "GET", undefined, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) set(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) notify("无法读取配置，请确认后端插件已启用");
      });
    return () => ctrl.abort();
  }, [baseUrl, csrfToken]);
  if (!config) return <p role="status">{t(message || "正在读取配置")}</p>;
  const { bindings, history, revision } = config;
  function edit(next: Binding[]) {
    set({ revision, bindings: next, history });
    mark(true);
    notify("");
  }
  async function run(binding?: Binding) {
    lock(true);
    notify("");
    try {
      if (binding) {
        await request(baseUrl, csrfToken, "POST", {
          hostname: binding.hostname,
          zone_id: binding.zone_id,
          path,
        });
        notify("Cloudflare 已受理清理请求");
      } else {
        set(
          await request<Config>(baseUrl, csrfToken, "PUT", {
            revision,
            bindings: bindings.map((b) => ({ ...b, token: b.token || null })),
          }),
        );
        mark(false);
        notify("设置已保存");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "请求失败");
    } finally {
      lock(false);
    }
  }
  return (
    <section className={styles.root}>
      <h2>{t("Cloudflare 缓存清理")}</h2>
      <p>
        {t(
          "填写访客使用的域名和负责缓存的区域。使用自定义主机名时，两者可以不同。令牌仅需对应区域的 Cache Purge 权限。",
        )}
      </p>
      {bindings.map((b, i) => {
        const patch = (p: Partial<Binding>) =>
          edit(bindings.map((x, j) => (i === j ? { ...x, ...p } : x)));
        return (
          <fieldset key={i} disabled={busy}>
            <div className={styles.row}>
              <strong>{b.hostname || t("新增域名")}</strong>
              <Switch
                aria-label={t("启用自动清理")}
                checked={b.enabled}
                onCheckedChange={(enabled) => patch({ enabled })}
              />
              <Button
                className="admin-button"
                onClick={() => edit(bindings.filter((_, j) => j !== i))}
              >
                {t("移除")}
              </Button>
            </div>
            <div className={styles.grid}>
              {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
                <label key={k}>
                  {t(fields[k])}
                  <TextField
                    type={k === "token" ? "password" : "text"}
                    autoComplete={k === "token" ? "new-password" : "off"}
                    spellCheck={false}
                    value={b[k] ?? ""}
                    onChange={(e) => patch({ [k]: e.target.value })}
                    placeholder={
                      k === "token"
                        ? t("绑定不变时留空保留原令牌")
                        : k === "zone"
                          ? "example.com"
                          : k === "hostname"
                            ? "blog.example.com"
                            : "32 位区域 ID"
                    }
                  />
                </label>
              ))}
            </div>
            <div className={styles.row}>
              <Switch
                aria-label={t("同时清理首页")}
                checked={b.home}
                onCheckedChange={(home) => patch({ home })}
              />
              {t("同时清理首页")}
            </div>
          </fieldset>
        );
      })}
      <div className={styles.row}>
        <Button
          className="admin-button"
          disabled={busy || bindings.length >= 8}
          onClick={() =>
            edit([
              ...bindings,
              {
                hostname: "",
                zone: "",
                zone_id: "",
                enabled: true,
                home: false,
              },
            ])
          }
        >
          {t("添加域名")}
        </Button>
        <Button
          className="admin-button admin-button-primary"
          disabled={!dirty || busy}
          onClick={() => void run()}
        >
          {t("保存设置")}
        </Button>
      </div>
      <p role="status">{t(message)}</p>
      {!!bindings.length && (
        <fieldset disabled={dirty || busy}>
          <strong>{t("按网址清理")}</strong>
          <TextField
            aria-label={t("页面路径")}
            value={path}
            onChange={(e) => changePath(e.target.value)}
          />
          <div className={styles.row}>
            {bindings.map((b, i) => (
              <Button
                key={i}
                className="admin-button"
                onClick={() => void run(b)}
              >
                {t("清理")} {b.hostname} · {b.zone}
              </Button>
            ))}
          </div>
        </fieldset>
      )}
      <h3>{t("最近清理记录")}</h3>
      {!history.length && <p>{t("暂无记录")}</p>}
      {history.map((row, i) => (
        <div className={styles.row} key={i}>
          <time>{new Date(row.date).toLocaleString()}</time>
          <bdi>#{row.revision}</bdi>
          {t(
            (
              {
                delivered: "已完成",
                pending: "等待中",
                failed: "失败",
                skipped: "已跳过",
              } as Record<string, string>
            )[row.status] ?? row.status,
          )}
          <span>{row.message}</span>
        </div>
      ))}
    </section>
  );
}
const components = { "core.cloudflare-cache.settings": CloudflareSettings };
export default components;

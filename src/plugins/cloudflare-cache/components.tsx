import { useState, useEffect, useId } from "react";
import {
  useAdminRequest,
  useT,
  Button,
  Switch,
  TextField,
  useNodeSwitchGuard,
} from "@everunfold/plugin-sdk/client";
import styles from "./settings.module.css";
import { request, type Binding, type Config } from "./client";
import { ManualClear } from "./manual-clear";
const fields = {
  hostname: "公开域名",
  zone: "托管区域（Zone）",
  zone_id: "Zone ID",
  token: "API Token",
};
function CloudflareSettings() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const t = useT();
  const [config, set] = useState<Config>();
  const [busy, lock] = useState(false);
  const [dirty, mark] = useState(false);
  const [message, notify] = useState("");
  const uid = useId();
  const [debugging, debug] = useState<number>();
  const [result, report] = useState<{ index: number; message: string }>();
  useNodeSwitchGuard(dirty, busy);
  useEffect(() => {
    const ctrl = new AbortController();
    request<Config>(baseUrl, csrfToken, "configuration", undefined, ctrl.signal)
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
    report(undefined);
    notify("");
  }
  async function run(index?: number) {
    lock(true);
    debug(index);
    notify("");
    report(undefined);
    try {
      if (index !== undefined) {
        const b = bindings[index];
        const data = await request<{ message: string }>(
          baseUrl,
          csrfToken,
          "debug",
          { ...b, token: b.token || null },
        );
        report({ index, message: data.message });
      } else {
        set(
          await request<Config>(baseUrl, csrfToken, "configuration", {
            revision,
            bindings: bindings.map((b) => ({ ...b, token: b.token || null })),
          }),
        );
        mark(false);
        notify("设置已保存");
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : "请求失败";
      if (index !== undefined) report({ index, message: detail });
      else notify(detail);
    } finally {
      debug(undefined);
      lock(false);
    }
  }
  return (
    <section className={"admin-density-controls " + styles.root}>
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
              <Button
                className="admin-button"
                onClick={() => void run(i)}
                disabled={!b.hostname || !b.zone || !b.zone_id}
              >
                {t(debugging === i ? "调试中…" : "调试连接")}
              </Button>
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
                <div className="admin-settings-field" key={k}>
                  <label htmlFor={uid + i + k}>{t(fields[k])}</label>
                  <TextField
                    id={uid + i + k}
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
                </div>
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
            {result?.index === i && <p role="status">{t(result.message)}</p>}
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
      {message && <p role="status">{t(message)}</p>}
      <ManualClear
        key={revision}
        bindings={bindings}
        revision={revision}
        disabled={dirty || busy}
        lock={lock}
        dirty={dirty}
      />
      <h3>{t("最近自动清理记录")}</h3>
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

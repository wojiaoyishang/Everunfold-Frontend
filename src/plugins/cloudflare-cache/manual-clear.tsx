import { useState, useEffect, useId } from "react";
import {
  Button,
  TextField,
  Select,
  useT,
  useAdminRequest,
} from "@everunfold/plugin-sdk/client";
import { request, type Binding } from "./client";
import styles from "./settings.module.css";

type Target = { title: string; path: string };
type Results = { items: Target[]; more: boolean };
const kinds = [
  { value: "article", label: "文章" },
  { value: "page", label: "页面" },
  { value: "shuoshuo", label: "说说" },
  { value: "glossary", label: "术语" },
  { value: "custom", label: "自定义路径" },
];

function pathFor(value: string, host: string) {
  const raw = value.trim();
  if (
    !raw ||
    /[?#\\\r\n]/.test(raw) ||
    raw.startsWith("//") ||
    (!raw.startsWith("/") && !/^https:\/\//i.test(raw))
  )
    return "";
  try {
    const origin = "https://" + host;
    const url = new URL(raw, origin);
    return url.origin === origin &&
      !url.username &&
      !url.password &&
      url.pathname.length <= 2048
      ? url.pathname
      : "";
  } catch {
    return "";
  }
}

function Search({
  kind,
  selected,
  onPick,
}: {
  kind: string;
  selected: string[];
  onPick: (path: string) => void;
}) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const uid = useId(),
    t = useT();
  const [query, setQuery] = useState("");
  const [offset, page] = useState(0);
  const [result, show] = useState<Results | null>();
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request<Results>(
        baseUrl,
        csrfToken,
        "targets",
        { query, kind, offset },
        controller.signal,
      )
        .then((data) => {
          if (!controller.signal.aborted) show(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) show(null);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, kind, offset, baseUrl, csrfToken]);
  function move(next: number) {
    page(next);
    show(undefined);
  }
  return (
    <>
      <div className="admin-settings-field">
        <label htmlFor={uid}>{t("搜索内容")}</label>
        <TextField
          id={uid}
          type="search"
          placeholder={t("输入标题或路径")}
          value={query}
          maxLength={120}
          onChange={(e) => {
            setQuery(e.target.value);
            move(0);
          }}
        />
      </div>
      {result?.items.length ? (
        <div className={styles.list}>
          {result.items.map(({ title, path }, i) => {
            const checked = selected.includes(path);
            return (
              <Button
                className={styles.choice}
                key={path + i}
                aria-pressed={checked}
                disabled={!checked && selected.length >= 30}
                onClick={() => onPick(path)}
              >
                <span>
                  {title}
                  <small>{path}</small>
                </span>
                <span>{t(checked ? "已选择" : "选择")}</span>
              </Button>
            );
          })}
        </div>
      ) : (
        <p role="status">
          {t(
            result === null
              ? "读取失败，请稍后重试"
              : result
                ? "没有匹配的公开内容"
                : "正在查找…",
          )}
        </p>
      )}
      {(offset > 0 || result?.more) && (
        <div className={styles.row}>
          <Button
            className="admin-button"
            disabled={!offset}
            onClick={() => move(offset - 20)}
          >
            {t("上一页")}
          </Button>
          <span>{offset / 20 + 1}</span>
          <Button
            className="admin-button"
            disabled={!result?.more}
            onClick={() => move(offset + 20)}
          >
            {t("下一页")}
          </Button>
        </div>
      )}
    </>
  );
}

export function ManualClear({
  bindings,
  revision,
  disabled,
  lock,
  dirty,
}: {
  bindings: Binding[];
  revision: number;
  disabled: boolean;
  lock: (busy: boolean) => void;
  dirty: boolean;
}) {
  const uid = useId(),
    t = useT();
  const { baseUrl, csrfToken } = useAdminRequest();
  const [index, setIndex] = useState("0");
  const [kind, choose] = useState("article");
  const [value, change] = useState("");
  const [paths, setPaths] = useState<string[]>([]);
  const [message, notify] = useState("");
  const [sending, send] = useState(false);
  const binding = bindings[Number(index)];
  const host = binding?.hostname ?? "";
  const path = pathFor(value, host);
  function toggle(path: string) {
    notify("");
    setPaths((old) =>
      old.includes(path) ? old.filter((p) => p !== path) : [...old, path],
    );
  }
  async function clear() {
    if (!binding || disabled || !paths.length) return;
    lock(true);
    send(true);
    notify("");
    try {
      const count = await request<number>(baseUrl, csrfToken, "purge", {
        hostname: host,
        zone_id: binding.zone_id,
        revision,
        paths,
      });
      notify(t("Cloudflare 已受理清理请求") + " · " + host + " · " + count);
      setPaths([]);
    } catch (e) {
      notify(e instanceof Error ? e.message : "清理失败");
    } finally {
      lock(false);
      send(false);
    }
  }
  return (
    <fieldset disabled={disabled}>
      <strong>{t("手动清理缓存")}</strong>
      {dirty || !binding ? (
        <p>{t("请先保存域名配置")}</p>
      ) : (
        <>
          <div className={styles.grid}>
            <div className="admin-settings-field">
              <label htmlFor={uid + "domain"}>{t("目标域名")}</label>
              <Select
                name={uid + "domain"}
                id={uid + "domain"}
                label="目标域名"
                disabled={disabled}
                value={index}
                options={bindings.map((b, i) => ({
                  value: String(i),
                  label: b.hostname + " · " + b.zone,
                }))}
                onValueChange={(i) => {
                  if (i !== index) {
                    setIndex(i);
                    setPaths([]);
                    change("");
                    notify("");
                  }
                }}
              />
            </div>
            <div className="admin-settings-field">
              <label htmlFor={uid + "kind"}>{t("内容类型")}</label>
              <Select
                name={uid + "kind"}
                id={uid + "kind"}
                label="内容类型"
                programOptions
                disabled={disabled}
                value={kind}
                options={kinds}
                onValueChange={choose}
              />
            </div>
          </div>
          {kind === "custom" ? (
            <div className="admin-settings-field">
              <label htmlFor={uid + "path"}>{t("路径或本站网址")}</label>
              <div className={styles.entry}>
                <TextField
                  id={uid + "path"}
                  placeholder="/articles/example"
                  value={value}
                  onChange={(e) => change(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (path && !paths.includes(path) && paths.length < 30) {
                        toggle(path);
                        change("");
                      }
                    }
                  }}
                />
                <Button
                  className="admin-button"
                  disabled={!path || paths.includes(path) || paths.length >= 30}
                  onClick={() => {
                    toggle(path);
                    change("");
                  }}
                >
                  {t("添加路径")}
                </Button>
              </div>
              <small>
                {t(
                  value && !path
                    ? "请输入以 / 开头的路径或所选域名的 HTTPS 网址，不含参数和片段。"
                    : "首页请输入 /",
                )}
              </small>
            </div>
          ) : (
            <Search key={kind} kind={kind} selected={paths} onPick={toggle} />
          )}
          <div className={styles.row}>
            <strong>
              {t("待清理网址")} · {paths.length} / 30
            </strong>
            <Button
              className="admin-button"
              disabled={!paths.length}
              onClick={() => {
                setPaths([]);
                notify("");
              }}
            >
              {t("清空选择")}
            </Button>
            <Button
              className="admin-button admin-button-primary"
              disabled={!paths.length || disabled}
              onClick={() => void clear()}
            >
              {t(sending ? "正在清理…" : "清理所选缓存")}
            </Button>
          </div>
          {!!paths.length && (
            <div className={styles.list}>
              {paths.map((p) => (
                <div key={p} className={styles.choice}>
                  <span>
                    https://{host}
                    {p}
                  </span>
                  <Button
                    className="admin-button"
                    aria-label={t("移除") + " " + p}
                    onClick={() => toggle(p)}
                  >
                    {t("移除")}
                  </Button>
                </div>
              ))}
            </div>
          )}
          {message && <p role="status">{t(message)}</p>}
        </>
      )}
    </fieldset>
  );
}

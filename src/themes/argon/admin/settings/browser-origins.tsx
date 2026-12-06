"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { accountFailure, useAccountAction } from "@/core/accounts/use-action";
import {
  readBrowserOrigins,
  saveBrowserOrigins,
  type BrowserOriginSettings,
} from "@/core/contracts/settings";
import { RequestError } from "@/core/http/request";
import { UiText } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { Modal } from "../../components/ui/modal";
import { Button, TextArea } from "../../components/ui/primitives";
import { SettingsSection } from "./shared";
import styles from "./browser-origins.module.css";

const savedMessage = "跨域设置已生效。";

function OriginsDialog({ onClose }: { onClose: () => void }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const [state, setState] = useState<BrowserOriginSettings>();
  const [text, setText] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const action = useAccountAction((cause) =>
    cause instanceof RequestError && cause.status === 409
      ? "跨域设置已被他人修改，请重新读取后再保存。"
      : accountFailure(cause),
  );
  useEffect(() => {
    const controller = new AbortController();
    readBrowserOrigins(baseUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setState(data);
          setText((data.allowed_origins ?? []).join("\n"));
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(accountFailure(reason));
      });
    return () => controller.abort();
  }, [baseUrl, reload]);
  const workspace =
    typeof document !== "undefined" &&
    document.documentElement.hasAttribute("data-node-workspace");
  function save() {
    if (!state) return;
    const lines = text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length > 64) {
      setError("最多可以添加 64 个来源。");
      input.current?.focus();
      return;
    }
    for (const line of lines) {
      if (
        !/^https?:\/\/[^\s/@?#*\\%]+\/?$/i.test(line) ||
        !URL.canParse(line) ||
        line.length > 512
      ) {
        setError(
          "每行填写一个 HTTP 或 HTTPS 来源，仅包含协议、域名和可选端口。",
        );
        input.current?.focus();
        return;
      }
    }
    setError("");
    void action.run(async (signal) => {
      const { data } = await saveBrowserOrigins(
        baseUrl,
        {
          expected_revision: state.revision ?? 0,
          allowed_origins: lines,
        },
        csrfToken,
        { signal },
      );
      if (!signal.aborted) {
        setState(data);
        setText((data.allowed_origins ?? []).join("\n"));
      }
    }, savedMessage);
  }
  return (
    <Modal
      title="可信浏览器来源"
      className={styles.dialog}
      closing={closing}
      onClose={() => {
        if (!action.busy) setClosing(true);
      }}
      onExited={onClose}
      closeLabel="关闭"
    >
      <div className={styles.body}>
        {(state || !error) && (
          <p className={styles.notice}>
            <Icon name="shield" />
            <UiText text="这些来源可以在浏览器中使用用户的登录会话调用 API，仍须具备相应权限。只添加你信任的完整站点来源。" />
          </p>
        )}
        {state ? (
          <>
            {(state.deployment_origins.length > 0 ||
              state.node_origins.length > 0) && (
              <dl className={styles.sources}>
                {(
                  [
                    ["server", "部署配置", state.deployment_origins],
                    ["link", "已启用并配对的节点", state.node_origins],
                  ] as const
                ).map(([icon, label, values]) =>
                  values.length > 0 ? (
                    <div className={styles.source} key={label}>
                      <dt>
                        <Icon name={icon} />
                        <UiText text={label} />
                      </dt>
                      <dd>
                        <ul>
                          {values.map((origin) => (
                            <li key={origin}>
                              <code>{origin}</code>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  ) : null,
                )}
              </dl>
            )}
            <div className={styles.field}>
              <label htmlFor={id}>
                <UiText text="额外允许的来源" />
              </label>
              <TextArea
                ref={input}
                id={id}
                rows={4}
                readOnly={workspace || action.busy}
                spellCheck={false}
                autoCapitalize="off"
                value={text}
                onChange={(event) => {
                  setText(event.currentTarget.value);
                  setError("");
                  action.setMessage("");
                }}
                placeholder="https://blog.example.com"
                aria-invalid={!!error}
                aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
              />
              <small id={id + "-help"}>
                <UiText
                  text={
                    workspace
                      ? "请在站点后台管理可信来源。"
                      : "每行一个来源，可包含端口。部署配置和已配对节点的授权单独生效。"
                  }
                />
              </small>
            </div>
          </>
        ) : (
          !error && (
            <LoadingSkeleton
              label="正在读取跨域设置…"
              variant="form"
              className={styles.pending}
            >
              <dl className={styles.sources}>
                {[0, 1].map((source) => (
                  <div className={styles.source} key={source}>
                    <dt>
                      <SkeletonShape style={{ inlineSize: "7em" }} />
                    </dt>
                    <dd>
                      <ul>
                        <li>
                          <SkeletonShape style={{ inlineSize: "78%" }} />
                        </li>
                      </ul>
                    </dd>
                  </div>
                ))}
              </dl>
              <div className={styles.field}>
                <strong>
                  <UiText text="额外允许的来源" />
                </strong>
                <SkeletonShape
                  kind="block"
                  className={styles.textareaPlaceholder}
                />
                <small>
                  <SkeletonShape style={{ inlineSize: "75%" }} />
                </small>
              </div>
            </LoadingSkeleton>
          )
        )}
      </div>
      <footer className={styles.footer}>
        {(error || action.message) && (
          <p
            id={`${id}-error`}
            className={styles.feedback}
            role={
              action.message === savedMessage && !error ? "status" : "alert"
            }
          >
            <UiText text={error || action.message} />
          </p>
        )}
        <div className={styles.actions}>
          <Button
            className="admin-button"
            disabled={action.busy}
            onClick={() => {
              setState(undefined);
              setError("");
              action.setMessage("");
              setReload((n) => n + 1);
            }}
          >
            <Icon name="refresh" />
            <UiText text="重新读取" />
          </Button>
          {state && !workspace && (
            <Button
              className="admin-button admin-button-primary"
              disabled={
                action.busy || text === (state.allowed_origins ?? []).join("\n")
              }
              onClick={save}
            >
              <Icon name="check" />
              <UiText text="保存跨域设置" />
            </Button>
          )}
        </div>
      </footer>
    </Modal>
  );
}

export function BrowserOriginsSection() {
  const admin = useAdminAccount().role === "admin";
  const [open, setOpen] = useState(false);
  if (!admin) return null;
  return (
    <SettingsSection
      id="settings-cors"
      title="跨域访问"
      description="管理可以访问后端 API 的浏览器来源。第三方 CDN 的字体跨域响应头需在对应 CDN 配置。"
    >
      <div>
        <Button className="admin-button" onClick={() => setOpen(true)}>
          <UiText text="管理可信来源" />
        </Button>
      </div>
      {open && <OriginsDialog onClose={() => setOpen(false)} />}
    </SettingsSection>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useAdminRequest } from "@/core/admin/account-context";
import { accountFailure, useAccountAction } from "@/core/accounts/use-action";
import {
  listLoginBans,
  releaseLoginBan,
  type LoginBanList,
  type LoginGuardPolicy,
} from "@/core/contracts/accounts";
import { UiText, useLocale } from "@/core/i18n/provider";
import { Button, TextField } from "../../components/ui/primitives";
import { SettingsSection, SettingsToggle } from "../settings/shared";

const limits = [
  { key: "max_failures", label: "失败次数上限", min: 2, max: 50 },
  { key: "window_minutes", label: "统计时段（分钟）", min: 1, max: 1440 },
  { key: "ban_minutes", label: "封禁时长（分钟）", min: 1, max: 10080 },
] as const;

export function validLoginGuard(policy: LoginGuardPolicy) {
  return limits.every(
    ({ key, min, max }) =>
      Number.isInteger(policy[key]) && policy[key] >= min && policy[key] <= max,
  );
}

export function LoginGuardSettings({
  value,
  onChange,
  saved,
}: {
  value: LoginGuardPolicy;
  onChange: (policy: LoginGuardPolicy) => void;
  saved: LoginGuardPolicy;
}) {
  return (
    <SettingsSection
      id="access-login-guard"
      title="登录防护"
      description="同一来源在统计时段内多次输错密码或二步验证码后，暂停该 IP 的新登录。"
    >
      <SettingsToggle
        label="启用登录失败封禁"
        hint="使用反向代理时，请先在「真实 IP 来源配置」中确认能够识别访客 IP。"
        value={value.enabled}
        onChange={(enabled) =>
          onChange({
            ...(enabled || validLoginGuard(value) ? value : saved),
            enabled,
          })
        }
      />
      {value.enabled && (
        <div className="account-form-grid">
          {limits.map(({ key, label, min, max }) => (
            <div key={key} className="admin-settings-field">
              <label htmlFor={key}>
                <UiText text={label} />
              </label>
              <TextField
                id={key}
                type="number"
                min={min}
                max={max}
                step={1}
                required
                value={value[key] || ""}
                onChange={(event) =>
                  onChange({ ...value, [key]: Number(event.target.value) })
                }
              />
            </div>
          ))}
        </div>
      )}
      {saved.enabled && <LoginBanListPanel />}
    </SettingsSection>
  );
}

function LoginBanListPanel() {
  const { baseUrl, csrfToken } = useAdminRequest();
  const { uiLocale } = useLocale();
  const { busy, run, message } = useAccountAction();
  const [result, setResult] = useState<{
    key: string;
    data?: LoginBanList;
    error?: string;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const requestKey = JSON.stringify([baseUrl, page, revision]);
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    void listLoginBans(baseUrl, { page }, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil(data.total / data.page_size));
        if (page > last) setPage(last);
        else setResult({ key: requestKey, data });
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setResult({ key: requestKey, error: accountFailure(failure) });
      });
    return () => controller.abort();
  }, [baseUrl, page, requestKey]);

  const bans = current?.data;
  const error = current?.error;

  function release(address: string) {
    void run(async (signal) => {
      await releaseLoginBan(baseUrl, { address }, csrfToken, { signal });
      if (!signal.aborted) setRevision((value) => value + 1);
    }, "已解除封禁。");
  }
  return (
    <div className="admin-settings-field">
      <div className="account-actions">
        <strong>
          <UiText text="当前封禁" />
        </strong>
        <Button
          className="admin-button"
          disabled={busy}
          onClick={() => setRevision((value) => value + 1)}
        >
          <UiText text="刷新" />
        </Button>
      </div>
      {error ? (
        <p role="alert">
          <UiText text={error} />
        </p>
      ) : !bans ? (
        <p role="status">
          <UiText text="正在读取…" />
        </p>
      ) : bans.total === 0 ? (
        <p>
          <UiText text="当前没有被封禁的 IP。" />
        </p>
      ) : (
        <>
          <ul className="access-invitations">
            {bans.items.map(({ address, expires_at }) => (
              <li key={address} className="account-actions">
                <code>{address}</code>
                <span>
                  <UiText text="到期时间" />{" "}
                  <time dateTime={expires_at}>
                    {new Date(expires_at).toLocaleString(uiLocale)}
                  </time>
                </span>
                <Button
                  className="admin-button"
                  disabled={busy}
                  onClick={() => release(address)}
                >
                  <UiText text="解除封禁" />
                </Button>
              </li>
            ))}
          </ul>
          {bans.total > bans.page_size && (
            <div className="account-actions">
              <Button
                className="admin-button"
                disabled={busy || page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <UiText text="上一页" />
              </Button>
              <span>
                {page} / {Math.ceil(bans.total / bans.page_size)}
              </span>
              <Button
                className="admin-button"
                disabled={busy || page * bans.page_size >= bans.total}
                onClick={() => setPage(page + 1)}
              >
                <UiText text="下一页" />
              </Button>
            </div>
          )}
        </>
      )}
      {message && (
        <p role="status">
          <UiText text={message} />
        </p>
      )}
    </div>
  );
}

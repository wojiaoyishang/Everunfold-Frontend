"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  NotificationEventView,
  NotificationRouteInput,
} from "@/core/contracts/notifications";
import { UiText, useT } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { TextField, TextLink } from "../../components/ui/primitives";
import { Select } from "../../components/ui/select";
import styles from "./notifications.module.css";

export function eventGroup(event: NotificationEventView) {
  if (event.plugin_id) return "插件事件";
  if (event.id.startsWith("security.")) return "账号安全";
  if (event.id.startsWith("account.")) return "用户通知";
  if (event.id.startsWith("comment.")) return "评论";
  return "通知事件";
}

export function fixedRecipient(event: NotificationEventView) {
  if (event.id === "comment.reply_published") return "原评论作者";
  return event.recipient_mode === "subject" ? "执行目标主体" : "管理员";
}

export function inheritedMailIdentity(event: NotificationEventView) {
  if (event.delivery_mode === "security_optional")
    return "沿用找回密码验证码的发信配置";
  if (event.delivery_mode === "security_required")
    return "继承访问与安全的发信配置";
  return "默认配置";
}

function eventAnchor(event: NotificationEventView) {
  return "notification-event-" + encodeURIComponent(event.id);
}

function subscribeHash(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

type Option = { value: string; label: string };

const headings = ["通知事件", "接收人", "通知平台", "发信配置", "状态"];
const join = (labels: string[]) => [...new Set(labels)].join("、") || "—";

function EventSummary({
  event,
  rules,
  platforms,
  mailProfiles,
  permissionLabels,
}: {
  event: NotificationEventView;
  rules: NotificationRouteInput[];
  platforms: Option[];
  mailProfiles: Option[];
  permissionLabels: Record<string, string>;
}) {
  const t = useT();
  const enabled = rules.filter((rule) => rule.enabled !== false).length;
  const status =
    event.delivery_mode === "security_required"
      ? "流程必需"
      : !rules.length
        ? "暂无规则"
        : !enabled
          ? "停用"
          : enabled < rules.length
            ? "部分启用"
            : "启用";
  const recipients = rules.map((r) => {
    if (event.recipient_mode && event.recipient_mode !== "configurable")
      return t(fixedRecipient(event));
    if (r.recipient_type === "permission")
      return t(permissionLabels[r.recipient_value] ?? r.recipient_value);
    if (r.recipient_type === "role")
      return t(r.recipient_value === "admin" ? "管理员" : "成员");
    return t(r.recipient_type === "subject" ? "执行目标主体" : "指定用户");
  });
  const channels = rules.map((r) =>
    t(platforms.find((p) => p.value === r.platform_id)?.label ?? r.platform_id),
  );
  const identities = rules
    .filter((r) => r.platform_id === "email")
    .map((r) => {
      if (!r.mail_profile_id) return t(inheritedMailIdentity(event));
      const profile = mailProfiles.find((p) => p.value === r.mail_profile_id);
      return profile
        ? t("指定 · {profile}", { profile: profile.label })
        : t("指定发信配置");
    });
  return (
    <tr>
      <th scope="row">
        <TextLink href={"#" + eventAnchor(event)}>
          <UiText text={event.title} />
        </TextLink>
        <small>
          <UiText text={eventGroup(event)} />
        </small>
      </th>
      {[join(recipients), join(channels), join(identities), t(status)].map(
        (value, i) => (
          <td key={headings[i + 1]} data-label={t(headings[i + 1])}>
            {value}
          </td>
        ),
      )}
    </tr>
  );
}
export function PolicyEventDirectory({
  events,
  routes,
  platforms,
  mailProfiles,
  permissionLabels,
  renderDetail,
}: {
  events: NotificationEventView[];
  routes: NotificationRouteInput[];
  platforms: Option[];
  mailProfiles: Option[];
  permissionLabels: Record<string, string>;
  renderDetail: (event: NotificationEventView) => ReactNode;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const hash = useSyncExternalStore(
    subscribeHash,
    () => location.hash.slice(1),
    () => "",
  );
  // Keep older shared links usable while new links retain periods and underscores in plugin event IDs.
  const current =
    events.find((event) => eventAnchor(event) === hash) ??
    events.find(
      (event) =>
        "notification-event-" + event.id.replace(/[^a-z0-9]+/gi, "-") === hash,
    );
  const detail = useRef<HTMLDivElement>(null);
  const last = useRef("");
  const directory = useRef<HTMLDivElement>(null);
  const anchor = current ? eventAnchor(current) : "";
  useEffect(() => {
    if (anchor) {
      last.current = anchor;
      detail.current?.focus();
    } else if (last.current) {
      const link = directory.current?.querySelector<HTMLElement>(
        'a[href="#' + last.current + '"]',
      );
      (link ?? directory.current)?.focus();
      last.current = "";
    }
  }, [anchor]);

  if (current)
    return (
      <div ref={detail} id={hash} className={styles.eventDetail} tabIndex={-1}>
        <TextLink className="admin-button" href="#notification-events">
          <Icon name="arrow-left" />
          <UiText text="返回事件列表" />
        </TextLink>
        {renderDetail(current)}
      </div>
    );

  const words = query
    .trim()
    .normalize("NFKC")
    .toLocaleLowerCase()
    .split(/\s+/u);
  const matches = events.filter((event) => {
    const category = eventGroup(event);
    const haystack = [
      t(event.title),
      t(event.description),
      t(category),
      event.id,
    ]
      .join(" ")
      .normalize("NFKC")
      .toLocaleLowerCase();
    return (
      (!group || group === category) &&
      words.every((word) => haystack.includes(word))
    );
  });
  return (
    <div
      ref={directory}
      id="notification-events"
      className={styles.eventDirectory}
      tabIndex={-1}
    >
      <div className={styles.eventFilters}>
        <label className={styles.toolbarField}>
          <UiText text="搜索事件" />
          <TextField
            type="search"
            value={query}
            placeholder={t("搜索名称、描述或事件 ID")}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className={styles.toolbarField}>
          <span>
            <UiText text="事件分类" />
          </span>
          <Select
            programOptions
            name="notification-event-group"
            label={t("事件分类")}
            value={group}
            options={[
              { value: "", label: "全部分类" },
              ...[...new Set(events.map(eventGroup))].map((label) => ({
                value: label,
                label,
              })),
            ]}
            onValueChange={setGroup}
          />
        </div>
      </div>
      {matches.length ? (
        <table className={styles.eventList}>
          <caption className="sr-only">
            <UiText text="通知策略" />
          </caption>
          <thead>
            <tr>
              {headings.map((label) => (
                <th scope="col" key={label}>
                  <UiText text={label} />
                </th>
              ))}
            </tr>
          </thead>
          {[
            { name: "认证流程必需", required: true },
            { name: "其他通知", required: false },
          ].map(({ name, required }) => {
            const events = matches.filter(
              (e) => (e.delivery_mode === "security_required") === required,
            );
            if (!events.length) return null;
            return (
              <tbody key={name}>
                <tr className={styles.eventGroup}>
                  <th scope="rowgroup" colSpan={headings.length}>
                    <UiText text={name} />
                  </th>
                </tr>
                {events.map((event) => (
                  <EventSummary
                    key={event.id}
                    event={event}
                    rules={routes.filter((r) => r.event_type === event.id)}
                    platforms={platforms}
                    mailProfiles={mailProfiles}
                    permissionLabels={permissionLabels}
                  />
                ))}
              </tbody>
            );
          })}
        </table>
      ) : (
        <p role="status" className={styles.emptyRoutes}>
          <UiText text="没有匹配的事件" />
        </p>
      )}
    </div>
  );
}

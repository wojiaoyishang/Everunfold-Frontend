"use client";

import type { NotificationPlatformView } from "@/core/contracts/notifications";
import { useNotificationState } from "@/core/notifications/use-notifications";
import { useMailSettings } from "@/core/settings/use-mail-settings";
import { UiText, useT } from "@/core/i18n/provider";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { Button } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { Icon } from "../../components/icon";
import { AdminPageHeading } from "../components/page-heading";
import { SettingsLayout } from "../settings/section-navigation";
import { UnsavedAccountChanges } from "../../account/unsaved";
import { MailProfilesPanel } from "./mail-profiles";
import styles from "./notifications.module.css";

const semantics = {
  idempotent: {
    label: "支持幂等投递",
    hint: "平台使用稳定投递 ID 去重。",
  },
  "retry-safe": {
    label: "可安全重试",
    hint: "明确失败后可以自动重试。",
  },
  "unknown-no-retry": {
    label: "结果未知不重试",
    hint: "网络结果不明确时保留人工核对。",
  },
};

function PlatformCard({
  platform,
  mailProfileCount,
}: {
  platform: NotificationPlatformView;
  mailProfileCount?: number;
}) {
  const t = useT();
  const state = semantics[platform.delivery_semantics];
  return (
    <article className={styles.platformCard}>
      <header>
        <div className={styles.platformIdentity}>
          <span className={styles.platformIcon}>
            <Icon
              name={
                platform.id === "email"
                  ? "mail"
                  : platform.kind === "bridge"
                    ? "activity"
                    : "bell"
              }
            />
          </span>
          <div>
            <strong>
              <UiText text={platform.title} />
            </strong>
            <small>{platform.id}</small>
          </div>
        </div>
        <span
          className={`admin-badge ${platform.available ? "admin-badge-success" : ""}`}
        >
          <Icon name={platform.available ? "check" : "cloud-off"} />
          <UiText text={platform.available ? "可用" : "未就绪"} />
        </span>
      </header>
      <p>
        <UiText
          text={
            platform.id === "email" && mailProfileCount !== undefined
              ? mailProfileCount
                ? `使用 ${mailProfileCount} 套发信配置，默认配置负责未指定的提醒。`
                : "尚未添加邮件发信配置。"
              : platform.description
          }
        />
      </p>
      <dl className={styles.metaList}>
        <div>
          <dt>
            <UiText text="接入类型" />
          </dt>
          <dd>
            <UiText
              text={
                platform.builtin
                  ? "内置平台"
                  : platform.kind === "bridge"
                    ? "消息总线"
                    : "插件平台"
              }
            />
          </dd>
        </div>
        <div>
          <dt>
            <UiText text="投递语义" />
          </dt>
          <dd>
            <UiText text={t(state.label)} />
          </dd>
        </div>
      </dl>
      <p>
        <UiText text={state.hint} />
      </p>
      <footer>
        <span className="admin-badge">
          {platform.kind === "bridge" ? "Bridge" : "Direct"}
        </span>
        {platform.id === "email" ? (
          <RouteLink
            href="/admin/notifications/platforms#mail-profiles"
            className="admin-button"
          >
            <Icon name="settings" />
            <UiText text="管理发信配置" />
          </RouteLink>
        ) : platform.builtin ? (
          <span className="admin-badge">
            <UiText text="无需额外配置" />
          </span>
        ) : (
          <RouteLink href="/admin/settings/plugins" className="admin-button">
            <Icon name="puzzle" />
            <UiText text="查看插件" />
          </RouteLink>
        )}
      </footer>
    </article>
  );
}

export function NotificationPlatformsPage() {
  const editor = useNotificationState(),
    mailEditor = useMailSettings();
  return (
    <SettingsLayout>
      <UnsavedAccountChanges dirty={mailEditor.dirty} busy={mailEditor.busy} />
      <AdminPageHeading
        title="通知平台"
        description="管理投递渠道与多套邮件发信身份；提醒规则可以选择具体配置，未指定时使用默认配置。"
        action={
          <Button
            className="admin-button"
            disabled={editor.loading || mailEditor.loading}
            onClick={() => {
              void editor.reload();
              void mailEditor.reload();
            }}
          >
            <Icon name="refresh" busy={editor.loading || mailEditor.loading} />
            <UiText text="刷新状态" />
          </Button>
        }
      />
      {editor.loading && !editor.state ? (
        <LoadingSkeleton
          label="正在检查通知平台…"
          variant="list"
          className={styles.platformGrid}
        >
          {[0, 1].map((card) => (
            <article className={styles.platformCard} key={card}>
              <header>
                <div className={styles.platformIdentity}>
                  <SkeletonShape kind="block" className={styles.platformIcon} />
                  <div>
                    <SkeletonShape kind="line" style={{ inlineSize: "5em" }} />
                    <SkeletonShape
                      kind="line"
                      style={{ inlineSize: "3em", marginBlockStart: ".4em" }}
                    />
                  </div>
                </div>
                <SkeletonShape
                  kind="block"
                  style={{ inlineSize: "3em", blockSize: "1.5em" }}
                />
              </header>
              <SkeletonShape kind="line" style={{ inlineSize: "85%" }} />
              <dl className={styles.metaList}>
                {["接入类型", "投递语义"].map((label) => (
                  <div key={label}>
                    <dt>
                      <UiText text={label} />
                    </dt>
                    <dd>
                      <SkeletonShape
                        kind="line"
                        style={{ inlineSize: "6em" }}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
              <SkeletonShape kind="line" style={{ inlineSize: "65%" }} />
              <footer>
                <SkeletonShape kind="line" style={{ inlineSize: "4em" }} />
                <SkeletonShape kind="control" style={{ inlineSize: "7em" }} />
              </footer>
            </article>
          ))}
        </LoadingSkeleton>
      ) : editor.error && !editor.state ? (
        <div className={styles.message} data-error="true" role="alert">
          <Icon name="cloud-off" />
          <UiText text={editor.error} />
        </div>
      ) : editor.state ? (
        <>
          <div className={styles.platformGrid}>
            {editor.state.platforms.map((platform) => (
              <PlatformCard
                key={platform.id}
                platform={platform}
                mailProfileCount={
                  platform.id === "email"
                    ? mailEditor.saved?.profiles.length
                    : undefined
                }
              />
            ))}
          </div>
          <MailProfilesPanel editor={mailEditor} />
        </>
      ) : null}
    </SettingsLayout>
  );
}

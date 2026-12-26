"use client";
import { adminDateTime } from "@/core/date-time";
import { UiText, useT } from "@/core/i18n/provider";

import type {
  ContentTypeDefinition,
  DraftListItem,
  PublicationReceipt,
} from "@/core/contracts/content-admin";
import { resourceUrl } from "@/core/content/urls";
import { ActionPopover } from "../../components/ui/action-popover";
import { Checkbox } from "../../components/ui/checkbox";
import { Button } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { Icon } from "../../components/icon";
import { MediaPreview } from "../media/media-preview";
import styles from "./draft-list.module.css";
import { TranslationMenu, TranslationOptions } from "./translation-menu";
import { useAdminAccount } from "@/core/admin/account-context";
import { canEditDraft } from "@/core/accounts/permissions";
import { ReceiptLabel } from "./publication-status";

function Terms({ label, values }: { label: string; values: string[] }) {
  return (
    <div role="cell" className={styles.terms} title={values.join("、")}>
      <span aria-label={values.length ? undefined : label}>
        {values.join("、") || "—"}
      </span>
    </div>
  );
}

export function DraftListRow({
  receipt,
  receiptLoading,
  item,
  type,
  trash,
  disabled,
  onAction,
  onQuick,
  selected,
  selecting,
  onSelect,
}: {
  item: DraftListItem;
  receipt?: PublicationReceipt;
  receiptLoading?: boolean;
  type: ContentTypeDefinition;
  trash: boolean;
  disabled: boolean;
  onAction: () => void;
  onQuick: (trigger: HTMLElement | null) => void;
  selected: boolean;
  selecting: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const icon = type.icon === "leaf" ? "leaf" : "book";
  const editable = canEditDraft(useAdminAccount(), item);
  const destination = `/admin/content/${type.id}/${item.id}/${editable ? "edit" : "preview"}`;
  const isNote = type.id === "shuoshuo";
  const cover = resourceUrl(item.cover_url);
  const preview = item.preview.slice(0, 120);
  const title =
    (isNote ? preview || item.title : item.title || preview) || t("未命名说说");
  const publicPath =
    !trash && item.published_revision ? item.public_path : undefined;
  const translationOptions = {
    type: type.id,
    current: item.id,
    original: item.id,
    readOnly: !editable,
    publicLinks: true,
  };
  const labels = {
    public: t("在前台打开"),
    quick: t("快速编辑"),
    delete: t("移至回收站"),
    restore: t("恢复草稿"),
  };
  const date =
    item.scheduled_for ??
    (item.published_revision
      ? (item.published_at ?? item.updated_at)
      : item.updated_at);
  const status = trash
    ? item.status === "trash"
      ? "已回收"
      : "有回收的译文"
    : item.scheduled_for
      ? item.published_revision
        ? "已发布 · 待定时更新"
        : "待定时发布"
      : item.schedule_error
        ? "定时发布失败"
        : item.published_revision
          ? "已发布"
          : "草稿";
  return (
    <article
      role="row"
      className={styles.row}
      data-note={isNote || undefined}
      data-selected={selected || undefined}
      data-selecting={selecting || undefined}
    >
      <div role="rowheader" className={styles.titleCell}>
        {editable && (
          <label className={styles.rowCheckbox}>
            <Checkbox
              aria-label={`${t("选择")} ${title}`}
              checked={selected}
              disabled={disabled}
              onChange={onSelect}
            />
          </label>
        )}
        <span
          className={styles.cover}
          aria-hidden="true"
          data-placeholder={!cover || undefined}
        >
          {cover ? (
            <MediaPreview
              key={cover}
              url={cover}
              kind="image"
              label=""
              fallback={<Icon name={icon} />}
            />
          ) : (
            <Icon name={icon} />
          )}
        </span>
        <div className={styles.titleText}>
          <div className={styles.titleLine}>
            <RouteLink className={styles.title} href={destination} showPending>
              {title}
            </RouteLink>
            {publicPath ? (
              <RouteLink
                className={styles.publicLink}
                href={publicPath}
                target="_blank"
                rel="noopener noreferrer"
                title={labels.public}
                aria-label={`${labels.public} ${title}`}
              >
                <Icon name="external" />
              </RouteLink>
            ) : null}
            {item.pinned && (
              <span className={styles.badge}>
                <UiText text="置顶" />
              </span>
            )}
            {item.is_demo && (
              <span className={styles.badge}>
                <UiText text="示例" />
              </span>
            )}
            {item.translations?.length ? (
              <span className={styles.desktopTranslation}>
                <TranslationMenu
                  members={item.translations}
                  {...translationOptions}
                  disabled={disabled}
                />
              </span>
            ) : null}
          </div>
          {!isNote && (
            <p className={styles.excerpt}>
              {item.excerpt ||
                (item.title ? item.preview : "") ||
                (type.supports_excerpt ? (
                  <UiText text="还没有填写摘要" />
                ) : (
                  <UiText text="记录此刻" />
                ))}
            </p>
          )}
          {item.published_revision &&
            item.published_revision < item.revision && (
              <small className={styles.unpublished}>
                <UiText text="有未发布修改" />
              </small>
            )}
        </div>
      </div>
      <div role="cell" className={styles.author}>
        {item.author}
      </div>
      <Terms label="分类" values={item.categories ?? []} />
      <Terms label="标签" values={item.tags ?? []} />
      <div
        role="cell"
        className={styles.comments}
        title="已审核通过的评论"
        aria-label={`${item.comment_count ?? 0} 条已审核评论`}
      >
        <Icon name="comment" />
        <span>{item.comment_count ?? 0}</span>
      </div>
      <div role="cell" className={styles.date}>
        <span
          className={styles.status}
          data-tone={
            trash
              ? undefined
              : item.scheduled_for
                ? "warning"
                : item.schedule_error
                  ? "danger"
                  : item.published_revision
                    ? "positive"
                    : undefined
          }
        >
          <UiText text={status} />
        </span>
        {!trash &&
          item.published_revision &&
          (isNote || type.id === "article") && (
            <ReceiptLabel receipt={receipt} loading={Boolean(receiptLoading)} />
          )}
        <time dateTime={date} title={adminDateTime(date)}>
          <span className={styles.fullDate}>{adminDateTime(date)}</span>
          <span className={styles.shortDate}>
            {adminDateTime(date, { dateOnly: !item.scheduled_for })}
          </span>
        </time>
      </div>
      <div role="cell" className={styles.actions}>
        {!trash && (
          <RouteLink
            className={`admin-button ${styles.primaryAction}`}
            href={destination}
            showPending
          >
            <Icon name={editable ? "edit" : "eye"} />
            <UiText text={editable ? "编辑" : "查看"} />
          </RouteLink>
        )}
        {editable && !trash && (
          <Button
            className={`admin-icon-button ${styles.desktopAction}`}
            title={labels.quick}
            aria-label={`${labels.quick} ${title}`}
            disabled={disabled}
            onClick={(event) => onQuick(event.currentTarget)}
          >
            <Icon name="settings" />
          </Button>
        )}
        {editable && (
          <Button
            className={`admin-icon-button ${styles.desktopAction}`}
            disabled={disabled}
            title={trash ? labels.restore : labels.delete}
            aria-label={`${trash ? labels.restore : labels.delete} ${title}`}
            onClick={onAction}
          >
            <Icon name={trash ? "undo" : "trash"} />
          </Button>
        )}
        <div className={styles.more}>
          <ActionPopover
            label={`${t("更多操作")} ${title}`}
            className="admin-icon-button"
            panelWidth={300}
            panelClassName={styles.morePanel}
            triggerContent={<Icon name="more" />}
          >
            {(close) => (
              <>
                <dl className={styles.moreDetails}>
                  <dt>
                    <UiText text="作者" />
                  </dt>
                  <dd>{item.author || "—"}</dd>
                  <dt>
                    <UiText text="分类" />
                  </dt>
                  <dd>{item.categories?.join("、") || "—"}</dd>
                  <dt>
                    <UiText text="标签" />
                  </dt>
                  <dd>{item.tags?.join("、") || "—"}</dd>
                  <dt>
                    <UiText text="评论" />
                  </dt>
                  <dd>{item.comment_count ?? 0}</dd>
                </dl>
                {publicPath && (
                  <RouteLink
                    href={publicPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={close}
                    className={styles.moreAction}
                  >
                    <Icon name="external" />
                    {labels.public}
                  </RouteLink>
                )}
                {editable && !trash && (
                  <Button
                    className={styles.moreAction}
                    disabled={disabled}
                    onClick={() => {
                      close();
                      onQuick(document.activeElement as HTMLElement | null);
                    }}
                  >
                    <Icon name="settings" />
                    {labels.quick}
                  </Button>
                )}
                {item.translations?.length ? (
                  <TranslationOptions
                    members={item.translations}
                    {...translationOptions}
                    readOnly={!editable || disabled}
                    close={close}
                  />
                ) : null}
                {editable && (
                  <Button
                    className={styles.moreAction}
                    data-danger={!trash || undefined}
                    disabled={disabled}
                    onClick={() => {
                      close();
                      onAction();
                    }}
                  >
                    <Icon name={trash ? "undo" : "trash"} />
                    {trash ? labels.restore : labels.delete}
                  </Button>
                )}
              </>
            )}
          </ActionPopover>
        </div>
      </div>
    </article>
  );
}

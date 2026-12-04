"use client";
import { adminDateTime } from "@/core/date-time";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import { UiText } from "@/core/i18n/provider";

import { useRef, useState } from "react";
import { useMediaAttachment } from "@/core/media/media-attachment";
import { formatBytes } from "@/core/media/image-editor";
import type {
  FontAsset,
  MediaDetails,
  MediaItem,
} from "@/core/contracts/settings";
import {
  Button,
  TextArea,
  TextField,
  TextLink,
} from "../../components/ui/primitives";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Modal } from "../../components/ui/modal";
import { Icon } from "../../components/icon";
import { attachmentPreviewFont } from "@/core/fonts/media";
import { UploadedFontSample } from "../fonts/preview-feedback";
import { MediaPreview } from "./media-preview";
import { MediaRemovalControls } from "./media-removal";
import { MediaImageEditor } from "./image-editor";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
export function MediaDetailsDialog({
  item,
  font,
  previous,
  next,
  onClose,
  onNavigate,
  onChanged,
  onRemoved,
}: {
  item: MediaItem;
  font?: FontAsset;
  previous?: MediaItem;
  next?: MediaItem;
  onClose: () => void;
  onRemoved: () => void;
  onNavigate: (item: MediaItem) => void;
  onChanged: (item: MediaDetails, created: boolean) => void;
}) {
  const attachment = useMediaAttachment(item.id);
  const user = useAdminAccount();
  const editable = can(user, "media:write"),
    removable = can(user, "media:delete");
  const { detail, draft, loading, error, notice } = attachment;
  const [removing, setRemoving] = useState(false);
  const busy = attachment.busy || removing;
  const [editing, setEditing] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const attempt = (action: () => void) => {
    if (busy) return;
    if (attachment.dirty || editDirty) {
      pending.current = action;
      setConfirm(true);
    } else action();
  };
  const info = detail ?? item;
  const specimen =
    !info.deleted && font?.id === info.id ? font : attachmentPreviewFont(info);
  return (
    <Modal
      title={editing ? "编辑图片" : "附件详情"}
      className="admin-media-modal"
      closeLabel="关闭附件详情"
      onClose={() => attempt(onClose)}
    >
      <ConfirmDialog
        open={confirm}
        title="放弃尚未保存的修改？"
        description="这些修改还没有保存，离开后将不会保留。"
        icon="undo"
        intent="danger"
        confirmLabel="放弃修改"
        cancelLabel="继续编辑"
        onCancel={() => {
          setConfirm(false);
          pending.current = null;
        }}
        onConfirm={() => true}
        onConfirmed={() => {
          setConfirm(false);
          setEditDirty(false);
          pending.current?.();
          pending.current = null;
        }}
      />
      {error && (
        <div className="admin-media-message" role="alert">
          {error}
          {!editing && (
            <Button
              className="admin-button"
              disabled={busy || loading}
              onClick={() => attempt(attachment.reload)}
            >
              <UiText text="重新读取" />
            </Button>
          )}
        </div>
      )}
      {editing && detail ? (
        <MediaImageEditor
          detail={detail}
          busy={busy}
          onDirty={setEditDirty}
          onBack={() =>
            attempt(() => {
              setEditing(false);
              setEditDirty(false);
            })
          }
          onSave={async (recipe) => {
            const result = await attachment.edit(recipe);
            if (result) {
              setEditDirty(false);
              onChanged(result, true);
            }
          }}
        />
      ) : (
        <>
          <div className="admin-media-dialog-navigation">
            <span>{info.title || info.label}</span>
            <div>
              <Button
                className="admin-icon-button"
                aria-label="上一附件"
                disabled={!previous || busy}
                onClick={() => previous && attempt(() => onNavigate(previous))}
              >
                <Icon name="chevron-left" />
              </Button>
              <Button
                className="admin-icon-button"
                aria-label="下一附件"
                disabled={!next || busy}
                onClick={() => next && attempt(() => onNavigate(next))}
              >
                <Icon name="chevron" />
              </Button>
            </div>
          </div>
          <div className="admin-media-detail-layout" aria-busy={loading}>
            <section
              className="admin-media-detail-visual"
              aria-label="附件预览"
            >
              <div className="admin-media-detail-stage">
                {specimen ? (
                  <UploadedFontSample
                    font={specimen}
                    sample={
                      "山川与日常，记录在这里。\nThe quick brown fox jumps over the lazy dog.\n0123456789"
                    }
                  />
                ) : (
                  <MediaPreview
                    url={info.url}
                    kind={info.kind}
                    label={info.title || info.label}
                    playable
                    deleted={info.deleted}
                  />
                )}
              </div>
              <div className="admin-media-preview-actions">
                {detail?.editable && (
                  <Button
                    className="admin-button"
                    disabled={busy || attachment.dirty || !editable}
                    title={attachment.dirty ? "请先保存资料" : "编辑图片"}
                    onClick={() => setEditing(true)}
                  >
                    <Icon name="crop" />
                    <UiText text="编辑图片" />
                  </Button>
                )}
                {!info.deleted && (
                  <TextLink
                    className="admin-button"
                    href={info.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="external" />
                    {info.kind === "file" ? (
                      <UiText text="下载文件" />
                    ) : (
                      <UiText text="查看原文件" />
                    )}
                  </TextLink>
                )}
              </div>
              {detail?.source_id && (
                <p className="admin-media-source">
                  <Icon name="copy" />
                  <UiText text="由原图编辑生成，原文件已保留。" />
                </p>
              )}
            </section>
            <section className="admin-media-detail-info" aria-label="附件资料">
              <div className="admin-media-file-heading">
                <span className="admin-badge">
                  {info.kind === "video" ? (
                    <UiText text="视频" />
                  ) : info.kind === "image" ? (
                    <UiText text="图片" />
                  ) : (
                    <UiText text="文件" />
                  )}
                </span>
                <strong>{info.label}</strong>
              </div>
              <dl className="admin-media-facts">
                <div>
                  <dt>
                    <UiText text="文件类型" />
                  </dt>
                  <dd>{info.mime}</dd>
                </div>
                <div>
                  <dt>
                    <UiText text="文件大小" />
                  </dt>
                  <dd>{formatBytes(info.size)}</dd>
                </div>
                {detail?.width && detail.height && (
                  <div>
                    <dt>
                      <UiText text="尺寸" />
                    </dt>
                    <dd>
                      {detail.width} × {detail.height} px
                    </dd>
                  </div>
                )}
                <div>
                  <dt>
                    <UiText text="上传时间" />
                  </dt>
                  <dd>{adminDateTime(info.created_at, { dateOnly: true })}</dd>
                </div>
                {detail && (
                  <div>
                    <dt>
                      <UiText text="上传者" />
                    </dt>
                    <dd>{detail.uploader}</dd>
                  </div>
                )}
              </dl>
              {loading ? (
                <AdminLoadingState label="正在读取附件资料…" />
              ) : (
                draft && (
                  <div className="admin-media-metadata-fields">
                    <label className="admin-media-label">
                      <UiText text="标题" />
                      <TextField
                        value={draft.title ?? ""}
                        maxLength={160}
                        disabled={busy || info.deleted || !editable}
                        placeholder={info.label}
                        onChange={(event) =>
                          attachment.setDraft({
                            ...draft,
                            title: event.target.value,
                          })
                        }
                      />
                    </label>
                    {info.kind === "image" && (
                      <label className="admin-media-label">
                        <UiText text="替代文本" />
                        <TextField
                          aria-label="替代文本"
                          value={draft.alt_text ?? ""}
                          maxLength={1000}
                          disabled={busy || info.deleted || !editable}
                          onChange={(event) =>
                            attachment.setDraft({
                              ...draft,
                              alt_text: event.target.value,
                            })
                          }
                        />
                        <small>
                          <UiText text="描述图片内容，帮助读屏用户理解；装饰图片可留空。" />
                        </small>
                      </label>
                    )}
                    <label className="admin-media-label">
                      {info.kind === "image" ? (
                        <UiText text="图片说明" />
                      ) : (
                        <UiText text="说明" />
                      )}
                      <TextArea
                        rows={2}
                        value={draft.caption ?? ""}
                        maxLength={2000}
                        disabled={busy || info.deleted || !editable}
                        onChange={(event) =>
                          attachment.setDraft({
                            ...draft,
                            caption: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="admin-media-label">
                      <UiText text="描述" />
                      <TextArea
                        rows={3}
                        value={draft.description ?? ""}
                        maxLength={10000}
                        disabled={busy || info.deleted || !editable}
                        onChange={(event) =>
                          attachment.setDraft({
                            ...draft,
                            description: event.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                )
              )}
              <label className="admin-media-label admin-media-url">
                <UiText text="文件地址" />
                <div>
                  <TextField
                    readOnly
                    value={info.url}
                    aria-label="附件文件地址"
                  />
                  <Button
                    className="admin-icon-button"
                    aria-label="复制文件地址"
                    title="复制地址"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(info.url);
                        setCopyStatus("地址已复制");
                      } catch {
                        setCopyStatus("复制失败，请从输入框手动复制");
                      }
                    }}
                  >
                    <Icon name="copy" />
                  </Button>
                </div>
              </label>
              <span className="admin-media-copy-status" role="status">
                {copyStatus}
              </span>
            </section>
          </div>
          <div className="admin-media-dialog-footer">
            {detail && removable && (
              <MediaRemovalControls
                detail={detail}
                disabled={attachment.busy || attachment.dirty}
                onComplete={onRemoved}
                onBusy={setRemoving}
              />
            )}
            <div className="admin-media-dialog-save">
              <span role="status">
                {attachment.busy ? (
                  <UiText text="正在保存…" />
                ) : attachment.dirty ? (
                  <UiText text="有未保存的修改" />
                ) : (
                  notice ||
                  (info.deleted ? <UiText text="此文件已放入回收站" /> : "")
                )}
              </span>
              <Button
                className="admin-button admin-button-primary"
                disabled={
                  busy ||
                  loading ||
                  !attachment.dirty ||
                  info.deleted ||
                  !editable
                }
                onClick={async () => {
                  const result = await attachment.save();
                  if (result) onChanged(result, false);
                }}
              >
                <Icon name="check" />
                <UiText text="保存资料" />
              </Button>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}

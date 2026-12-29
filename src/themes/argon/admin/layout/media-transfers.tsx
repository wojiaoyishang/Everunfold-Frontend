"use client";
import {
  useContext,
  useId,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { useAdminRequest, useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { useNodeSwitchGuard } from "@/core/admin/node-switch-guard";
import {
  createMediaQueue,
  MediaQueueContext,
  type MediaQueue,
} from "@/core/media/media-library";
import { watchMediaTransfers } from "@/core/media/transfer-session";
import { useToast } from "../../components/ui/toast/toast-provider";
import {
  uploadStages,
  uploadInProgress,
  uploadProgressPercent,
  currentUploadStep,
} from "@/core/media/upload-queue";
import { useUploadEntries } from "@/core/media/use-upload-entries";
import { useT, UiText } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Modal } from "../../components/ui/modal";
import { Button } from "../../components/ui/primitives";
import { formatBytes } from "@/core/media/image-editor";
import { UploadProgress } from "../../components/ui/upload-progress";
import { UploadQueueView } from "../../components/ui/upload-queue";
import styles from "./media-transfers.module.css";

export function MediaTransfers({ children }: { children: ReactNode }) {
  const { baseUrl, csrfToken } = useAdminRequest();
  const account = useAdminAccount();
  if (!can(account, "media:upload")) return children;
  const scope = JSON.stringify([baseUrl, account.id]);
  return (
    <QueueOwner key={scope} baseUrl={baseUrl} csrf={csrfToken} scope={scope}>
      {children}
    </QueueOwner>
  );
}

function QueueOwner({
  baseUrl,
  csrf,
  scope,
  children,
}: {
  baseUrl: string;
  csrf: string;
  scope: string;
  children: ReactNode;
}) {
  const [{ queue, updateToken }] = useState(() => {
    let token = csrf;
    return {
      queue: createMediaQueue(baseUrl, () => token),
      updateToken: (next: string) => {
        token = next;
      },
    };
  });
  useLayoutEffect(() => {
    updateToken(csrf);
  }, [csrf, updateToken]);
  useEffect(() => {
    queue.start();
    const stop = watchMediaTransfers(queue, scope);
    return () => {
      stop();
      queue.dispose();
    };
  }, [queue, scope]);
  return (
    <MediaQueueContext value={queue}>
      <TransferGuard queue={queue} />
      <UploadToast queue={queue} />
      {children}
    </MediaQueueContext>
  );
}

function UploadToast({ queue }: { queue: MediaQueue }) {
  const toast = useToast(),
    t = useT();
  const items = useUploadEntries(queue, undefined, false);
  const seen = useRef(new Set<string>());
  const previous = useRef("");
  const hidden = useRef(false);
  useEffect(() => {
    const id = "media-library-upload";
    if (!items.length) {
      seen.current.clear();
      previous.current = "";
      toast.remove(id);
      return;
    }
    const active = items.filter((item) => uploadInProgress(item.state));
    if (items.some((item) => !seen.current.has(item.id)))
      hidden.current = false;
    seen.current = new Set(items.map((item) => item.id));
    if (hidden.current) return;
    const issue = items.filter(
      (item) =>
        !uploadInProgress(item.state) &&
        (item.state !== "done" ||
          uploadStages(item).some((s) => s.status === "warning")),
    );
    const signature = JSON.stringify(
      items.map(({ id, state, steps, percent, error, workflowMessage }) => [
        id,
        state,
        steps,
        percent,
        error,
        workflowMessage,
      ]),
    );
    if (signature === previous.current) return;
    previous.current = signature;
    const current = active[0] ?? issue[0] ?? items[items.length - 1];
    const title = t(
      active.length
        ? "正在上传文件"
        : issue.length
          ? "部分上传需要处理"
          : "上传完成",
    );
    toast.show({
      id,
      title,
      category: "media-upload",
      placement: "top-center",
      description:
        items.length === 1
          ? current.name
          : t("已完成") +
            " " +
            (items.length - active.length - issue.length) +
            " / " +
            items.length +
            " · " +
            current.name,
      tone: active.length ? "loading" : issue.length ? "info" : "success",
      progress: active.length
        ? items.reduce((sum, item) => sum + uploadProgressPercent(item), 0) /
          items.length
        : undefined,
      expandable: true,
      details: items.map((item) => (
        <TransferRow key={item.id} item={item} queue={queue} />
      )),
      duration: active.length || issue.length ? 0 : 4000,
      onDismiss: () => {
        hidden.current = true;
      },
    });
  }, [items, queue, t, toast]);
  useEffect(
    () => () => {
      toast.remove("media-library-upload");
      previous.current = "";
    },
    [toast],
  );
  return null;
}
type TransferItem = ReturnType<MediaQueue["snapshot"]>[number];

function TransferThumbnail({
  item,
  queue,
}: {
  item: TransferItem;
  queue: MediaQueue;
}) {
  const image = useRef<HTMLImageElement>(null);
  const file = queue.previewFile(item.id);
  const url = item.result?.kind === "image" ? item.result.url : "";
  useEffect(() => {
    const element = image.current;
    if (!element) return;
    const local = file?.type.startsWith("image/")
      ? URL.createObjectURL(file)
      : undefined;
    const source =
      local ?? (/^https?:\/\//i.test(url) || /^\/(?!\/)/.test(url) ? url : "");
    element.hidden = true;
    if (source) element.src = source;
    return () => {
      element.removeAttribute("src");
      if (local) URL.revokeObjectURL(local);
    };
  }, [file, url]);
  return (
    <span className={styles.thumb}>
      <Icon name="image" />
      {/* eslint-disable-next-line @next/next/no-img-element -- Local upload preview, released on unmount. */}
      <img
        ref={image}
        hidden
        loading="lazy"
        alt=""
        onLoad={(e) => {
          e.currentTarget.hidden = false;
        }}
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
    </span>
  );
}

function TransferRow({
  item,
  queue,
}: {
  item: TransferItem;
  queue: MediaQueue;
}) {
  const t = useT(),
    id = useId();
  const [open, setOpen] = useState(false);
  const active = uploadInProgress(item.state);
  const stages = uploadStages(item);
  const warning = stages.some((stage) => stage.status === "warning");
  const stopWaiting = item.transferred || item.state === "confirming";
  const status =
    item.state === "done"
      ? warning
        ? "上传完成，部分步骤失败"
        : "已完成"
      : item.state === "queued"
        ? "等待上传"
        : item.state === "confirming"
          ? "等待服务器确认"
          : item.state === "saving"
            ? currentUploadStep(item.steps)?.label || "正在保存"
            : item.state === "cancelled"
              ? stopWaiting
                ? "已停止等待，可继续查询"
                : "已停止，可重试"
              : item.state === "unconfirmed"
                ? "暂时无法确认上传结果"
                : item.state === "failed"
                  ? "失败"
                  : "正在上传";
  const summary = item.error || item.workflowMessage;
  return (
    <div className={styles.row}>
      <Button
        className={styles.file}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <TransferThumbnail item={item} queue={queue} />
        <span className={styles.filename}>
          <bdi title={item.name}>{item.name}</bdi>
          <small>{formatBytes(item.size)}</small>
        </span>
        <span
          className={styles.status}
          data-state={warning ? "warning" : item.state}
        >
          {item.state === "uploading" && item.percent !== null
            ? item.percent + "%"
            : t(status)}
        </span>
        <Icon name="chevron-down" />
      </Button>
      <div
        id={id}
        className={styles.stages}
        inert={!open}
        aria-hidden={!open}
        data-open={open}
      >
        <div>
          <div className={styles.inside}>
            {summary && summary !== status && <div>{t(summary)}</div>}
            <UploadProgress
              name={item.name}
              stages={stages}
              summary={summary}
              percent={active ? item.percent : undefined}
            />
            {active ? (
              <Button
                className="admin-upload-text-button"
                onClick={() => queue.cancel(item.id)}
              >
                {t(stopWaiting ? "停止等待" : "停止上传")}
              </Button>
            ) : (
              item.retryable && (
                <Button
                  className="admin-upload-text-button"
                  onClick={() => queue.retry(item.id)}
                >
                  {t("重试")}
                </Button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
function TransferGuard({ queue }: { queue: MediaQueue }) {
  const items = useUploadEntries(queue, undefined, false);
  const sending = items.some(
    (item) =>
      uploadInProgress(item.state) &&
      !item.transferred &&
      item.state !== "confirming",
  );
  useNodeSwitchGuard(false, sending);
  useEffect(() => {
    if (!sending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);
  return null;
}

export function TransferButton() {
  const queue = useContext(MediaQueueContext);
  return queue && <TransferSummary queue={queue} />;
}
function TransferSummary({ queue }: { queue: MediaQueue }) {
  const items = useUploadEntries(queue, undefined, false);
  const [open, setOpen] = useState(false);
  const t = useT();
  const pending = items.filter((item) => uploadInProgress(item.state)).length;
  const attention = items.some(
    (item) =>
      !uploadInProgress(item.state) &&
      (item.state !== "done" ||
        item.steps?.some((step) => step.status === "warning")),
  );
  const label = pending
    ? t("上传中，还剩 {count} 个文件", { count: pending })
    : t(attention ? "部分上传需要处理" : "上传完成");
  if (!items.length && !open) return null;
  return (
    <>
      <Button
        className={"admin-icon-button " + styles.trigger}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon
          name={pending ? "upload" : attention ? "warning" : "cloud-check"}
        />
        {pending > 0 && <span>{pending > 99 ? "99+" : pending}</span>}
      </Button>
      {open && (
        <Modal
          title="上传任务"
          closeLabel="关闭上传任务"
          className={styles.dialog}
          onClose={() => setOpen(false)}
        >
          {items.length ? (
            <UploadQueueView items={items} queue={queue} />
          ) : (
            <p>
              <UiText text="暂无上传任务" />
            </p>
          )}
          {Boolean(pending) && (
            <p className={styles.hint}>
              <UiText text="关闭此窗口可继续上传，传输完成前请保持网页打开。" />
            </p>
          )}
        </Modal>
      )}
    </>
  );
}

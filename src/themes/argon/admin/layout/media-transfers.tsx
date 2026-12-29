"use client";
import {
  useContext,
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
import { uploadStages, uploadInProgress } from "@/core/media/upload-queue";
import { useUploadEntries } from "@/core/media/use-upload-entries";
import { useT, UiText } from "@/core/i18n/provider";
import { Icon } from "../../components/icon";
import { Modal } from "../../components/ui/modal";
import { Button } from "../../components/ui/primitives";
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
        ? items.length === 1
          ? current.percent
          : null
        : undefined,
      expandable: true,
      details: <UploadQueueView items={items} queue={queue} />,
      duration: active.length || issue.length ? 0 : 3000,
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

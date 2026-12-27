"use client";

import { useState } from "react";
import { useT } from "@/core/i18n/provider";
import { formatBytes } from "@/core/media/image-editor";
import type { LocalNode, PageCacheAction } from "@/core/nodes/local";
import { nodeError, updateLocalPageCache } from "@/core/nodes/use-console";
import { Button } from "@/themes/argon/components/ui/primitives";
import { ConfirmDialog } from "@/themes/argon/components/ui/confirm-dialog";
import styles from "./console.module.css";

export function PageCachePanel({
  node,
  unlocked,
  onChanged,
}: {
  node: LocalNode;
  unlocked: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<PageCacheAction>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const cache = node.pageCache;
  const lookups = cache ? cache.hits + cache.misses : 0;
  async function apply(operation: PageCacheAction) {
    if (pending) return false;
    setPending(operation);
    setError("");
    setNotice("");
    try {
      await updateLocalPageCache(operation, node.revision);
      await onChanged();
      if (operation === "clear") setNotice("已清空本节点的页面缓存。");
      return true;
    } catch (cause) {
      setError(nodeError(cause));
      return false;
    } finally {
      setPending(undefined);
    }
  }
  return (
    <section className={styles.panel} aria-labelledby="page-cache-heading">
      <div className={styles.toolbar}>
        <div className={styles.actions}>
          <h2 id="page-cache-heading">{t("匿名页面缓存")}</h2>
          {cache && (
            <span data-tone={cache.enabled ? "positive" : undefined}>
              {t(cache.enabled ? "已启用" : "已停用")}
            </span>
          )}
        </div>
        {cache && unlocked && (
          <div className={styles.actions}>
            <Button
              className="admin-button"
              aria-disabled={!!pending}
              aria-busy={pending === "disable" || pending === "enable"}
              onClick={() => void apply(cache.enabled ? "disable" : "enable")}
            >
              {pending && pending !== "clear"
                ? t("正在处理…")
                : t(cache.enabled ? "停用页面缓存" : "启用页面缓存")}
            </Button>
            <Button
              className="admin-button"
              disabled={!!pending}
              onClick={() => {
                setError("");
                setNotice("");
                setConfirming(true);
              }}
            >
              {t("清空页面缓存")}
            </Button>
          </div>
        )}
      </div>
      {cache ? (
        <>
          <p className={styles.muted}>
            {t("统计仅反映本次响应的进程。慢请求指耗时达到 1 秒的请求。")}
          </p>
          <dl className={styles.health}>
            {[
              ["缓存页数", cache.entries],
              ["内存占用", formatBytes(cache.bytes)],
              [
                "命中率",
                lookups ? `${((cache.hits / lookups) * 100).toFixed(1)}%` : "—",
              ],
              ["缓存命中", cache.hits],
              ["未命中", cache.misses],
              ["绕过", cache.bypasses],
              ["慢请求", cache.slow],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{t(String(label))}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.muted}>
            {t(
              unlocked
                ? "启停与清空操作对本节点的所有进程生效。"
                : "使用本机配置密码解锁后，可启停或清空本节点的页面缓存。",
            )}
          </p>
        </>
      ) : (
        <p role="status">{t("无法读取页面缓存状态。")}</p>
      )}
      {notice && <p role="status">{t(notice)}</p>}
      {error && !confirming && (
        <p role="alert" className={styles.error}>
          {t(error)}
        </p>
      )}
      <ConfirmDialog
        open={confirming && unlocked}
        title="清空页面缓存"
        description="清空本节点所有进程的匿名页面缓存。已同步的内容和设置会保留。"
        confirmLabel="清空"
        error={error ? t(error) : undefined}
        onCancel={() => {
          setError("");
          setConfirming(false);
        }}
        onConfirm={() => apply("clear")}
        onConfirmed={() => setConfirming(false)}
      />
    </section>
  );
}

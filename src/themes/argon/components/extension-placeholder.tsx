import { UiText } from "@/core/i18n/provider";
import { LoadingRing } from "./ui/loading-ring";
import styles from "./extension-placeholder.module.css";

export function ExtensionProgress() {
  return (
    <span className={styles.progress} aria-hidden="true">
      <span />
    </span>
  );
}

export function LoadingProgress({
  label,
  className,
  showLabel = false,
}: {
  label: string;
  className?: string;
  showLabel?: boolean;
}) {
  return (
    <div className={`${styles.labelled} ${className ?? ""}`} role="status">
      <LoadingRing size={22} />
      <span className={showLabel ? undefined : "sr-only"}>
        <UiText text={label} />
      </span>
    </div>
  );
}

export function ExtensionPlaceholder({
  name,
  loading = false,
}: {
  name: string;
  loading?: boolean;
}) {
  return (
    <div
      className={styles.placeholder}
      role="status"
      data-loading={loading || undefined}
      data-anchor-pending={loading || undefined}
    >
      {loading ? (
        <>
          <span className="sr-only">
            <UiText text="正在加载组件…" />
          </span>
          <ExtensionProgress />
        </>
      ) : (
        <>
          <UiText text="组件暂不可用" />
          <code>{name}</code>
        </>
      )}
    </div>
  );
}

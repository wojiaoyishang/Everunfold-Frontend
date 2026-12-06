import type { CSSProperties, ReactNode } from "react";
import { UiText } from "@/core/i18n/provider";
import styles from "./loading-skeleton.module.css";

type SkeletonVariant = "text" | "field" | "form" | "list";

export function SkeletonShape({
  kind = "line",
  className,
  style,
}: {
  kind?: "line" | "control" | "block" | "circle";
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={className ? `${styles.shape} ${className}` : styles.shape}
      data-skeleton-shape={kind}
      style={style}
    />
  );
}

export function LoadingSkeleton({
  label,
  variant = "text",
  className,
  children,
}: {
  label: string;
  variant?: SkeletonVariant;
  className?: string;
  children?: ReactNode;
}) {
  const announcement = (
    <span className="sr-only">
      <UiText text={label} />
    </span>
  );
  if (children != null)
    return (
      <div className={className} data-loading-skeleton={variant} role="status">
        {announcement}
        <div className={styles.contents} aria-hidden="true" inert>
          {children}
        </div>
      </div>
    );

  const rows = variant === "list" ? 3 : variant === "form" ? 2 : 1;
  return (
    <span
      className={
        className ? `${styles.skeleton} ${className}` : styles.skeleton
      }
      data-loading-skeleton={variant}
      role="status"
    >
      {announcement}
      {Array.from({ length: rows }, (_, index) => (
        <span className={styles.row} key={index} aria-hidden="true">
          {variant === "list" && (
            <SkeletonShape kind="block" className={styles.thumbnail} />
          )}
          {variant !== "field" && <SkeletonShape className={styles.line} />}
          {variant === "form" || variant === "field" ? (
            <SkeletonShape kind="control" />
          ) : (
            <SkeletonShape className={styles.shortLine} />
          )}
        </span>
      ))}
    </span>
  );
}

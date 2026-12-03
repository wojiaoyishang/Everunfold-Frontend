import type { CSSProperties } from "react";

/** The status label belongs to the surrounding control or live region. */
export function LoadingRing({
  active = true,
  size,
  progress,
  className,
  style,
}: {
  active?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Inline icon size. Without it, the ring follows the perimeter of the control. */
  size?: number;
  progress?: number;
}) {
  const baseClass =
    size === undefined ? "ui-loading-ring" : "ui-loading-spinner";
  const radius = size === undefined ? 18 : 16;
  return (
    <svg
      className={className ? baseClass + " " + className : baseClass}
      style={style}
      width={size}
      height={size}
      data-active={active}
      data-determinate={progress !== undefined}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {progress !== undefined && (
        <circle className="ui-loading-ring-track" cx="20" cy="20" r={radius} />
      )}
      <circle
        className="ui-loading-ring-line"
        cx="20"
        cy="20"
        r={radius}
        pathLength="100"
        style={
          progress === undefined
            ? undefined
            : {
                strokeDasharray: "100",
                strokeDashoffset:
                  100 * (1 - Math.min(1, Math.max(0, progress))),
              }
        }
      />
    </svg>
  );
}

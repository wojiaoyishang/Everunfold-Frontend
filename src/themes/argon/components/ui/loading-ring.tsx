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
      {size !== undefined && progress === undefined ? (
        <g className="ui-spinner-spokes">
          {Array.from({ length: 8 }, (_, i) => (
            <path
              key={i}
              d="M20 5v6"
              transform={`rotate(${i * 45} 20 20)`}
              opacity={(i + 1) / 8}
            />
          ))}
        </g>
      ) : (
        <>
          <circle className="ui-loading-ring-track" cx="20" cy="20" r="18" />
          <circle
            className="ui-loading-ring-line"
            cx="20"
            cy="20"
            r="18"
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
        </>
      )}
    </svg>
  );
}

"use client";
import { Button } from "@/themes/argon/components/ui/primitives";

import {
  useCallback,
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useT } from "@/core/i18n/provider";
import {
  installScrollBehavior,
  scrollToAnchor,
  scrollToPosition,
} from "@/core/browser/scroll";
import { navigateToAnchor } from "@/core/browser/scroll-restoration";
import { useWheelScrollPreference } from "@/core/browser/wheel-scroll-preference";
import { themeProfile } from "@/core/settings/theme-options";
import { useRouteState } from "./route-state";
import { useScrollPosition } from "../hooks/use-scroll-position";
import { useToolDock } from "../hooks/use-tool-dock";
import { useReadingState } from "./reading-state";
import { ThemeToggle } from "./controls";
import { ReadingSettings } from "./reading-settings";
import { ReaderButton } from "./reader/immersive";
import { Icon } from "./icon";

function ToolSlot({
  visible = true,
  className = "",
  children,
}: {
  visible?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`tool-slot${className ? ` ${className}` : ""}`}
      data-visible={visible}
      aria-hidden={!visible}
      inert={!visible}
    >
      <div className="tool-slot-inner">{children}</div>
    </div>
  );
}

export function FloatingTools() {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const { grip, rail, moved, handlers } = useToolDock();
  const id = useId();
  const collapse = useCallback(() => {
    setExpanded(false);
    grip.current?.focus({ preventScroll: true });
  }, [grip]);
  useEffect(() => {
    if (!expanded) return;
    const media = matchMedia("(max-width: 900px)");
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !rail.current?.contains(event.target) &&
        !grip.current?.contains(event.target)
      )
        setExpanded(false);
    };
    const close = () => {
      if (!rail.current?.querySelector(":popover-open")) setExpanded(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !rail.current?.querySelector(":popover-open")
      )
        collapse();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("scroll", close, { passive: true });
    media.addEventListener("change", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", close);
      media.removeEventListener("change", close);
    };
  }, [expanded, collapse, rail, grip]);
  const scroll = useScrollPosition();
  const reading = useReadingState();
  const { site } = useRouteState();
  const { value, customized } = useWheelScrollPreference(
    themeProfile(site.settings)?.wheel_scroll,
  );
  const { enabled, inertia_ms, distance_percent, acceleration_percent } = value;
  useEffect(
    () =>
      installScrollBehavior(navigateToAnchor, {
        enabled,
        inertia_ms,
        distance_percent,
        acceleration_percent,
      }),
    [enabled, inertia_ms, distance_percent, acceleration_percent],
  );
  return (
    <>
      <Button
        ref={grip}
        className="tools-grip"
        aria-label={t("展开阅读工具")}
        aria-expanded={expanded}
        aria-controls={id}
        {...handlers}
        onClick={(event) => {
          if (moved.current && event.detail > 0) return;
          setExpanded(true);
          requestAnimationFrame(() =>
            rail.current
              ?.querySelector<HTMLButtonElement>(
                '.tool-slot[data-visible="true"] .floating-button',
              )
              ?.focus({ preventScroll: true }),
          );
        }}
      >
        <Icon name="chevron-left" />
      </Button>
      <div
        ref={rail}
        id={id}
        className="floating-tools"
        data-expanded={expanded}
        role="group"
        aria-label={t("阅读工具")}
      >
        <ToolSlot
          className="reading-progress-slot"
          visible={reading.showProgress}
        >
          <div
            className="reading-progress"
            role="progressbar"
            aria-label={t("阅读进度")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={reading.progress}
            style={
              { "--reading-progress": `${reading.progress}%` } as CSSProperties
            }
          >
            <span>{reading.progress}%</span>
          </div>
        </ToolSlot>
        <ToolSlot visible={scroll >= 400}>
          <Button
            className="floating-button back-to-top"
            type="button"
            aria-label="返回顶部"
            title="返回顶部"
            onClick={() => void scrollToPosition(0, 800)}
          >
            <Icon name="up" />
          </Button>
        </ToolSlot>
        <ToolSlot visible={reading.comments}>
          <Button
            className="floating-button"
            type="button"
            aria-label="前往评论"
            title="前往评论"
            onClick={() => scrollToAnchor("#comments")}
          >
            <Icon name="comment" />
          </Button>
        </ToolSlot>
        <ReaderButton place="tools" />
        <ToolSlot>
          <ThemeToggle className="floating-button" />
        </ToolSlot>
        <ToolSlot>
          <ReadingSettings wheelScroll={value} wheelCustomized={customized} />
        </ToolSlot>
        <Button
          className="tools-fold floating-button"
          aria-label={t("收起阅读工具")}
          onClick={collapse}
        >
          <Icon name="chevron" />
        </Button>
      </div>
    </>
  );
}

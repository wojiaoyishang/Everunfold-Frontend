"use client";
import { Button } from "@/themes/argon/components/ui/primitives";

import { useEffect, type CSSProperties, type ReactNode } from "react";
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
    <div className="floating-tools" role="group" aria-label="阅读工具">
      <ToolSlot
        className="reading-progress-slot"
        visible={reading.showProgress}
      >
        <div
          className="reading-progress"
          role="progressbar"
          aria-label="阅读进度"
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
    </div>
  );
}

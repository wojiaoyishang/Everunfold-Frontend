"use client";
import { themeProfile } from "@/core/settings/theme-options";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/themes/argon/components/ui/primitives";

import type { Site } from "@/core/content/types";
import { useScrollPosition } from "../hooks/use-scroll-position";
import { AppLink as Link } from "./navigation-link";
import { useNavigation } from "./navigation-state";
import { Icon } from "./icon";
import { SiteBrand } from "./site-brand";
import { HeaderNavigation } from "./header-navigation";
import { SearchDialog } from "./search-dialog";
import { NavigationProgress } from "./navigation-progress";
import { BackendStatus } from "./backend-status";
import { PublicLanguage } from "./language-switcher";
import { ReaderButton } from "./reader/immersive";
import { useReadingState } from "./reading-state";
import { useT } from "@/core/i18n/provider";

export function HeaderReadingProgress() {
  const { progress, showProgress } = useReadingState();
  const t = useT();
  if (!showProgress) return null;
  return (
    <div
      className="header-reading-progress"
      role="progressbar"
      aria-label={t("阅读进度")}
      aria-valuenow={progress}
    >
      <span style={{ transform: `scaleX(${progress / 100})` }} />
    </div>
  );
}

export function SiteHeader({ site }: { site: Site }) {
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const root = document.documentElement;
    const previous = root.style.getPropertyValue("--header-block-size");
    const measure = () =>
      root.style.setProperty(
        "--header-block-size",
        `${Math.ceil(element.getBoundingClientRect().height)}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (previous) root.style.setProperty("--header-block-size", previous);
      else root.style.removeProperty("--header-block-size");
    };
  }, []);
  const { open, setOpen, triggerRef } = useNavigation();
  const scrolled = useScrollPosition() > 80;
  return (
    <header
      ref={header}
      className={`site-header ${scrolled ? "is-scrolled" : ""}`}
    >
      <Button
        ref={triggerRef}
        type="button"
        className="mobile-sidebar-button"
        aria-label="打开站点侧栏"
        aria-expanded={open}
        aria-controls="site-sidebar"
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" />
      </Button>
      <div className="header-inner">
        <Link href="/" className="site-brand">
          <SiteBrand
            name={site.name}
            heroTitle={site.hero_title}
            theme={themeProfile(site.settings)}
          />
        </Link>
        <HeaderNavigation site={site} />
        <div className="header-actions">
          <BackendStatus />
          <PublicLanguage />
          <ReaderButton place="header" />
          <SearchDialog />
        </div>
      </div>
      <HeaderReadingProgress />
      <NavigationProgress />
    </header>
  );
}

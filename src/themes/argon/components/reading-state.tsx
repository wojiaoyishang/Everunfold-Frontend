"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { viewportScrollPadding } from "@/core/browser/scroll";
import { useRouteState } from "./route-state";

const empty = {
  progress: 0,
  activeId: "",
  article: false,
  comments: false,
  showProgress: false,
};
const ReadingContext = createContext(empty);
const readingContent =
  '.article-card .article-content, .shuoshuo-detail .article-content, [data-reading-content="true"]';

export function ReadingStateProvider({ children }: { children: ReactNode }) {
  const { route, toc } = useRouteState();
  const [state, setState] = useState(empty);
  useEffect(() => {
    let frame = 0;
    function update() {
      frame = 0;
      const article = document.querySelector<HTMLElement>(readingContent);
      let next = empty;
      if (article) {
        const bounds = article.getBoundingClientRect();
        const readingTop = viewportScrollPadding();
        const length = Math.max(
          1,
          bounds.height - window.innerHeight + readingTop,
        );
        let activeId = toc[0]?.id ?? "";
        for (const heading of toc) {
          const element = document.getElementById(heading.id);
          if (
            element &&
            !element.closest("details:not([open])") &&
            element.getBoundingClientRect().top <= readingTop + 35
          )
            activeId = heading.id;
        }
        next = {
          article: true,
          showProgress:
            bounds.height > window.innerHeight - readingTop &&
            bounds.top <= readingTop &&
            bounds.bottom > readingTop,
          comments: !!document.getElementById("comments"),
          activeId,
          progress: Math.round(
            Math.max(0, Math.min(1, (readingTop - bounds.top) / length)) * 100,
          ),
        };
      }
      setState((previous) =>
        previous.progress === next.progress &&
        previous.activeId === next.activeId &&
        previous.article === next.article &&
        previous.comments === next.comments &&
        previous.showProgress === next.showProgress
          ? previous
          : next,
      );
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    const article = document.querySelector(readingContent);
    if (article) observer.observe(article);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [route, toc]);
  return (
    <ReadingContext.Provider value={state}>{children}</ReadingContext.Provider>
  );
}

export function useReadingState() {
  return useContext(ReadingContext);
}

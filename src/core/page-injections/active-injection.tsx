"use client";

import { useEffect, useMemo, useRef } from "react";
import sanitizeHtml from "sanitize-html";
import type { PageInjection } from "@/core/contracts/settings";

export default function ActiveInjection({
  rule,
  pathname,
}: {
  rule: PageInjection;
  pathname: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const html = useMemo(
    () =>
      sanitizeHtml(rule.html ?? "", {
        allowedTags: [...sanitizeHtml.defaults.allowedTags, "img"],
        allowedAttributes: {
          "*": ["class", "id", "title", "aria-*", "data-*"],
          a: ["href", "rel", "target"],
          img: ["src", "alt", "width", "height", "loading"],
        },
        allowedSchemes: ["https", "http", "mailto", "tel"],
        allowProtocolRelative: false,
        transformTags: {
          a: (tagName, attributes) => ({
            tagName,
            attribs:
              attributes.target === "_blank"
                ? { ...attributes, rel: "noopener noreferrer" }
                : attributes,
          }),
        },
      }),
    [rule.html],
  );
  useEffect(() => {
    if (!rule.css?.trim()) return;
    const style = document.createElement("style");
    style.dataset.pageInjectionStyle = rule.id;
    style.textContent = rule.css;
    document.head.append(style);
    return () => style.remove();
  }, [rule.css, rule.id]);

  useEffect(() => {
    if (!rule.javascript?.trim() || !host.current) return;
    const element = document.createElement("script");
    element.dataset.pageInjectionScript = rule.id;
    // DOM text nodes avoid HTML raw-text boundaries. Each rule gets its own scope.
    element.textContent =
      "(() => { const script = document.currentScript; try { " +
      "(function(context) { 'use strict';\n" +
      rule.javascript +
      "\n}).call(undefined, Object.freeze({ pathname: " +
      JSON.stringify(pathname) +
      ", root: script.parentElement, onCleanup(callback) { if (typeof callback === 'function') " +
      "script.addEventListener('everunfold:dispose', callback, {once: true}); }})); " +
      "} catch(error) { console.error('[Everunfold page injection]', error); } })();";
    host.current.append(element);
    return () => {
      element.dispatchEvent(new Event("everunfold:dispose"));
      element.remove();
    };
  }, [pathname, rule.html, rule.javascript, rule.id]);

  return (
    <div
      ref={host}
      data-page-injection-rule={rule.id}
      style={{ display: "contents" }}
    >
      {html && <div dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}

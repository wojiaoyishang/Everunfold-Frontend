import type { Site } from "@/core/content/types";
import { siteShortcodes } from "@/core/shortcodes/configuration";
import { renderContent } from "@/core/rendering/content";

export default function CustomFooter({
  site,
  source,
}: {
  site: Site;
  source: string;
}) {
  const html = renderContent(
    {
      id: "site-footer",
      content: [{ id: "footer", type: "html", content: source }],
      media_urls: {},
    },
    siteShortcodes(site.settings, site.locale),
    { disableShortcodeScripts: true, omitGlossaryPopups: true },
  ).html.trim();
  if (!html) return null;
  return (
    <footer className="site-footer" role="contentinfo">
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </footer>
  );
}

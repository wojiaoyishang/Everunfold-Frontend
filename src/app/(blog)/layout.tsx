import { discoverySettings, feedAlternates } from "@/core/seo/discovery";
import { resourceUrl } from "@/core/content/urls";
import "@/themes/argon/argon.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { readPageSnapshot as readPublicSnapshot } from "@/core/i18n/server";
import {
  readBrowserBackendBaseUrl,
  readBrowserMediaBaseUrl,
  readPageConfiguration,
} from "@/core/config/server";
import { PublicTheme } from "@/core/themes/presentation";
import { readActiveTheme } from "@/core/themes/server";
import { themeProfile } from "@/core/settings/theme-options";
import { BlogShell } from "@/themes/argon/components/shell";
import { argonAssets } from "@/themes/argon/assets";
import { PageInjectionRuntime } from "@/core/page-injections/runtime";
import { pageInjectionPluginAvailable } from "@/server/plugins/page-injection";
import { readPublicResourceResolver } from "@/server/assets/current";

export async function generateMetadata(): Promise<Metadata> {
  try {
    const { site } = await readPublicSnapshot();
    const seo = discoverySettings(site);
    const origin = readPageConfiguration().publicSiteUrl;
    const image = resourceUrl(seo.share_image);
    const icon = resourceUrl(site.settings?.site.icon_url);
    return {
      ...(origin ? { metadataBase: new URL(origin) } : {}),
      ...(icon ? { icons: { icon, apple: icon } } : {}),
      verification: {
        google: seo.google_verification || undefined,
        other: seo.bing_verification
          ? { "msvalidate.01": seo.bing_verification }
          : {},
      },
      alternates: { types: feedAlternates(site, origin) },
      openGraph: {
        title: site.name,
        description: site.settings?.site.seo_description || site.description,
        siteName: site.name,
        type: "website",
        ...(image && origin
          ? { images: [{ url: new URL(image, origin).href }] }
          : {}),
      },
      title: {
        default: site.name,
        template: (
          site.settings?.site.title_template ?? "%s · %site%"
        ).replaceAll("%site%", site.name),
      },
      description: site.settings?.site.seo_description || site.description,
      robots:
        site.settings?.site.allow_indexing === false
          ? { index: false, follow: true }
          : undefined,
    };
  } catch {
    return {
      title: "内容暂时不可用 · Everunfold",
      robots: { index: false, follow: false },
    };
  }
}

/** Public snapshots belong to the reading shell, never to the management entry. */
export default async function BlogLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [{ site }, backendBaseUrl, mediaBaseUrl, resolve] = await Promise.all([
    readPublicSnapshot(),
    readBrowserBackendBaseUrl(),
    readBrowserMediaBaseUrl(),
    readPublicResourceResolver(),
  ]);
  const shellAssets = Object.fromEntries(
    [argonAssets.backgroundImage, argonAssets.backgroundVideo].map((url) => [
      url,
      resolve(url, { kind: "theme" }),
    ]),
  );
  const rules = site.settings?.page_injections;
  return (
    <PublicTheme
      theme={await readActiveTheme()}
      defaultFontScale={themeProfile(site.settings)?.font_scale_percent}
    >
      <BlogShell
        site={site}
        backendBaseUrl={backendBaseUrl}
        mediaBaseUrl={mediaBaseUrl}
        shellAssets={shellAssets}
      >
        {children}
        {!!rules?.length && (await pageInjectionPluginAvailable()) && (
          <PageInjectionRuntime surface="public" rules={rules} />
        )}
      </BlogShell>
    </PublicTheme>
  );
}

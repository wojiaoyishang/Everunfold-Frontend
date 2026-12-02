import { servePublicPluginAsset } from "@/server/plugins/public-assets";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ pluginId: string; file: string[] }> },
) {
  return servePublicPluginAsset(request, await params);
}

export const HEAD = GET;

import { readPageConfiguration } from "@/core/config/server";
import { readPublicSnapshot } from "@/core/content/snapshot";
import { serveCover } from "@/server/assets/covers";

export async function GET(request: Request) {
  try {
    return await serveCover(
      request,
      await readPublicSnapshot(),
      readPageConfiguration().backend.baseUrl,
    );
  } catch {
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

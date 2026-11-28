import { readPageConfiguration } from "@/core/config/server";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { node_id: readPageConfiguration().frontendNodeId },
    { headers: { "Cache-Control": "no-store" } },
  );
}

import { workspacePackages } from "@/server/plugins/workspace-ui";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(await workspacePackages(), {
    headers: { "Cache-Control": "no-store" },
  });
}

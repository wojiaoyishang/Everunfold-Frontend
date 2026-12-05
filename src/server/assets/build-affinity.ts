import { stat } from "node:fs/promises";
import { join } from "node:path";
import { extractStaticResource } from "@/core/assets/urls";

/** A secondary may be running a different Next build from the admin entry. */
export async function shouldForwardMissingBuildAsset(
  root: string,
  rawPath: string,
  method: string | undefined,
): Promise<boolean> {
  if (method !== "GET" && method !== "HEAD") return false;
  const pathname = rawPath.split("?", 1)[0].replace(/^\/_cdn\/origin\//, "/");
  if (
    !pathname.startsWith("/_next/static/") ||
    !extractStaticResource(pathname)
  )
    return false;
  try {
    const file = await stat(
      join(root, ".next", pathname.slice("/_next/".length)),
    );
    return !file.isFile();
  } catch (error) {
    return ["ENOENT", "ENOTDIR"].includes(
      (error as NodeJS.ErrnoException).code ?? "",
    );
  }
}

/** The physical node serving this origin, independent of the workspace selection. */
export async function readFrontendIdentity(
  signal?: AbortSignal,
): Promise<{ node_id: string }> {
  const response = await fetch("/__plugins/node-identity", {
    cache: "no-store",
    credentials: "same-origin",
    signal,
  });
  if (!response.ok) throw new Error("无法读取前端标识");
  const data = await response.json();
  if (
    typeof data.node_id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(data.node_id)
  )
    throw new Error("前端标识无效");
  return { node_id: data.node_id };
}

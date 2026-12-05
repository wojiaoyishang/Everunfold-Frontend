/** The node that rendered this document, including isolated workspaces. */
export async function readFrontendIdentity(
  signal?: AbortSignal,
): Promise<{ node_id: string }> {
  signal?.throwIfAborted();
  const node =
    typeof document === "undefined"
      ? undefined
      : document.documentElement.dataset.frontendNode;
  if (!node || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(node))
    throw new Error("前端标识无效");
  return { node_id: node };
}

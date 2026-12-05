/** Private routing allowlist. Only node identifiers are sent to the browser. */
export const adminNodeId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function adminEntryPeers(raw?: string): ReadonlyMap<string, URL> {
  const peers = new Map<string, URL>();
  if (!raw) return peers;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    const pairs = Object.entries(parsed);
    if (pairs.length > 128) throw new Error();
    for (const [id, value] of pairs) {
      if (
        !adminNodeId.test(id) ||
        typeof value !== "string" ||
        !/^https?:\/\/[^/?#\\\s@]+\/?$/i.test(value)
      )
        throw new Error();
      peers.set(id, new URL(value));
    }
  } catch {
    throw new Error(
      "ADMIN_ENTRY_NODES 必须用 JSON 将有效的节点 ID 映射到受信任的 HTTP(S) 内网源站",
    );
  }
  return peers;
}

export function adminEntryNodeIds(
  local: string,
  peers: ReadonlyMap<string, URL>,
): string[] {
  return peers.size ? [...new Set([local, ...peers.keys()])].sort() : [];
}

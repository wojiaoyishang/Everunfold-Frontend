/** Only the administrative document may become the destination of a node switch. */
export function workspacePath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !/^\/admin(?:[/?#]|$)/.test(value) ||
    /[\\\r\n]/.test(value)
  )
    return null;
  try {
    const url = new URL(value, "https://workspace.invalid");
    const path = decodeURIComponent(url.pathname);
    if (
      !/^\/admin(?:\/|$)/.test(path) ||
      /^\/admin\/_nodes(?:\/|$)/.test(path) ||
      /\\|\/\/|%/.test(path) ||
      Array.from(path).some(
        (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      )
    )
      return null;
    url.searchParams.delete("__ew_frame");
    url.searchParams.delete("__ew_node");
    url.searchParams.delete("__ew_bound");
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

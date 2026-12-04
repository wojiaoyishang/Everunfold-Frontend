/** Keep unrelated query parameters, including the remote workspace lease. */
export function listQueryHref(
  href: string,
  changes: Record<string, string | number | null>,
): string {
  const url = new URL(href);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null || value === "" || (name === "page" && value === 1)) {
      url.searchParams.delete(name);
    } else {
      url.searchParams.set(name, String(value));
    }
  }
  return url.pathname + url.search + url.hash;
}

export function listPage(value: unknown) {
  const number = typeof value === "string" ? Number(value) : 1;
  return Number.isSafeInteger(number) && number > 0 && number <= 100000
    ? number
    : 1;
}

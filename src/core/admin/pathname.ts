/** Match the two spellings of a registered admin path without changing the URL. */
export function normalizeAdminPathname(pathname: string): string {
  if (!pathname.startsWith("/admin/") || !/[^/]\/$/.test(pathname))
    return pathname;
  return pathname.slice(0, -1);
}

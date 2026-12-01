const ownedAvatarPath =
  /^\/media\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/original\.webp$/;

/** Account avatars use the API origin, not the current frontend or its public CDN. */
export function accountAvatarSource(
  source?: string | null,
  baseUrl?: string,
  workspace = false,
): string | undefined {
  if (!source) return undefined;
  if (workspace || !baseUrl || !ownedAvatarPath.test(source)) return source;
  const backend = URL.parse(baseUrl);
  if (!backend || !["http:", "https:"].includes(backend.protocol))
    return source;
  return backend.origin + "/_cdn/origin" + source;
}

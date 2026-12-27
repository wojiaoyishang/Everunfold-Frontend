import { glossaryScene } from "./authoring-source";

/** The tags hook accepts a JSON array of additions, never a replacement. */
export function mergeAuthoringTags(
  scene: string,
  current: readonly string[],
  proposal: string,
): string[] | null {
  let additions: unknown;
  try {
    additions = JSON.parse(proposal);
  } catch {
    return null;
  }
  if (!Array.isArray(additions)) return null;
  const glossary = scene === glossaryScene;
  const normalize = (name: string) =>
    glossary
      ? name.normalize("NFKC").trim().replace(/\s+/gu, " ")
      : name.trim().normalize("NFC");
  const seen = new Set(current.map((name) => normalize(name).toLowerCase()));
  const next = [...current];
  for (const raw of additions) {
    if (typeof raw !== "string") return null;
    const name = normalize(raw);
    if (
      !name ||
      Array.from(name).length > (glossary ? 80 : 60) ||
      /\p{Cc}/u.test(name)
    )
      return null;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(name);
    if (next.length > (glossary ? 20 : 30)) return null;
  }
  return next.length > current.length ? next : null;
}

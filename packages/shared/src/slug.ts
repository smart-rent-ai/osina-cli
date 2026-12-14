/**
 * Canonical document-identity slugifier (PoC). Used by server grouping,
 * orchestrator file paths (docs/<slug>.md), and DELETE query building.
 *
 * Simple char-map transliteration for Cyrillic; not a general i18n
 * slugifier. Any run of non [a-z0-9] characters collapses to a single
 * hyphen; leading/trailing hyphens are trimmed.
 */

const CYRILLIC_MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts",
  ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu",
  я: "ya",
}

const transliterate = (input: string): string =>
  input.replace(/[а-яё]/g, (char) => CYRILLIC_MAP[char] ?? "")

export const slug = (title: string): string => {
  const transliterated = transliterate(title.toLowerCase())
  const slugified = transliterated
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slugified.length > 0 ? slugified : "doc"
}

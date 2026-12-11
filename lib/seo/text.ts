// Joins the lines of a multi-line field (for example a feature list typed one item per line) into one sentence-like
// string, so a meta description never contains raw line breaks.
export function joinLines(text: string | null | undefined): string {
  return (text ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("، ");
}

// Shortens text for meta descriptions without cutting a word in half.
export function truncateAtWord(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : clean.slice(0, max)).replace(/[\s،,.;:؛\-–—]+$/u, "");
  return `${base}…`;
}

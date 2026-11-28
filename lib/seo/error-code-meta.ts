import { truncateAtWord } from "./text";

// Title and meta description for an error-code detail page, built only from facts the page itself shows.
// Pure (no I/O, no framework imports) so it can be checked with plain fixtures.
//
// The root layout's title template appends " | <site name>" to the title returned here. ERROR_CODE_TITLE_SUFFIX must
// match that template, because the length limit is applied to the FINAL title (suffix included).
export const ERROR_CODE_TITLE_SUFFIX = " | استادکاران";
export const ERROR_CODE_FINAL_TITLE_MAX = 70;
export const ERROR_CODE_TITLE_MAX = ERROR_CODE_FINAL_TITLE_MAX - ERROR_CODE_TITLE_SUFFIX.length; // limit for the title itself
export const ERROR_CODE_DESCRIPTION_MAX = 155;

const HEAD_CODES_MAX = 40; // longest code list allowed in the description's lead-in
const BRAND_LONG = 30; // a brand longer than this is shortened to its first word in the description
const MIN_MEANING_WITH_HEDGE = 45; // below this, the hedge is dropped rather than leaving a stub of a sentence
const HEDGE = "معنی کد ممکن است بسته به مدل دستگاه متفاوت باشد.";
const SAFE_STEPS = "اقدامات اولیه ایمن را ببینید.";

export type ErrorCodeMetaInput = {
  errorCode: string;
  brand: string;
  /** The record's own explanation (item.meaning). */
  meaning: string;
  /** Appliance name shown on the page, e.g. "ماشین لباسشویی". */
  categoryTitle: string;
  /** "verified" or "partially_verified"; anything other than "verified" is treated as not definitive. */
  verificationLevel: string;
  /** True only when the page actually renders a safe-steps section. */
  hasSafeSteps: boolean;
};

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
/** Device or brand name without stray leading/trailing separators ("بوش //" -> "بوش"), so no separator is doubled. */
const label = (value: string | null | undefined) => clean(value).replace(/^[\s/|\\،,;:.–—-]+|[\s/|\\،,;:.–—-]+$/gu, "");
const join = (...parts: (string | null | undefined)[]) => parts.map(clean).filter(Boolean).join(" ");
const firstWord = (value: string) => clean(value).split(" ")[0] ?? "";

/** "E16 / E34 / F16 / F34" -> ["E16", "E34", "F16", "F34"]; empty parts, stray separators and repeats are dropped. */
function splitCodes(raw: string): string[] {
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const part of clean(raw).split(/\s*\/\s*/)) {
    const code = part.trim();
    if (!code || /^[\-–—،,;:.\s]+$/u.test(code)) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    codes.push(code);
  }
  return codes;
}

/** Whole codes only, as many as fit in `budget` characters (always at least the first). */
function fitCodes(codes: string[], budget: number): string {
  if (codes.length === 0) return "";
  let out = codes[0];
  for (const code of codes.slice(1)) {
    const next = `${out} / ${code}`;
    if (next.length > budget) break;
    out = next;
  }
  return out;
}

/**
 * Title (without the site suffix), at most ERROR_CODE_TITLE_MAX characters. Priority: device and error code first.
 * When too long, the brand is shortened to its first word and then dropped before any further code is dropped;
 * codes are removed whole (never cut), keeping the first one. Only a single absurdly long code can still force a
 * word-boundary truncation of the whole title.
 */
export function buildErrorCodeTitle(input: Pick<ErrorCodeMetaInput, "errorCode" | "brand" | "categoryTitle">): string {
  const codes = splitCodes(input.errorCode);
  const category = label(input.categoryTitle);
  const brand = label(input.brand);
  const max = ERROR_CODE_TITLE_MAX;

  const make = (count: number, brandText: string) =>
    count > 0 ? join("خطای", codes.slice(0, count).join(" / "), category, brandText) : join("کدهای خطای", category, brandText);

  const brandOptions = [...new Set([brand, firstWord(brand), ""])];
  for (let count = codes.length; count >= (codes.length > 0 ? 1 : 0); count--) {
    for (const brandText of brandOptions) {
      const candidate = make(count, brandText);
      if (candidate.length <= max) return candidate;
    }
  }
  return truncateAtWord(make(Math.min(1, codes.length), ""), max - 1);
}

function withTerminator(sentence: string): string {
  return /[.!؟?…]$/u.test(sentence) ? sentence : `${sentence}.`;
}

/** Removes a leading phrase from `meaning` when it only repeats the description's own lead-in. */
function stripRepeatedLead(meaning: string, leads: string[]): string {
  const lower = meaning.toLowerCase();
  for (const lead of [...new Set(leads.map(clean).filter(Boolean))].sort((a, b) => b.length - a.length)) {
    if (!lower.startsWith(lead.toLowerCase())) continue;
    const next = meaning.charAt(lead.length);
    if (next && !/[\s:،,.\-–—؛]/u.test(next)) continue; // "E16" must not match the start of "E160"
    return meaning.slice(lead.length).replace(/^[\s:،,.\-–—؛]+/u, "");
  }
  return meaning;
}

/**
 * Lead-in of the description. Variants go from the fullest to the shortest (fewer codes, brand reduced to its first
 * word, then first code only), so a record that is not fully verified can still keep its "may differ by model" note.
 */
function descriptionHeads(codes: string[], category: string, brand: string): { head: string; core: string; codeLead: string }[] {
  const brandText = brand.length > BRAND_LONG ? firstWord(brand) : brand;
  const variants: [string, string][] = [
    [fitCodes(codes, HEAD_CODES_MAX), brandText],
    [fitCodes(codes, 20), firstWord(brand)],
    [codes[0] ?? "", firstWord(brand)],
  ];
  const seen = new Set<string>();
  const heads: { head: string; core: string; codeLead: string }[] = [];
  for (const [headCodes, brandPart] of variants) {
    const subject = join(category, brandPart);
    const core = headCodes ? `خطای ${headCodes}${subject ? ` در ${subject}` : ""}` : subject ? `خطاهای ${subject}` : "کد خطا";
    if (seen.has(core)) continue;
    seen.add(core);
    heads.push({ head: `${core}:`, core, codeLead: headCodes ? `خطای ${headCodes}` : "" });
  }
  return heads;
}

/** Whole meaning plus the best tail that fits; null only when a not-verified record cannot keep its hedge. */
function composeDescription(head: string, meaning: string, definitive: boolean, hasSafeSteps: boolean): string | null {
  const max = ERROR_CODE_DESCRIPTION_MAX;
  const body = withTerminator(meaning);
  const tails = definitive ? (hasSafeSteps ? [SAFE_STEPS] : []) : hasSafeSteps ? [`${HEDGE} ${SAFE_STEPS}`, HEDGE] : [HEDGE];

  // Prefer the whole meaning plus the most useful tail that fits.
  for (const tail of tails) {
    const text = `${head} ${body} ${tail}`;
    if (text.length <= max) return text;
  }
  if (definitive) {
    const plain = `${head} ${body}`;
    return plain.length <= max ? plain : `${head} ${truncateAtWord(meaning, max - head.length - 2)}`;
  }

  // Not verified: keep the hedge even if the meaning has to be shortened, unless almost no room is left for it.
  const room = max - head.length - HEDGE.length - 2;
  return room >= MIN_MEANING_WITH_HEDGE ? `${head} ${truncateAtWord(meaning, room - 1)} ${HEDGE}` : null;
}

export function buildErrorCodeDescription(input: ErrorCodeMetaInput): string {
  const max = ERROR_CODE_DESCRIPTION_MAX;
  const heads = descriptionHeads(splitCodes(input.errorCode), label(input.categoryTitle), label(input.brand));
  const definitive = input.verificationLevel === "verified";
  const meaning = stripRepeatedLead(
    clean(input.meaning),
    heads.flatMap((h) => [h.core, h.codeLead]),
  );

  // No usable meaning: say what the page offers, without inventing an explanation.
  if (meaning.length < 8) {
    const offers = input.hasSafeSteps ? "معنی خطا و اقدامات اولیه ایمن" : "معنی خطا";
    return truncateAtWord(`${heads[0].head} ${offers} را ببینید.`, max);
  }

  // A verified record uses the fullest lead-in. Others try shorter lead-ins until the "may differ by model" note fits.
  for (const { head } of definitive ? heads.slice(0, 1) : heads) {
    const text = composeDescription(head, meaning, definitive, input.hasSafeSteps);
    if (text) return text;
  }
  // Last resort (an extremely long device name): the meaning alone, shortened.
  const last = heads[heads.length - 1].head;
  return `${last} ${truncateAtWord(meaning, max - last.length - 2)}`;
}

export function buildErrorCodeMetadata(input: ErrorCodeMetaInput): { title: string; description: string } {
  return { title: buildErrorCodeTitle(input), description: buildErrorCodeDescription(input) };
}

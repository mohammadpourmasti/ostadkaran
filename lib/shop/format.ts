// Price and number helpers for the shop. Pure; safe on server and client.

const toman = new Intl.NumberFormat("fa-IR");

/** 1250000 -> "۱٬۲۵۰٬۰۰۰ تومان" */
export function formatToman(value: number): string {
  return `${toman.format(value)} تومان`;
}

/**
 * Persian and Arabic-Indic digits -> latin, and thousands separators removed: "۱٬۲۵۰,۰۰۰" -> "1250000".
 * Dots are removed only when they group thousands ("1.250.000"); "1.5" stays and is rejected as not whole.
 */
export function toLatinNumber(value: string): string {
  const latin = value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s,،٬_]/g, "");
  return /^\d{1,3}(\.\d{3})+$/.test(latin) ? latin.replace(/\./g, "") : latin;
}

/** Arabic yeh/kaf -> Persian (so search finds a name typed with either keyboard layout) and \r\n -> \n. */
export function normalizePersianText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/ي/g, "ی").replace(/ى/g, "ی").replace(/ك/g, "ک");
}

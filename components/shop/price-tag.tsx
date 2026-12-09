import { formatToman } from "@/lib/shop/format";

const persian = new Intl.NumberFormat("fa-IR");

/** Price with the old price struck through and the percentage saved, when a discount applies. */
export function PriceTag({
  price,
  listPrice,
  muted = false,
  size = "md",
}: {
  price: number;
  listPrice: number;
  muted?: boolean;
  size?: "md" | "lg";
}) {
  const discounted = listPrice > price;
  const percent = discounted ? Math.max(1, Math.round(((listPrice - price) / listPrice) * 100)) : 0;
  const main = size === "lg" ? "text-2xl font-black" : "text-sm font-extrabold sm:text-base";

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={`${main} ${muted ? "text-muted" : "text-primary"}`}>{formatToman(price)}</span>
      {discounted && (
        <>
          <s className="text-xs text-muted">
            <span className="sr-only">قیمت قبل از تخفیف: </span>
            {formatToman(listPrice)}
          </s>
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800">
            {persian.format(percent)}٪ تخفیف
          </span>
        </>
      )}
    </span>
  );
}

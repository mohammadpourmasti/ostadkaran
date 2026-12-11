"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { saveProductAction } from "@/actions/admin/shop";
import { idleState } from "@/lib/admin/action-state";
import { specialtyOptions } from "@/lib/admin/specialties";
import { confirmedBrands } from "@/data/brands";
import { formatToman, toLatinNumber } from "@/lib/shop/format";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40 disabled:opacity-60";

export type ProductFormInitial = {
  id?: string;
  name: string;
  slug: string;
  sku: string;
  shortDescription: string;
  description: string;
  categoryId: string;
  priceToman: number | null;
  stock: number;
  isActive: boolean;
  appliances: string[];
  brands: string[];
};

export const emptyProduct: ProductFormInitial = {
  name: "",
  slug: "",
  sku: "",
  shortDescription: "",
  description: "",
  categoryId: "",
  priceToman: null,
  stock: 0,
  isActive: false,
  appliances: [],
  brands: [],
};

/** Suggests a slug from the SKU or latin words of the name; Persian names need a manual English slug. */
function suggestSlug(name: string, sku: string): string {
  const source = /[a-z0-9]/i.test(name) ? name : sku;
  return source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function randomSuffix(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
}

export function ProductForm({
  initial,
  categories,
  hasImages,
  archived = false,
}: {
  initial: ProductFormInitial;
  categories: { id: string; name: string; is_active: boolean }[];
  hasImages: boolean;
  /** Archived products stay hidden until restored (the database refuses to show them). */
  archived?: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveProductAction, idleState);
  const [slug, setSlug] = useState(initial.slug);
  const [slugNote, setSlugNote] = useState("");
  const [price, setPrice] = useState(initial.priceToman ? String(initial.priceToman) : "");
  const creating = !initial.id;

  // Submitting through onSubmit (instead of <form action>) keeps what the manager typed when the server rejects it:
  // React resets uncontrolled fields after a form action, which would wipe a long description on a typo in the price.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  // Same parsing as the server: the preview only shows a value the server will accept.
  const priceLatin = toLatinNumber(price);
  const priceNumber = /^\d{1,11}$/.test(priceLatin) ? Number.parseInt(priceLatin, 10) : 0;
  const pricePreview = priceNumber > 0 ? formatToman(priceNumber) : price.trim() ? "عدد صحیح به تومان وارد کنید" : "";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}

      <fieldset className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
        <legend className="px-2 text-xs font-bold text-primary">مشخصات اصلی</legend>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
          نام محصول
          <input name="name" required minLength={2} maxLength={120} defaultValue={initial.name} disabled={pending} className={`${field} h-11`} />
        </label>

        <div className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          <label htmlFor="product-slug">نامک (آدرس صفحه، فقط انگلیسی)</label>
          <input
            id="product-slug"
            name="slug"
            dir="ltr"
            required
            minLength={2}
            maxLength={80}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            title="فقط حروف کوچک انگلیسی، عدد و خط تیره، بدون فاصله (مثلاً door-gasket)"
            placeholder="door-gasket-lg-8kg"
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value.toLowerCase());
              setSlugNote("");
            }}
            disabled={pending}
            aria-describedby="product-slug-hint product-slug-note"
            className={`${field} h-11 text-start`}
          />
          <span id="product-slug-hint" className="font-normal leading-6">
            فقط حروف کوچک انگلیسی، عدد و خط تیره، بدون فاصله. آدرس محصول در سایت می‌شود{" "}
            <span dir="ltr">/shop/product/{slug || "…"}</span>؛ بعد از انتشار تغییرش ندهید.
          </span>
          <button
            type="button"
            onClick={(event) => {
              const form = event.currentTarget.form;
              if (!form) return;
              const data = new FormData(form);
              const suggested = suggestSlug(String(data.get("name") ?? ""), String(data.get("sku") ?? ""));
              if (suggested.length >= 2) {
                setSlug(suggested);
                setSlugNote("");
              } else if (!slug) {
                // Persian name and no SKU: a neutral unique slug is better than an empty field.
                setSlug(`product-${randomSuffix()}`);
                setSlugNote("نام فارسی است؛ یک نامک خودکار ساخته شد. اگر بخواهید، یک نامک انگلیسی گویا (مثلاً door-gasket) جایش بنویسید.");
              } else {
                setSlugNote("نام فارسی است و کد کالا ندارد؛ نامک فعلی تغییری نکرد.");
              }
            }}
            disabled={pending}
            className="inline-flex min-h-11 items-center self-start text-xs font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
          >
            پیشنهاد نامک
          </button>
          <span id="product-slug-note" aria-live="polite" className="font-normal leading-6 text-foreground">
            {slugNote}
          </span>
        </div>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          کد کالا (اختیاری)
          <input
            name="sku"
            dir="ltr"
            maxLength={40}
            pattern="[A-Za-z0-9._\-]{1,40}"
            title="فقط حرف انگلیسی، عدد، نقطه، خط تیره و زیرخط، بدون فاصله (حداکثر ۴۰ نویسه)"
            placeholder="LG-DG-8KG"
            defaultValue={initial.sku}
            disabled={pending}
            className={`${field} h-11 text-start`}
          />
          <span className="font-normal leading-6">کد داخلی یا کد قطعهٔ سازنده؛ برای جست‌وجو در پنل و نمایش به مشتری.</span>
        </label>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          دسته‌بندی
          <select name="categoryId" defaultValue={initial.categoryId} disabled={pending} className={`${field} h-11`}>
            <option value="">بدون دسته</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.is_active ? "" : " (پنهان)"}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
        <legend className="px-2 text-xs font-bold text-primary">قیمت و موجودی</legend>

        <div className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          <label htmlFor="product-price">قیمت (تومان)</label>
          <input
            id="product-price"
            name="price"
            inputMode="numeric"
            dir="ltr"
            required
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            disabled={pending}
            aria-describedby="product-price-preview"
            className={`${field} h-11 text-start`}
          />
          <span id="product-price-preview" aria-live="polite" className="min-h-5 font-normal text-foreground">
            {pricePreview}
          </span>
        </div>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          موجودی انبار (عدد)
          <input name="stock" inputMode="numeric" dir="ltr" required defaultValue={String(initial.stock)} disabled={pending} className={`${field} h-11 text-start`} />
          <span className="font-normal leading-6">با موجودی ۰، محصول در سایت «ناموجود» نشان داده می‌شود.</span>
        </label>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border border-border p-4">
        <legend className="px-2 text-xs font-bold text-primary">توضیحات</legend>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          توضیح کوتاه (زیر نام محصول و در نتایج جست‌وجو، حداکثر ۳۰۰ نویسه)
          <textarea name="shortDescription" rows={2} maxLength={300} defaultValue={initial.shortDescription} disabled={pending} className={`${field} py-2.5 leading-7`} />
        </label>

        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          توضیحات کامل (مشخصات، نحوهٔ نصب، نکات؛ هر پاراگراف در یک خط جدا)
          <textarea name="description" rows={7} maxLength={5000} defaultValue={initial.description} disabled={pending} className={`${field} py-2.5 leading-7`} />
        </label>
      </fieldset>

      <fieldset className="rounded-xl border border-border p-4">
        <legend className="px-2 text-xs font-bold text-primary">سازگار با کدام لوازم؟ (اختیاری)</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {specialtyOptions.map((option) => (
            <label key={option.value} className="flex min-h-11 items-center gap-2.5 rounded-lg border border-border px-3 text-sm has-[:checked]:border-accent-strong has-[:checked]:bg-accent/10">
              <input type="checkbox" name="appliances" value={option.value} defaultChecked={initial.appliances.includes(option.value)} disabled={pending} className="size-4 accent-teal-700" />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="rounded-xl border border-border p-4">
        <legend className="px-2 text-xs font-bold text-primary">سازگار با کدام برندها؟ (اختیاری)</legend>
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {confirmedBrands.map((brand) => (
            <label key={brand.name} className="flex min-h-11 items-center gap-2.5 rounded-lg border border-border px-3 text-sm has-[:checked]:border-accent-strong has-[:checked]:bg-accent/10">
              <input type="checkbox" name="brands" value={brand.name} defaultChecked={initial.brands.includes(brand.name)} disabled={pending} className="size-4 accent-teal-700" />
              {brand.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="rounded-xl border border-border p-4">
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
          <input type="checkbox" name="isActive" defaultChecked={initial.isActive && !archived} disabled={pending || archived} className="size-4 accent-teal-700" />
          نمایش در سایت
        </label>
        <p className="text-xs leading-6 text-muted">
          {archived
            ? "این محصول بایگانی شده است؛ برای نمایش، اول آن را از بایگانی برگردانید (پایین همین صفحه)."
            : creating
            ? "پیشنهاد: اول محصول را پنهان ذخیره کنید، عکس‌ها را اضافه کنید و بعد نمایش را روشن کنید."
            : hasImages
              ? "اگر خاموش باشد، محصول در سایت دیده نمی‌شود ولی اطلاعاتش می‌ماند."
              : "این محصول هنوز عکس ندارد؛ بهتر است قبل از نمایش در سایت عکس اضافه کنید."}
        </p>
      </div>

      <div aria-live="polite" className="min-h-5 text-sm">
        {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:self-start"
      >
        {pending ? "در حال ذخیره…" : creating ? "ثبت محصول و رفتن به عکس‌ها" : "ذخیرهٔ تغییرات"}
      </button>
    </form>
  );
}

"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { deleteCouponAction, deleteDiscountAction, saveCouponAction, saveDiscountAction } from "@/actions/admin/shop-orders";
import { idleState, type ActionState } from "@/lib/admin/action-state";
import { formatNumber } from "@/lib/admin/format";
import type { AdminCoupon, AdminDiscount } from "@/lib/shop/admin-orders";
import { formatDateOnly, formatToman } from "@/lib/shop/format";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40 disabled:opacity-60";
const secondary =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const primary =
  "inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";

function submitWith(action: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
}

function Feedback({ state }: { state: ActionState }) {
  return (
    <div aria-live="polite" className="min-h-5 text-sm">
      {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
      {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
    </div>
  );
}

function DeleteControl({ id, label, action }: { id: string; label: string; action: (previous: ActionState, formData: FormData) => Promise<ActionState> }) {
  const [state, run, pending] = useActionState(action, idleState);
  const [asking, setAsking] = useState(false);
  return (
    <form onSubmit={submitWith(run)} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {asking ? (
        <>
          <span className="text-sm">{label} حذف شود؟</span>
          <button type="submit" autoFocus disabled={pending} className="inline-flex min-h-11 items-center rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60">
            {pending ? "…" : "بله، حذف"}
          </button>
          <button type="button" onClick={() => setAsking(false)} className={secondary}>
            نه
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={`${secondary} text-red-800`}>
          حذف
        </button>
      )}
      {state.status === "error" && <span role="alert" className="w-full text-sm text-red-800">{state.message}</span>}
    </form>
  );
}

function dateRange(from: string | null, to: string | null): string {
  const parts: string[] = [];
  if (from) parts.push(`از ${formatDateOnly(from)}`);
  if (to) parts.push(`تا ${formatDateOnly(to)}`);
  return parts.join(" ");
}

function DateFields({ startsOn, endsOn, disabled }: { startsOn: string | null; endsOn: string | null; disabled: boolean }) {
  return (
    <>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        شروع (اختیاری)
        <input type="date" name="startsOn" defaultValue={startsOn ?? ""} disabled={disabled} className={`${field} h-11`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        پایان (اختیاری، همان روز هم شامل می‌شود)
        <input type="date" name="endsOn" defaultValue={endsOn ?? ""} disabled={disabled} className={`${field} h-11`} />
      </label>
    </>
  );
}

// ---------- Product and category discounts ----------

function DiscountForm({
  discount,
  products,
  categories,
  onDone,
}: {
  discount?: AdminDiscount;
  products: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  onDone?: () => void;
}) {
  const [state, action, pending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await saveDiscountAction(previous, data);
    if (result.status === "success") onDone?.();
    return result;
  }, idleState);
  const [target, setTarget] = useState<"product" | "category">(discount?.category_id ? "category" : "product");
  const [kind, setKind] = useState<"percent" | "fixed">(discount?.kind ?? "percent");

  return (
    <form key={discount ? discount.id : (state.nonce ?? 0)} onSubmit={submitWith(action)} className="grid gap-4 sm:grid-cols-2">
      {discount && <input type="hidden" name="id" value={discount.id} />}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
        نام تخفیف (فقط برای خودتان)
        <input name="name" required minLength={2} maxLength={80} defaultValue={discount?.name} placeholder="جشنوارهٔ زمستان" disabled={pending} className={`${field} h-11`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        تخفیف برای
        <select name="target" value={target} onChange={(event) => setTarget(event.target.value as "product" | "category")} disabled={pending} className={`${field} h-11`}>
          <option value="product">یک محصول</option>
          <option value="category">همهٔ محصولات یک دسته</option>
        </select>
      </label>
      {target === "product" ? (
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          محصول
          <select name="productId" required defaultValue={discount?.product_id ?? ""} disabled={pending} className={`${field} h-11`}>
            <option value="" disabled>انتخاب کنید</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      ) : (
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          دسته‌بندی
          <select name="categoryId" required defaultValue={discount?.category_id ?? ""} disabled={pending} className={`${field} h-11`}>
            <option value="" disabled>انتخاب کنید</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        نوع
        <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as "percent" | "fixed")} disabled={pending} className={`${field} h-11`}>
          <option value="percent">درصد</option>
          <option value="fixed">مبلغ ثابت (تومان)</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        {kind === "percent" ? "درصد تخفیف (۱ تا ۹۰)" : "مبلغ تخفیف (تومان)"}
        <input name="value" inputMode="numeric" dir="ltr" required defaultValue={discount ? String(discount.value) : ""} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      <DateFields startsOn={discount?.starts_on ?? null} endsOn={discount?.ends_on ?? null} disabled={pending} />
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold sm:col-span-2">
        <input type="checkbox" name="isActive" defaultChecked={discount?.is_active ?? true} disabled={pending} className="size-4 accent-teal-700" />
        فعال باشد
      </label>
      <div className="sm:col-span-2">
        <Feedback state={state} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "در حال ذخیره…" : discount ? "ذخیره" : "افزودن تخفیف"}
        </button>
        {onDone && discount && (
          <button type="button" onClick={onDone} disabled={pending} className={secondary}>
            بستن
          </button>
        )}
      </div>
    </form>
  );
}

export function DiscountManager({
  discounts,
  products,
  categories,
}: {
  discounts: AdminDiscount[];
  products: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
        <h3 className="mb-1 text-base font-extrabold text-primary">تخفیف جدید</h3>
        <p className="mb-4 text-xs leading-6 text-muted">
          اگر چند تخفیف روی یک کالا فعال باشد، فقط بهترین آن‌ها اعمال می‌شود (تخفیف‌ها روی هم جمع نمی‌شوند). تغییر قیمت در سایت تا ۵ دقیقه طول می‌کشد؛ در سبد و تکمیل خرید فوری است.
        </p>
        <DiscountForm products={products} categories={categories} />
      </div>

      {discounts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted">هنوز تخفیفی تعریف نشده است.</p>
      ) : (
        <ul className="grid gap-3">
          {discounts.map((d) => (
            <li key={d.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-foreground">{d.name}</span>
                  <span className="mt-0.5 block text-xs leading-6 text-muted">
                    {d.kind === "percent" ? `${formatNumber(d.value)}٪` : formatToman(d.value)} روی {d.product_name ? `محصول «${d.product_name}»` : `دستهٔ «${d.category_name}»`}
                    {(d.starts_on || d.ends_on) && <> · {dateRange(d.starts_on, d.ends_on)}</>}
                  </span>
                </span>
                <span className={`rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ${d.running ? "bg-teal-50 text-teal-900" : "bg-slate-100 text-slate-700"}`}>
                  {d.running ? "در حال اجرا" : d.is_active ? "خارج از بازهٔ زمانی" : "غیرفعال"}
                </span>
                {editing !== d.id && (
                  <button type="button" onClick={() => setEditing(d.id)} className={secondary}>
                    ویرایش<span className="sr-only"> {d.name}</span>
                  </button>
                )}
              </div>
              {editing === d.id && (
                <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                  <DiscountForm discount={d} products={products} categories={categories} onDone={() => setEditing(null)} />
                  <DeleteControl id={d.id} label="این تخفیف" action={deleteDiscountAction} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Coupons ----------

function CouponForm({ coupon, onDone }: { coupon?: AdminCoupon; onDone?: () => void }) {
  const [state, action, pending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await saveCouponAction(previous, data);
    if (result.status === "success") onDone?.();
    return result;
  }, idleState);
  const [kind, setKind] = useState<"percent" | "fixed">(coupon?.kind ?? "percent");
  const text = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

  return (
    <form key={coupon ? coupon.id : (state.nonce ?? 0)} onSubmit={submitWith(action)} className="grid gap-4 sm:grid-cols-2">
      {coupon && <input type="hidden" name="id" value={coupon.id} />}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        کد (حروف انگلیسی و عدد)
        <input name="code" dir="ltr" required minLength={3} maxLength={30} pattern="[A-Za-z0-9_\-]{3,30}" title="فقط حروف انگلیسی، عدد، خط تیره و زیرخط (۳ تا ۳۰ نویسه)" placeholder="WINTER20" defaultValue={coupon?.code} disabled={pending} className={`${field} h-11 text-start uppercase`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        نوع
        <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as "percent" | "fixed")} disabled={pending} className={`${field} h-11`}>
          <option value="percent">درصد</option>
          <option value="fixed">مبلغ ثابت (تومان)</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        {kind === "percent" ? "درصد تخفیف (۱ تا ۹۰)" : "مبلغ تخفیف (تومان)"}
        <input name="value" inputMode="numeric" dir="ltr" required defaultValue={text(coupon?.value)} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      {kind === "percent" ? (
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          سقف مبلغ تخفیف (تومان، اختیاری)
          <input name="maxDiscount" inputMode="numeric" dir="ltr" defaultValue={text(coupon?.max_discount_toman)} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
      ) : (
        <span className="hidden sm:block" />
      )}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        حداقل مبلغ سبد (تومان)
        <input name="minCart" inputMode="numeric" dir="ltr" defaultValue={text(coupon?.min_cart_toman ?? 0)} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        سقف کل دفعات استفاده (خالی = نامحدود)
        <input name="maxUses" inputMode="numeric" dir="ltr" defaultValue={text(coupon?.max_uses)} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        سقف استفاده برای هر مشتری (خالی = نامحدود)
        <input name="maxPerCustomer" inputMode="numeric" dir="ltr" defaultValue={coupon ? text(coupon.max_uses_per_customer) : "1"} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      <DateFields startsOn={coupon?.starts_on ?? null} endsOn={coupon?.ends_on ?? null} disabled={pending} />
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold sm:col-span-2">
        <input type="checkbox" name="isActive" defaultChecked={coupon?.is_active ?? true} disabled={pending} className="size-4 accent-teal-700" />
        فعال باشد
      </label>
      <div className="sm:col-span-2">
        <Feedback state={state} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "در حال ذخیره…" : coupon ? "ذخیره" : "افزودن کد"}
        </button>
        {onDone && coupon && (
          <button type="button" onClick={onDone} disabled={pending} className={secondary}>
            بستن
          </button>
        )}
      </div>
    </form>
  );
}

export function CouponManager({ coupons }: { coupons: AdminCoupon[] }) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
        <h3 className="mb-1 text-base font-extrabold text-primary">کد تخفیف جدید</h3>
        <p className="mb-4 text-xs leading-6 text-muted">
          مشتری کد را در صفحهٔ تکمیل خرید وارد می‌کند. در هر سفارش فقط یک کد، روی مبلغ بعد از تخفیف محصول‌ها، اعمال می‌شود. کدی که در سفارش استفاده شده حذف نمی‌شود؛ غیرفعالش کنید.
        </p>
        <CouponForm />
      </div>

      {coupons.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted">هنوز کد تخفیفی ساخته نشده است.</p>
      ) : (
        <ul className="grid gap-3">
          {coupons.map((c) => (
            <li key={c.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  <bdi dir="ltr" className="block font-extrabold text-foreground">{c.code}</bdi>
                  <span className="mt-0.5 block text-xs leading-6 text-muted">
                    {c.kind === "percent" ? `${formatNumber(c.value)}٪${c.max_discount_toman ? ` (حداکثر ${formatToman(c.max_discount_toman)})` : ""}` : formatToman(c.value)}
                    {c.min_cart_toman > 0 && <> · از {formatToman(c.min_cart_toman)} خرید</>} · استفاده‌شده {formatNumber(c.used_count)}
                    {c.max_uses ? ` از ${formatNumber(c.max_uses)}` : ""}
                    {(c.starts_on || c.ends_on) && <> · {dateRange(c.starts_on, c.ends_on)}</>}
                  </span>
                </span>
                <span className={`rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ${c.is_active ? "bg-teal-50 text-teal-900" : "bg-slate-100 text-slate-700"}`}>
                  {c.is_active ? "فعال" : "غیرفعال"}
                </span>
                {editing !== c.id && (
                  <button type="button" onClick={() => setEditing(c.id)} className={secondary}>
                    ویرایش<span className="sr-only"> کد {c.code}</span>
                  </button>
                )}
              </div>
              {editing === c.id && (
                <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                  <CouponForm coupon={c} onDone={() => setEditing(null)} />
                  <DeleteControl id={c.id} label="این کد" action={deleteCouponAction} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

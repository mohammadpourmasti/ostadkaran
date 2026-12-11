"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { deleteCategoryAction, saveCategoryAction } from "@/actions/admin/shop";
import { idleState } from "@/lib/admin/action-state";
import { formatNumber } from "@/lib/admin/format";
import type { AdminCategory } from "@/lib/shop/admin-queries";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40 disabled:opacity-60";
const secondary =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

function submitWith(formAction: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
}

function CategoryForm({ category, onCancel }: { category?: AdminCategory; onCancel?: () => void }) {
  const [state, formAction, pending] = useActionState(saveCategoryAction, idleState);
  const creating = !category;

  return (
    // A new category form is remounted after each success (key), so it empties itself for the next entry.
    <form key={creating ? (state.nonce ?? 0) : category.id} onSubmit={submitWith(formAction)} className="grid gap-4 sm:grid-cols-2">
      {category && <input type="hidden" name="id" value={category.id} />}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        نام دسته
        <input name="name" required minLength={2} maxLength={80} defaultValue={category?.name} placeholder="قطعات لباسشویی" disabled={pending} className={`${field} h-11`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        نامک انگلیسی (در آدرس صفحه)
        <input
          name="slug"
          dir="ltr"
          required
          minLength={2}
          maxLength={80}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          title="فقط حروف کوچک انگلیسی، عدد و خط تیره، بدون فاصله (مثلاً washing-machine-parts)"
          defaultValue={category?.slug}
          placeholder="washing-machine-parts"
          disabled={pending}
          className={`${field} h-11 text-start`}
        />
        <span className="font-normal leading-6">فقط حروف کوچک انگلیسی، عدد و خط تیره، بدون فاصله.</span>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
        توضیح کوتاه (اختیاری، بالای صفحهٔ دسته در سایت)
        <textarea name="description" rows={2} maxLength={1000} defaultValue={category?.description ?? ""} disabled={pending} className={`${field} py-2.5 leading-7`} />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        ترتیب نمایش (عدد کمتر = بالاتر)
        <input name="sortOrder" inputMode="numeric" dir="ltr" defaultValue={String(category?.sort_order ?? 0)} disabled={pending} className={`${field} h-11 text-start`} />
      </label>
      <label className="flex min-h-11 items-center gap-2.5 self-end text-sm font-semibold">
        <input type="checkbox" name="isActive" defaultChecked={category?.is_active ?? true} disabled={pending} className="size-4 accent-teal-700" />
        نمایش در سایت
      </label>

      <div aria-live="polite" className="min-h-5 text-sm sm:col-span-2">
        {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
      </div>

      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        >
          {pending ? "در حال ذخیره…" : creating ? "افزودن دسته" : "ذخیره"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={pending} className={secondary}>
            بستن
          </button>
        )}
      </div>
    </form>
  );
}

function DeleteCategory({ category }: { category: AdminCategory }) {
  const [state, formAction, pending] = useActionState(deleteCategoryAction, idleState);
  const [asking, setAsking] = useState(false);

  if (category.product_count > 0) {
    return <p className="text-xs text-muted">برای حذف، اول {formatNumber(category.product_count)} محصول این دسته را جابه‌جا یا حذف کنید.</p>;
  }

  return (
    <form onSubmit={submitWith(formAction)} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={category.id} />
      {asking ? (
        <>
          <span className="text-sm">دستهٔ «{category.name}» حذف شود؟</span>
          <button
            type="submit"
            autoFocus
            disabled={pending}
            className="inline-flex min-h-11 items-center rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
          >
            {pending ? "…" : "بله، حذف"}
          </button>
          <button type="button" onClick={() => setAsking(false)} disabled={pending} className={secondary}>
            نه
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={`${secondary} text-red-800`}>
          حذف دسته
        </button>
      )}
      {state.status === "error" && <span role="alert" className="w-full text-sm text-red-800">{state.message}</span>}
    </form>
  );
}

export function CategoryManager({ categories }: { categories: AdminCategory[] }) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="new-category" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
        <h2 id="new-category" className="mb-4 text-lg font-extrabold text-primary">
          دستهٔ جدید
        </h2>
        <CategoryForm />
      </section>

      {categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <p className="font-bold text-foreground">هنوز دسته‌ای ساخته نشده است</p>
          <p className="mt-1 text-sm text-muted">مثلاً «قطعات لباسشویی»، «قطعات یخچال» یا «مواد مصرفی ظرفشویی».</p>
        </div>
      ) : (
        <ul className="grid gap-3">
          {categories.map((category) => (
            <li key={category.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-foreground">{category.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    <span dir="ltr">{category.slug}</span> · {formatNumber(category.product_count)} محصول · ترتیب {formatNumber(category.sort_order)}
                  </span>
                </span>
                <span className={`rounded-full px-2.5 py-1 text-[0.7rem] font-semibold ${category.is_active ? "bg-teal-50 text-teal-900" : "bg-slate-100 text-slate-700"}`}>
                  {category.is_active ? "نمایش در سایت" : "پنهان"}
                </span>
                {editing !== category.id && (
                  <button type="button" onClick={() => setEditing(category.id)} className={secondary}>
                    ویرایش
                  </button>
                )}
              </div>
              {editing === category.id && (
                <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                  <CategoryForm category={category} onCancel={() => setEditing(null)} />
                  <DeleteCategory category={category} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { deleteAddressAction, saveAddressAction, setDefaultAddressAction } from "@/actions/customer/account";
import { idleState, type ActionState } from "@/lib/admin/action-state";
import { formatMobile } from "@/lib/customer/validation";

export type CustomerAddress = {
  id: string;
  label: string | null;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address_line: string;
  postal_code: string;
  is_default: boolean;
};

const field =
  "h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40 disabled:opacity-60";
const secondary =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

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

function AddressForm({ address, onDone }: { address?: CustomerAddress; onDone?: () => void }) {
  const [state, action, pending] = useActionState(async (previous: ActionState, data: FormData) => {
    const result = await saveAddressAction(previous, data);
    if (result.status === "success") onDone?.();
    return result;
  }, idleState);

  return (
    <form key={address ? address.id : (state.nonce ?? 0)} onSubmit={submitWith(action)} className="grid gap-4 sm:grid-cols-2">
      {address && <input type="hidden" name="id" value={address.id} />}
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        عنوان (اختیاری)
        <input name="label" maxLength={40} defaultValue={address?.label ?? ""} placeholder="خانه، محل کار…" disabled={pending} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        نام گیرنده
        <input name="recipientName" required minLength={2} maxLength={80} autoComplete="name" defaultValue={address?.recipient_name} disabled={pending} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        موبایل گیرنده
        <input
          name="recipientPhone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          dir="ltr"
          required
          placeholder="09123456789"
          defaultValue={address?.recipient_phone}
          disabled={pending}
          className={`${field} text-start`}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        کد پستی ۱۰ رقمی
        <input
          name="postalCode"
          inputMode="numeric"
          autoComplete="postal-code"
          dir="ltr"
          required
          maxLength={12}
          placeholder="3814756981"
          defaultValue={address?.postal_code}
          disabled={pending}
          className={`${field} text-start`}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        استان
        <input name="province" required maxLength={40} autoComplete="address-level1" defaultValue={address?.province ?? ""} disabled={pending} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        شهر
        <input name="city" required maxLength={60} autoComplete="address-level2" defaultValue={address?.city ?? ""} disabled={pending} className={field} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted sm:col-span-2">
        نشانی کامل (خیابان، کوچه، پلاک، واحد)
        <textarea
          name="addressLine"
          required
          minLength={10}
          maxLength={300}
          rows={3}
          autoComplete="street-address"
          defaultValue={address?.address_line}
          disabled={pending}
          className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-base leading-8 text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40"
        />
      </label>
      {!address?.is_default && (
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" name="isDefault" disabled={pending} className="size-4 accent-teal-700" />
          نشانی پیش‌فرض برای ارسال
        </label>
      )}
      <div className="sm:col-span-2">
        <Feedback state={state} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        >
          {pending ? "در حال ذخیره…" : address ? "ذخیرهٔ نشانی" : "افزودن نشانی"}
        </button>
        {onDone && address && (
          <button type="button" onClick={onDone} disabled={pending} className={secondary}>
            بستن
          </button>
        )}
      </div>
    </form>
  );
}

function AddressActions({ address }: { address: CustomerAddress }) {
  const [deleteState, deleteAction, deleting] = useActionState(deleteAddressAction, idleState);
  const [defaultState, defaultAction, settingDefault] = useActionState(setDefaultAddressAction, idleState);
  const [asking, setAsking] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {!address.is_default && (
          <form onSubmit={submitWith(defaultAction)}>
            <input type="hidden" name="id" value={address.id} />
            <button type="submit" disabled={settingDefault} className={secondary}>
              پیش‌فرض شود<span className="sr-only"> (نشانی {address.label || address.city})</span>
            </button>
          </form>
        )}
        {asking ? (
          <form onSubmit={submitWith(deleteAction)} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={address.id} />
            <span className="text-sm">این نشانی حذف شود؟</span>
            <button
              type="submit"
              autoFocus
              disabled={deleting}
              className="inline-flex min-h-11 items-center rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
            >
              بله، حذف
            </button>
            <button type="button" onClick={() => setAsking(false)} className={secondary}>
              نه
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className={`${secondary} text-red-800`}>
            حذف<span className="sr-only"> نشانی {address.label || address.city}</span>
          </button>
        )}
      </div>
      {deleteState.status === "error" && <p role="alert" className="text-sm text-red-800">{deleteState.message}</p>}
      {defaultState.status === "error" && <p role="alert" className="text-sm text-red-800">{defaultState.message}</p>}
    </div>
  );
}

export function AddressManager({ addresses }: { addresses: CustomerAddress[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const full = addresses.length >= 10;

  return (
    <div className="flex flex-col gap-5">
      {addresses.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted">هنوز نشانی ثبت نکرده‌اید.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {addresses.map((address) => (
            <li key={address.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
              {editing === address.id ? (
                <AddressForm address={address} onDone={() => setEditing(null)} />
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-foreground">{address.label || address.city}</span>
                    {address.is_default && (
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-900">پیش‌فرض</span>
                    )}
                  </div>
                  <p className="text-sm leading-7 text-foreground/90">
                    {address.province}، {address.city}، {address.address_line}
                  </p>
                  <p className="text-xs text-muted">
                    گیرنده: {address.recipient_name} · <bdi dir="ltr">{formatMobile(address.recipient_phone)}</bdi> · کد پستی{" "}
                    <bdi dir="ltr">{address.postal_code}</bdi>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setEditing(address.id)} className={secondary}>
                      ویرایش<span className="sr-only"> نشانی {address.label || address.city}</span>
                    </button>
                    <AddressActions address={address} />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="new-address" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
        <h2 id="new-address" className="mb-4 text-lg font-extrabold text-primary">
          نشانی جدید
        </h2>
        {full ? <p className="text-sm text-muted">به سقف ۱۰ نشانی رسیده‌اید؛ برای نشانی تازه، یکی را حذف کنید.</p> : <AddressForm />}
      </section>
    </div>
  );
}

"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  attachProductImageAction,
  deleteProductImageAction,
  reorderProductImagesAction,
  requestProductImageUploadAction,
  updateProductImageAction,
} from "@/actions/admin/shop";
import { idleState, type ActionState } from "@/lib/admin/action-state";
import { MAX_IMAGES_PER_PRODUCT, PRODUCT_IMAGE_BUCKET, productImageUrl } from "@/lib/shop/config";
import { loadBitmap, prepareForUpload, renderEdited, type EditOptions } from "@/lib/shop/image-processing";
import type { AdminProductImage } from "@/lib/shop/admin-queries";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40 disabled:opacity-60";
const smallButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";

function Message({ state }: { state: ActionState }) {
  return (
    <div aria-live="polite" className="min-h-5 text-sm">
      {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
      {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
    </div>
  );
}

// ---------- Add photo: choose, rotate / crop, upload ----------

function PhotoEditor({ productId, onDone }: { productId: string; onDone: (state: ActionState) => void }) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [options, setOptions] = useState<EditOptions>({ rotation: 0, square: false });
  const [alt, setAlt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "reading" | "uploading">("");
  const previewRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const host = previewRef.current;
    if (!host) return;
    host.replaceChildren();
    if (!bitmap) return;
    const canvas = renderEdited(bitmap, options, 480);
    canvas.className = "mx-auto max-h-72 w-auto max-w-full rounded-xl border border-border bg-white";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "پیش‌نمایش عکس پس از ویرایش");
    host.append(canvas);
  }, [bitmap, options]);

  useEffect(() => () => bitmap?.close(), [bitmap]);

  async function choose(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("فقط فایل عکس (JPG، PNG یا WebP) انتخاب کنید.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("حجم فایل بیش از ۲۵ مگابایت است.");
      return;
    }
    setBusy("reading");
    try {
      setBitmap(await loadBitmap(file));
      setOptions({ rotation: 0, square: false });
    } catch {
      setError("این عکس در مرورگر باز نشد. اگر عکس HEIC آیفون است، آن را به JPG تبدیل کنید.");
    } finally {
      setBusy("");
    }
  }

  function reset() {
    setBitmap(null);
    setAlt("");
    setError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  async function upload() {
    if (!bitmap) return;
    setBusy("uploading");
    setError("");
    try {
      const prepared = await prepareForUpload(bitmap, options);
      const ticket = await requestProductImageUploadAction(productId, prepared.format);
      if (!ticket.ok) {
        setError(ticket.message);
        return;
      }

      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) {
        setError("تنظیمات Supabase در سایت کامل نیست.");
        return;
      }
      const storage = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
      const { error: uploadError } = await storage
        .from(PRODUCT_IMAGE_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, prepared.blob, {
          contentType: prepared.format === "webp" ? "image/webp" : "image/jpeg",
          // 7 days: long enough for the CDN, short enough that a deleted photo stops being served soon.
          cacheControl: "604800",
        });
      if (uploadError) {
        setError("آپلود عکس انجام نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.");
        return;
      }

      const result = await attachProductImageAction({
        productId,
        path: ticket.path,
        alt,
        width: prepared.width,
        height: prepared.height,
      });
      if (result.status === "error") {
        setError(result.message ?? "ثبت عکس انجام نشد.");
        return;
      }
      reset();
      onDone(result);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message === "image_too_large"
          ? "عکس حتی پس از فشرده‌سازی بیش از ۲ مگابایت است؛ عکس کوچک‌تری انتخاب کنید."
          : "آماده‌سازی عکس انجام نشد. دوباره تلاش کنید.",
      );
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-dashed border-border p-4">
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        انتخاب عکس (JPG، PNG یا WebP)
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => choose(event.target.files?.[0])}
          disabled={busy !== ""}
          className="text-sm file:me-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-primary file:px-4 file:text-sm file:font-bold file:text-white"
        />
        <span className="font-normal leading-6">
          عکس پیش از آپلود در همین مرورگر کوچک (حداکثر ۱۶۰۰ پیکسل) و فشرده می‌شود. پس‌زمینهٔ سفید و نور یکنواخت بهترین نتیجه را می‌دهد.
        </span>
      </label>

      {busy === "reading" && <p className="text-sm text-muted">در حال باز کردن عکس…</p>}

      {bitmap && (
        <>
          <div ref={previewRef} />
          <div className="flex flex-wrap gap-2" role="group" aria-label="ویرایش عکس">
            <button
              type="button"
              className={smallButton}
              disabled={busy !== ""}
              onClick={() => setOptions((o) => ({ ...o, rotation: (((o.rotation + 270) % 360) as EditOptions["rotation"]) }))}
            >
              ↺ چرخش به چپ
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={busy !== ""}
              onClick={() => setOptions((o) => ({ ...o, rotation: (((o.rotation + 90) % 360) as EditOptions["rotation"]) }))}
            >
              ↻ چرخش به راست
            </button>
            <label className={`${smallButton} gap-2`}>
              <input
                type="checkbox"
                checked={options.square}
                onChange={(event) => setOptions((o) => ({ ...o, square: event.target.checked }))}
                disabled={busy !== ""}
                className="size-4 accent-teal-700"
              />
              برش مربعی از وسط
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
            توضیح عکس برای نابینایان و گوگل (اختیاری)
            <input value={alt} onChange={(event) => setAlt(event.target.value)} maxLength={160} disabled={busy !== ""} placeholder="مثلاً: نمای روبه‌روی لاستیک درب لباسشویی" className={`${field} h-11`} />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={upload}
              disabled={busy !== ""}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
            >
              {busy === "uploading" ? "در حال آپلود…" : "آپلود عکس"}
            </button>
            <button type="button" onClick={reset} disabled={busy !== ""} className={smallButton}>
              انصراف
            </button>
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- Existing photos ----------

function AltForm({ productId, image }: { productId: string; image: AdminProductImage }) {
  const [state, formAction, pending] = useActionState(updateProductImageAction, idleState);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
      <input type="hidden" name="imageId" value={image.id} />
      <input type="hidden" name="productId" value={productId} />
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        توضیح عکس
        <span className="flex gap-2">
          <input name="alt" defaultValue={image.alt ?? ""} maxLength={160} disabled={pending} className={`${field} h-11 min-w-0 flex-1`} />
          <button type="submit" disabled={pending} className={smallButton}>
            {pending ? "…" : "ذخیره"}
          </button>
        </span>
      </label>
      {state.status === "error" && <span role="alert" className="text-xs text-red-800">{state.message}</span>}
      {state.status === "success" && <span className="text-xs text-teal-800">ذخیره شد.</span>}
    </form>
  );
}

export function ProductImages({ productId, productName, images }: { productId: string; productName: string; images: AdminProductImage[] }) {
  const router = useRouter();
  const [pending, startAction] = useTransition();
  const [state, setState] = useState<ActionState>(idleState);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const full = images.length >= MAX_IMAGES_PER_PRODUCT;

  function run(action: () => Promise<ActionState>) {
    startAction(async () => {
      const result = await action();
      setState(result);
      setConfirmDelete(null);
      router.refresh();
    });
  }

  function move(index: number, delta: -1 | 1) {
    const ids = images.map((image) => image.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    run(() => reorderProductImagesAction(productId, ids));
  }

  return (
    <div className="flex flex-col gap-4">
      {images.length === 0 ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">این محصول هنوز عکس ندارد. اولین عکس، عکس اصلی محصول در سایت می‌شود.</p>
      ) : (
        // One column inside the 24rem sidebar on wide screens; two columns only when the section is full width.
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          {images.map((image, index) => (
            <li key={image.id} className="flex flex-col gap-3 rounded-xl border border-border p-3">
              <div className="relative aspect-square overflow-hidden rounded-lg bg-white">
                <Image
                  src={productImageUrl(image.storage_path)}
                  alt={image.alt || `${productName}، عکس ${index + 1}`}
                  fill
                  sizes="(min-width: 640px) 320px, 90vw"
                  unoptimized
                  className="object-contain"
                />
                {index === 0 && (
                  <span className="absolute start-2 top-2 rounded-full bg-primary px-2.5 py-1 text-[0.7rem] font-bold text-white">عکس اصلی</span>
                )}
              </div>

              <AltForm productId={productId} image={image} />

              <div className="flex flex-wrap gap-2">
                <button type="button" className={smallButton} disabled={pending || index === 0} onClick={() => move(index, -1)} aria-label={`جلوتر: جابه‌جایی عکس ${index + 1}`}>
                  → جلوتر
                </button>
                <button
                  type="button"
                  className={smallButton}
                  disabled={pending || index === images.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={`عقب‌تر: جابه‌جایی عکس ${index + 1}`}
                >
                  عقب‌تر ←
                </button>
                {confirmDelete === image.id ? (
                  <>
                    <button
                      type="button"
                      autoFocus
                      disabled={pending}
                      onClick={() => run(() => deleteProductImageAction(productId, image.id))}
                      className="inline-flex min-h-11 items-center rounded-xl bg-red-700 px-3 text-xs font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                    >
                      بله، حذف شود
                    </button>
                    <button type="button" className={smallButton} disabled={pending} onClick={() => setConfirmDelete(null)}>
                      نه
                    </button>
                  </>
                ) : (
                  <button type="button" className={`${smallButton} text-red-800`} disabled={pending} onClick={() => setConfirmDelete(image.id)}>
                    حذف
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      <Message state={state} />

      {full ? (
        <p className="text-sm text-muted">به سقف ۸ عکس رسیده‌اید؛ برای عکس جدید، یکی را حذف کنید.</p>
      ) : (
        <PhotoEditor productId={productId} onDone={(result) => { setState(result); router.refresh(); }} />
      )}
    </div>
  );
}

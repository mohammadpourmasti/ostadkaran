"use client";

import Image from "next/image";
import { useState } from "react";
import type { PublicImage } from "@/lib/shop/catalog";
import { productImageUrl } from "@/lib/shop/config";

export function ProductGallery({ images, name }: { images: PublicImage[]; name: string }) {
  const [current, setCurrent] = useState(0);

  if (images.length === 0) {
    return <div className="flex aspect-square items-center justify-center rounded-2xl border border-border bg-white text-sm text-muted">بدون عکس</div>;
  }

  const image = images[Math.min(current, images.length - 1)];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-square overflow-hidden rounded-2xl border border-border bg-white">
        <Image
          src={productImageUrl(image.storage_path)}
          alt={image.alt || name}
          fill
          priority
          sizes="(min-width: 1024px) 520px, 100vw"
          className="object-contain p-4"
        />
      </div>
      {images.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="عکس‌های محصول">
          {images.map((thumb, index) => (
            <li key={thumb.storage_path} className="shrink-0">
              <button
                type="button"
                onClick={() => setCurrent(index)}
                aria-label={`نمایش عکس ${index + 1} از ${images.length}`}
                aria-pressed={index === current}
                className={`relative block size-16 overflow-hidden rounded-xl border-2 bg-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:size-20 ${
                  index === current ? "border-accent-strong" : "border-border hover:border-muted"
                }`}
              >
                <Image src={productImageUrl(thumb.storage_path)} alt="" fill sizes="80px" className="object-contain p-1" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

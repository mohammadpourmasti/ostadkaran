// In-browser photo preparation for product uploads. Client only (uses canvas and createImageBitmap).
// The photo is rotated, optionally cropped to a square, shrunk to MAX_IMAGE_EDGE and re-encoded, so the server
// never processes originals and a 12 MB phone photo becomes a ~150-400 KB file before it leaves the device.

import { MAX_IMAGE_BYTES, MAX_IMAGE_EDGE } from "./config";

export type EditOptions = { rotation: 0 | 90 | 180 | 270; square: boolean };

export type PreparedImage = { blob: Blob; format: "webp" | "jpg"; width: number; height: number };

export async function loadBitmap(file: File): Promise<ImageBitmap> {
  // "from-image" applies the camera's EXIF orientation, so phone photos are not sideways.
  return createImageBitmap(file, { imageOrientation: "from-image" });
}

/** Draws the edited photo on a canvas no larger than maxEdge (used for both the preview and the upload). */
export function renderEdited(bitmap: ImageBitmap, options: EditOptions, maxEdge: number): HTMLCanvasElement {
  const turned = options.rotation === 90 || options.rotation === 270;
  const srcW = bitmap.width;
  const srcH = bitmap.height;

  // Crop rectangle in source pixels (centre square when requested).
  const side = Math.min(srcW, srcH);
  const crop = options.square
    ? { x: (srcW - side) / 2, y: (srcH - side) / 2, w: side, h: side }
    : { x: 0, y: 0, w: srcW, h: srcH };

  const outW0 = turned ? crop.h : crop.w;
  const outH0 = turned ? crop.w : crop.h;
  const scale = Math.min(1, maxEdge / Math.max(outW0, outH0));
  const outW = Math.max(1, Math.round(outW0 * scale));
  const outH = Math.max(1, Math.round(outH0 * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");

  ctx.fillStyle = "#ffffff"; // JPEG has no transparency: transparent PNG areas become white, not black.
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingQuality = "high";
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((options.rotation * Math.PI) / 180);
  const drawW = (turned ? outH : outW);
  const drawH = (turned ? outW : outH);
  ctx.drawImage(bitmap, crop.x, crop.y, crop.w, crop.h, -drawW / 2, -drawH / 2, drawW, drawH);
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Encodes as WebP (JPEG if the browser cannot encode WebP), lowering quality until it fits MAX_IMAGE_BYTES. */
export async function prepareForUpload(bitmap: ImageBitmap, options: EditOptions): Promise<PreparedImage> {
  const canvas = renderEdited(bitmap, options, MAX_IMAGE_EDGE);

  for (const quality of [0.82, 0.72, 0.6]) {
    let blob = await toBlob(canvas, "image/webp", quality);
    let format: PreparedImage["format"] = "webp";
    // Browsers without a WebP encoder silently return PNG instead.
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob(canvas, "image/jpeg", quality);
      format = "jpg";
    }
    if (!blob) break;
    if (blob.size <= MAX_IMAGE_BYTES) return { blob, format, width: canvas.width, height: canvas.height };
  }
  throw new Error("image_too_large");
}

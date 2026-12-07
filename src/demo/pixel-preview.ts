import type { Box } from "../lib/image";
import type { AuditTrace } from "./types";

type Rect = { left: number; top: number; width: number; height: number };

function context(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Image preview is unavailable in this browser.");
  return { canvas, ctx };
}

export async function normalizedUpload(file: File): Promise<File> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    const scale = Math.min(1, 1568 / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const { canvas, ctx } = context(Math.max(280, width), Math.max(280, height));
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, Math.floor((canvas.width - width) / 2), Math.floor((canvas.height - height) / 2), width, height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("This screenshot could not be prepared.");
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.png`, { type: "image/png" });
  } finally { URL.revokeObjectURL(source); }
}

function paddedRegion(target: Rect, width: number, height: number): Rect {
  const cropWidth = Math.min(width, Math.max(Math.ceil(width * 0.30), Math.ceil(target.width * 1.4)));
  const cropHeight = Math.min(height, Math.max(Math.ceil(height * 0.15), Math.ceil(target.height * 1.4)));
  return {
    left: Math.max(0, Math.min(width - cropWidth, target.left - Math.floor((cropWidth - target.width) / 2))),
    top: Math.max(0, Math.min(height - cropHeight, target.top - Math.floor((cropHeight - target.height) / 2))),
    width: cropWidth,
    height: cropHeight,
  };
}

function zoomPreview(image: HTMLImageElement, target: Rect, width: number, height: number) {
  const crop = paddedRegion(target, width, height);
  const scale = Math.min(2, 1568 / Math.max(crop.width, crop.height));
  const scaledWidth = Math.round(crop.width * scale);
  const scaledHeight = Math.round(crop.height * scale);
  const { canvas, ctx } = context(Math.max(280, scaledWidth), Math.max(280, scaledHeight));
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, crop.left, crop.top, crop.width, crop.height,
    Math.floor((canvas.width - scaledWidth) / 2), Math.floor((canvas.height - scaledHeight) / 2), scaledWidth, scaledHeight);
  return canvas.toDataURL("image/png");
}

const linear = Array.from({ length: 256 }, (_, value) => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: number[]) => 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b];
const hex = (rgb: number[]) => `#${rgb.map(value => value.toString(16).padStart(2, "0")).join("")}`;

function sampleSwatches(image: HTMLImageElement, target: Rect, contrast: number) {
  const { left, top, width, height } = target;
  const { ctx } = context(width, height);
  ctx.drawImage(image, left, top, width, height, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const buckets = new Map<number, { count: number; rgb: number[] }>();
  let mode: { count: number; rgb: number[] } | undefined;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x !== 0 && x !== width - 1 && y !== 0 && y !== height - 1) continue;
      const at = (y * width + x) * 4;
      const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const bucket = buckets.get(key) ?? { count: 0, rgb: [0, 0, 0] };
      bucket.count++;
      bucket.rgb[0] += r;
      bucket.rgb[1] += g;
      bucket.rgb[2] += b;
      buckets.set(key, bucket);
      if (!mode || bucket.count > mode.count) mode = bucket;
    }
  }
  if (!mode) return null;
  const background = mode.rgb.map(channel => Math.round(channel / mode.count));
  const bg = luminance(background);
  let foreground: number[] | null = null;
  let distance = Infinity;
  for (let at = 0; at < data.length; at += 4) {
    const rgb = [data[at], data[at + 1], data[at + 2]];
    if (Math.max(...rgb.map((channel, index) => Math.abs(channel - background[index]))) < 8) continue;
    const fg = luminance(rgb);
    const difference = Math.abs((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) - contrast);
    if (difference < distance) { foreground = rgb; distance = difference; }
    if (distance < 1e-8) break;
  }
  return foreground ? { background: hex(background), foreground: hex(foreground) } : null;
}

export async function loadPixelPreview(src: string, trace: AuditTrace) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const math = trace.deterministicMath;
  if (image.naturalWidth !== math.imageWidth || image.naturalHeight !== math.imageHeight) throw new Error("Preview dimensions differ from the audited image.");
  return {
    zoom: trace.zoomPassTriggered && math.disclosurePixels ? zoomPreview(image, math.disclosurePixels, math.imageWidth, math.imageHeight) : null,
    swatches: math.finalDisclosurePixels && math.wcagContrastRatio !== null ? sampleSwatches(image, math.finalDisclosurePixels, math.wcagContrastRatio) : null,
  };
}

export function normalizedRect(pixels: Rect | null, width: number, height: number): Box | null {
  return pixels ? { left: pixels.left / width, right: (pixels.left + pixels.width) / width,
    top: pixels.top / height, bottom: (pixels.top + pixels.height) / height } : null;
}

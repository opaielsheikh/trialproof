import sharp, { type Region } from "sharp";

export const IMAGE_LIMITS = {
  minSide: 280,
  maxSide: 1568,
  uploadBytes: 16 * 1024 * 1024,
  decodePixels: 40_000_000,
} as const;

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface NormalizedImage {
  buffer: Buffer;
  width: number;
  height: number;
}

export async function normalizeImage(input: Buffer, magnify = false): Promise<NormalizedImage & { content: Region }> {
  if (!input.length || input.length > IMAGE_LIMITS.uploadBytes) {
    throw new RangeError("Expected an image between 1 byte and 16 MiB");
  }
  const source = sharp(input, { pages: 1, limitInputPixels: IMAGE_LIMITS.decodePixels });
  const metadata = await source.metadata();
  if (((metadata.pages ?? 1) > 1 && metadata.format !== "webp") || metadata.format === "svg") {
    throw new TypeError("Expected a still raster image");
  }
  const maxSide = magnify ? Math.min(IMAGE_LIMITS.maxSide, 2 * Math.max(metadata.width, metadata.height)) : IMAGE_LIMITS.maxSide;
  const { data, info } = await source
    .autoOrient()
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: !magnify })
    .toColourspace("srgb")
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer({ resolveWithObject: true });

  const padWidth = Math.max(0, IMAGE_LIMITS.minSide - info.width);
  const padHeight = Math.max(0, IMAGE_LIMITS.minSide - info.height);
  const left = Math.floor(padWidth / 2);
  const top = Math.floor(padHeight / 2);
  const content = { left, top, width: info.width, height: info.height };
  const buffer = padWidth === 0 && padHeight === 0 ? data : await sharp(data)
    .extend({ left, right: padWidth - left, top, bottom: padHeight - top, background: "#ffffff" })
    .png()
    .toBuffer();
  return { buffer, width: info.width + padWidth, height: info.height + padHeight, content };
}

export function isBox(value: unknown): value is Box {
  if (!value || typeof value !== "object") return false;
  const { top, bottom, left, right } = value as Partial<Box>;
  return typeof top === "number" && typeof bottom === "number" &&
    typeof left === "number" && typeof right === "number" &&
    top >= 0 && top < bottom && bottom <= 1 && left >= 0 && left < right && right <= 1;
}

export function boxToPixels(box: Box, width: number, height: number): Region {
  if (!isBox(box)) throw new RangeError("Invalid normalized box");
  const left = Math.floor(box.left * width);
  const top = Math.floor(box.top * height);
  return {
    left,
    top,
    width: Math.ceil(box.right * width) - left,
    height: Math.ceil(box.bottom * height) - top,
  };
}

const area = (region: Region) => region.width * region.height;

async function extractPaddedCrop(buffer: Buffer, box: Box, minWidthFrac = 0.30, minHeightFrac = 0.15) {
  if (!(minWidthFrac > 0 && minWidthFrac <= 1 && minHeightFrac > 0 && minHeightFrac <= 1)) {
    throw new RangeError("Crop fractions must be above 0 and at most 1");
  }
  const source = sharp(buffer);
  const { width, height } = await source.metadata();
  const target = boxToPixels(box, width, height);
  const cropWidth = Math.min(width, Math.max(Math.ceil(width * minWidthFrac), Math.ceil(target.width * 1.4)));
  const cropHeight = Math.min(height, Math.max(Math.ceil(height * minHeightFrac), Math.ceil(target.height * 1.4)));
  const left = Math.max(0, Math.min(width - cropWidth, target.left - Math.floor((cropWidth - target.width) / 2)));
  const top = Math.max(0, Math.min(height - cropHeight, target.top - Math.floor((cropHeight - target.height) / 2)));
  const region = { left, top, width: cropWidth, height: cropHeight };
  return { buffer: await source.extract(region).png().toBuffer(), region, width, height };
}

export async function cropWithPadding(buffer: Buffer, box: Box, minWidthFrac = 0.30, minHeightFrac = 0.15) {
  return (await extractPaddedCrop(buffer, box, minWidthFrac, minHeightFrac)).buffer;
}

export async function prepareZoomCrop(buffer: Buffer, box: Box) {
  const crop = await extractPaddedCrop(buffer, box);
  const image = await normalizeImage(crop.buffer, true);
  const { content } = image;
  const clamp = (value: number) => Math.min(1, Math.max(0, value));

  function toFullImage(zoomBox: Box): Box | null {
    const mapX = (edge: number) => (crop.region.left + crop.region.width *
      clamp((edge * image.width - content.left) / content.width)) / crop.width;
    const mapY = (edge: number) => (crop.region.top + crop.region.height *
      clamp((edge * image.height - content.top) / content.height)) / crop.height;
    const mapped = {
      left: mapX(zoomBox.left), right: mapX(zoomBox.right), top: mapY(zoomBox.top), bottom: mapY(zoomBox.bottom),
    };
    return isBox(mapped) ? mapped : null;
  }

  return { buffer: image.buffer, toFullImage, region: crop.region };
}

const linearRgb = Array.from({ length: 256 }, (_, value) => {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});

type Rgb = readonly [number, number, number];

const luminance = (red: number, green: number, blue: number) =>
  0.2126 * linearRgb[red] + 0.7152 * linearRgb[green] + 0.0722 * linearRgb[blue];

const colorBin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

function dominantBackground(data: Buffer, channels: number, excluded: Uint8Array): { rgb: Rgb; sampledPixels: number } | null {
  const counts = new Uint32Array(1 << 15);
  let mode = 0;
  let sampledPixels = 0;
  for (let pixel = 0; pixel < excluded.length; pixel++) {
    if (excluded[pixel]) continue;
    sampledPixels++;
    const offset = pixel * channels;
    const bin = colorBin(data[offset], data[offset + 1], data[offset + 2]);
    if (++counts[bin] > counts[mode]) mode = bin;
  }
  if (!sampledPixels) return null;
  const samples = counts[mode];
  let backgroundSupport = 0;
  const [modeR, modeG, modeB] = [mode >> 10, (mode >> 5) & 31, mode & 31];
  for (let r = Math.max(0, modeR - 1); r <= Math.min(31, modeR + 1); r++) {
    for (let g = Math.max(0, modeG - 1); g <= Math.min(31, modeG + 1); g++) {
      for (let b = Math.max(0, modeB - 1); b <= Math.min(31, modeB + 1); b++) backgroundSupport += counts[(r << 10) | (g << 5) | b];
    }
  }
  if (backgroundSupport < sampledPixels / 3) return null;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let pixel = 0; pixel < excluded.length; pixel++) {
    if (excluded[pixel]) continue;
    const offset = pixel * channels;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    if (colorBin(r, g, b) !== mode) continue;
    red += r;
    green += g;
    blue += b;
  }
  return { rgb: [Math.round(red / samples), Math.round(green / samples), Math.round(blue / samples)], sampledPixels };
}

const CTA_EXCLUSION_PAD_PX = 2;

export async function measureInkMetrics(buffer: Buffer, box: Box, ctaPixels?: Region | null) {
  const source = sharp(buffer);
  const { width, height } = await source.metadata();
  const region = boxToPixels(box, width, height);
  const { data, info } = await source.extract(region).toColourspace("srgb").flatten({ background: "#ffffff" })
    .raw().toBuffer({ resolveWithObject: true });
  const mask = new Uint8Array(info.width * info.height);
  if (ctaPixels) {
    const left = Math.max(0, ctaPixels.left - region.left - CTA_EXCLUSION_PAD_PX);
    const top = Math.max(0, ctaPixels.top - region.top - CTA_EXCLUSION_PAD_PX);
    const right = Math.min(info.width, ctaPixels.left + ctaPixels.width - region.left + CTA_EXCLUSION_PAD_PX);
    const bottom = Math.min(info.height, ctaPixels.top + ctaPixels.height - region.top + CTA_EXCLUSION_PAD_PX);
    if (left < right) {
      for (let y = top; y < bottom; y++) mask.fill(1, y * info.width + left, y * info.width + right);
    }
  }
  const backgroundSample = dominantBackground(data, info.channels, mask);
  if (backgroundSample === null) return null;
  const { rgb: background, sampledPixels } = backgroundSample;
  const backgroundLight = luminance(...background);
  let inkPixels = 0;
  let neutralStrokes = 0;
  for (let pixel = 0; pixel < mask.length; pixel++) {
    // Reuse the exclusion mask for ink. Excluded button pixels are always left as non-ink.
    if (mask[pixel]) {
      mask[pixel] = 0;
      continue;
    }
    const offset = pixel * info.channels;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const difference = Math.max(
      Math.abs(r - background[0]), Math.abs(g - background[1]), Math.abs(b - background[2]),
    );
    if (difference < 8) continue;
    const brightest = Math.max(r, g, b);
    const chroma = brightest - Math.min(r, g, b);
    const saturated = chroma >= 48 && chroma >= brightest * 0.35;
    mask[pixel] = saturated ? 2 : 1;
    inkPixels++;
    if (!saturated && difference >= 20) neutralStrokes++;
  }
  const preferNeutral = neutralStrokes >= Math.max(12, sampledPixels * 0.01, inkPixels * 0.12);
  // Keep the entire CTA geometry here; the neutral-text preference applies to contrast sampling.

  let left = info.width;
  let right = -1;
  let top = info.height;
  let bottom = -1;
  const rowStrokes: { contrast: number; offset: number }[] = [];
  for (let y = 0; y < info.height; y++) {
    const strokes: typeof rowStrokes = [];
    for (let x = 0; x < info.width; x++) {
      const pixel = y * info.width + x;
      if (!mask[pixel]) continue;
      // A disconnected speck cannot extend the measured text bounds.
      if (!(x > 0 && mask[pixel - 1]) && !(x + 1 < info.width && mask[pixel + 1]) &&
          !(y > 0 && mask[pixel - info.width]) && !(y + 1 < info.height && mask[pixel + info.width])) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (preferNeutral && mask[pixel] === 2) continue;
      const offset = pixel * info.channels;
      const light = luminance(data[offset], data[offset + 1], data[offset + 2]);
      strokes.push({ contrast: (Math.max(light, backgroundLight) + 0.05) / (Math.min(light, backgroundLight) + 0.05), offset });
    }
    if (strokes.length < 3) continue;
    // Skip faint antialiased edges while retaining the contrast of ordinary strokes.
    strokes.sort((a, b) => a.contrast - b.contrast);
    rowStrokes.push(strokes[Math.ceil(strokes.length * 0.9) - 1]);
  }
  if (right < left) return null;

  const inkBounds = { left: region.left + left, top: region.top + top, width: right - left + 1, height: bottom - top + 1 };
  rowStrokes.sort((a, b) => a.contrast - b.contrast);
  // Weak antialiasing and background variation can dominate the weakest rows in a tight box.
  const stroke = rowStrokes[Math.floor((rowStrokes.length - 1) * 0.70)];
  const foregroundRgb: Rgb | null = stroke ? [data[stroke.offset], data[stroke.offset + 1], data[stroke.offset + 2]] : null;
  return {
    inkBounds,
    inkHeightPx: inkBounds.height,
    tightInkAreaPx: area(inkBounds),
    wcagContrastRatio: stroke?.contrast ?? null,
    foregroundRgb,
    backgroundRgb: background,
  };
}

export async function measureDisclosure(image: NormalizedImage, cta: Box | null, disclosure: Box | null) {
  const ctaPixels = cta && boxToPixels(cta, image.width, image.height);
  const disclosurePixels = disclosure && boxToPixels(disclosure, image.width, image.height);
  const [ctaInk, disclosureInk] = await Promise.all([
    cta && measureInkMetrics(image.buffer, cta),
    disclosure && measureInkMetrics(image.buffer, disclosure, ctaPixels),
  ]);
  const rawBoxAreaFraction = disclosurePixels ? area(disclosurePixels) / (image.width * image.height) : null;
  const rawBoxAreaRatio = ctaPixels && disclosurePixels ? area(disclosurePixels) / area(ctaPixels) : null;
  return {
    imageWidth: image.width,
    imageHeight: image.height,
    ctaPixels,
    disclosurePixels,
    ctaInk,
    disclosureInk,
    disclosureImageFraction: rawBoxAreaFraction,
    areaRatio: rawBoxAreaRatio,
    rawBoxAreaFraction,
    rawBoxAreaRatio,
    rawWcagContrastRatio: disclosureInk?.wcagContrastRatio ?? null,
    wcagContrastRatio: disclosureInk?.wcagContrastRatio ?? null,
  };
}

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
  const source = sharp(input, { limitInputPixels: IMAGE_LIMITS.decodePixels });
  const metadata = await source.metadata();
  if ((metadata.pages ?? 1) > 1 || metadata.format === "svg") {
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

function borderBackground(data: Buffer, width: number, height: number, channels: number): Rgb | null {
  const colors = new Map<number, { count: number; red: number; green: number; blue: number }>();
  let samples = 0;
  let mode: { count: number; red: number; green: number; blue: number } | undefined;
  function sample(x: number, y: number) {
    const offset = (y * width + x) * channels;
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    // Group similar border colors to tolerate compression and antialiasing.
    const key = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
    const bucket = colors.get(key) ?? { count: 0, red: 0, green: 0, blue: 0 };
    bucket.count++;
    bucket.red += red;
    bucket.green += green;
    bucket.blue += blue;
    colors.set(key, bucket);
    samples++;
    if (!mode || bucket.count > mode.count) mode = bucket;
  }
  for (let x = 0; x < width; x++) {
    sample(x, 0);
    if (height > 1) sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sample(0, y);
    if (width > 1) sample(width - 1, y);
  }
  if (!mode || mode.count < samples / 3) return null;
  return [Math.round(mode.red / mode.count), Math.round(mode.green / mode.count), Math.round(mode.blue / mode.count)];
}

export async function measureInkMetrics(buffer: Buffer, box: Box) {
  const source = sharp(buffer);
  const { width, height } = await source.metadata();
  const region = boxToPixels(box, width, height);
  const { data, info } = await source.extract(region).toColourspace("srgb").flatten({ background: "#ffffff" })
    .raw().toBuffer({ resolveWithObject: true });
  const background = borderBackground(data, info.width, info.height, info.channels);
  if (background === null) return null;
  const backgroundLight = luminance(...background);
  const mask = new Uint8Array(info.width * info.height);
  for (let pixel = 0; pixel < mask.length; pixel++) {
    const offset = pixel * info.channels;
    const difference = Math.max(
      Math.abs(data[offset] - background[0]),
      Math.abs(data[offset + 1] - background[1]),
      Math.abs(data[offset + 2] - background[2]),
    );
    mask[pixel] = Number(difference >= 8);
  }

  let left = info.width;
  let right = -1;
  let top = info.height;
  let bottom = -1;
  const rowRatios: number[] = [];
  for (let y = 0; y < info.height; y++) {
    const ratios: number[] = [];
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
      const offset = pixel * info.channels;
      const light = luminance(data[offset], data[offset + 1], data[offset + 2]);
      ratios.push((Math.max(light, backgroundLight) + 0.05) / (Math.min(light, backgroundLight) + 0.05));
    }
    if (ratios.length < 3) continue;
    // Skip faint antialiased edges while retaining the contrast of ordinary strokes.
    ratios.sort((a, b) => a - b);
    rowRatios.push(ratios[Math.ceil(ratios.length * 0.9) - 1]);
  }
  if (right < left) return null;

  const inkBounds = { left: region.left + left, top: region.top + top, width: right - left + 1, height: bottom - top + 1 };
  rowRatios.sort((a, b) => a - b);
  return {
    inkBounds,
    inkHeightPx: inkBounds.height,
    tightInkAreaPx: area(inkBounds),
    wcagContrastRatio: rowRatios.length ? rowRatios[Math.floor((rowRatios.length - 1) * 0.25)] : null,
  };
}

export async function measureDisclosure(image: NormalizedImage, cta: Box | null, disclosure: Box | null) {
  const ctaPixels = cta && boxToPixels(cta, image.width, image.height);
  const disclosurePixels = disclosure && boxToPixels(disclosure, image.width, image.height);
  const [ctaInk, disclosureInk] = await Promise.all([
    cta && measureInkMetrics(image.buffer, cta),
    disclosure && measureInkMetrics(image.buffer, disclosure),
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

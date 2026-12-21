import type { Raster } from "../world/point-cloud";

export const DEFAULT_ROOM_SERVER = "http://127.0.0.1:8766";
export type RoomFormat = "splat-ply" | "points-ply";
export type FetchLike = typeof fetch;
export type PngEncoder = (raster: Raster) => Promise<Uint8Array | undefined>;

export type RoomHealth =
  | { ok: true; engines: string[]; outpaint: boolean; device: string }
  | { ok: false };

export type RoomResult =
  | { status: "ok"; buffer: ArrayBuffer; format: RoomFormat }
  | { status: "offline" | "missing-engine" | "error"; buffer?: undefined };

export interface SharpOptions {
  outpaint?: boolean;
  pad?: number;
  encode?: PngEncoder;
}

const HEALTH_TIMEOUT_MS = 5000;
const ROOM_TIMEOUT_MS = 120000;
const DEFAULT_PAD = 0.5;
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;
const SECURE = {
  redirect: "error",
  credentials: "omit",
  referrerPolicy: "no-referrer",
} as const;

export function roomServerUrl(query: URLSearchParams): string {
  const value = query.get("roomServer");
  return value !== null && LOOPBACK.test(value) ? value : DEFAULT_ROOM_SERVER;
}

async function blobBytes(blob: Blob | null) {
  return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
}

function drawable(raster: Raster) {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const pixels = new Uint8ClampedArray(raster.rgba);
  context.putImageData(
    new ImageData(pixels, raster.width, raster.height),
    0,
    0,
  );
  return canvas;
}

export async function rasterToPngBytes(raster: Raster) {
  const canvas = drawable(raster);
  if (!canvas) return;
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  return blobBytes(blob);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function healthFrom(body: unknown): RoomHealth {
  if (!isRecord(body)) return { ok: false };
  const engines = Array.isArray(body["engines"])
    ? body["engines"].filter((name) => typeof name === "string")
    : [];
  const device = typeof body["device"] === "string" ? body["device"] : "";
  return { ok: true, engines, outpaint: body["outpaint"] === true, device };
}

async function readHealth(response: Response): Promise<unknown> {
  return response.ok ? response.json() : undefined;
}

export async function checkRoomHealth(
  baseUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<RoomHealth> {
  const body = await fetchImpl(`${baseUrl}/health`, {
    ...SECURE,
    signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
  })
    .then(readHealth)
    .catch(() => undefined);
  return healthFrom(body);
}

function formatOf(response: Response, fallback: RoomFormat): RoomFormat {
  const header = response.headers.get("X-Room-Format");
  return header === "splat-ply" || header === "points-ply" ? header : fallback;
}

async function readRoom(
  response: Response,
  fallback: RoomFormat,
): Promise<RoomResult> {
  if (response.status === 503) return { status: "missing-engine" };
  if (!response.ok) return { status: "error" };
  const buffer = await response.arrayBuffer().catch(() => undefined);
  if (!buffer) return { status: "error" };
  return { status: "ok", buffer, format: formatOf(response, fallback) };
}

async function postRoom(
  url: string,
  init: { headers: Record<string, string>; body: BodyInit },
  fallback: RoomFormat,
  fetchImpl: FetchLike,
): Promise<RoomResult> {
  const response = await fetchImpl(url, {
    ...SECURE,
    ...init,
    method: "POST",
    signal: AbortSignal.timeout(ROOM_TIMEOUT_MS),
  }).catch(() => undefined);
  return response ? readRoom(response, fallback) : { status: "offline" };
}

function sharpUrl(baseUrl: string, options: SharpOptions) {
  if (!options.outpaint) return `${baseUrl}/room/sharp`;
  const pad = String(options.pad ?? DEFAULT_PAD);
  return `${baseUrl}/room/sharp?outpaint=1&pad=${pad}`;
}

export async function requestSharpRoom(
  baseUrl: string,
  raster: Raster,
  options: SharpOptions = {},
  fetchImpl: FetchLike = fetch,
): Promise<RoomResult> {
  const png = await (options.encode ?? rasterToPngBytes)(raster);
  if (!png) return { status: "error" };
  return postRoom(
    sharpUrl(baseUrl, options),
    { headers: { "Content-Type": "image/png" }, body: new Uint8Array(png) },
    "splat-ply",
    fetchImpl,
  );
}

function toBase64(bytes: Uint8Array) {
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

async function encodeFrames(rasters: readonly Raster[], encode: PngEncoder) {
  const pngs = await Promise.all(rasters.map(encode));
  const frames = pngs.flatMap((png) => (png ? [toBase64(png)] : []));
  return frames.length === rasters.length ? frames : undefined;
}

export async function requestMultiviewRoom(
  baseUrl: string,
  rasters: readonly Raster[],
  fetchImpl: FetchLike = fetch,
  encode: PngEncoder = rasterToPngBytes,
): Promise<RoomResult> {
  const frames = await encodeFrames(rasters, encode);
  if (!frames) return { status: "error" };
  return postRoom(
    `${baseUrl}/room/multiview`,
    {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ frames }),
    },
    "points-ply",
    fetchImpl,
  );
}

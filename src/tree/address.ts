export const DEFAULT_TREE_ADDRESS = "192.168.20.12";

const MAX_PORT = 65535;

export type AddressFailure = "empty" | "scheme" | "format";

export type AddressResult =
  | { ok: true; address: string; origin: string }
  | { ok: false; reason: AddressFailure };

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(.*)$/;
const HOST_AND_PORT =
  /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/;

function fail(reason: AddressFailure): AddressResult {
  return { ok: false, reason };
}

function inPortRange(port: string | undefined): boolean {
  if (port === undefined) return true;
  const value = Number(port);
  return value >= 1 && value <= MAX_PORT;
}

function hostAndPort(text: string): AddressResult {
  const match = HOST_AND_PORT.exec(text);
  if (match === null || !inPortRange(match[2])) return fail("format");
  return { ok: true, address: text, origin: `http://${text}` };
}

export function parseAddress(text: string): AddressResult {
  const trimmed = text.trim();
  if (trimmed === "") return fail("empty");
  const scheme = SCHEME.exec(trimmed);
  if (scheme === null) return hostAndPort(trimmed.replace(/\/$/, ""));
  if (scheme[1]?.toLowerCase() !== "http") return fail("scheme");
  return hostAndPort((scheme[2] ?? "").replace(/\/$/, ""));
}

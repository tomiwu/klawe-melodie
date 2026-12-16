export const REDACTED = "[REDACTED]";

const SECRET_ENV_NAMES = [
  "GH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CURSOR_API_KEY",
  "LOOP_WEBHOOK_KEY",
];

const MIN_SECRET_LENGTH = 8;

const TOKEN_SHAPES: RegExp[] = [
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
];

type Env = Record<string, string | undefined>;

function secretValues(env: Env): string[] {
  return SECRET_ENV_NAMES.map((name) => env[name] ?? "").filter(
    (value) => value.length >= MIN_SECRET_LENGTH,
  );
}

export function redact(text: string, env: Env): string {
  let out = text;
  for (const value of secretValues(env)) {
    out = out.split(value).join(REDACTED);
  }
  for (const shape of TOKEN_SHAPES) {
    out = out.replace(shape, REDACTED);
  }
  return out;
}

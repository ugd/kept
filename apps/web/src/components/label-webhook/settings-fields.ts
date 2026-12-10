/** Editable fields of the label webhook settings, validated before saving. */
import type { LabelWebhook } from '@/api/label-webhook/types';

const HEADER_RE = /^[A-Za-z][A-Za-z0-9-]{0,99}$/;
const BLOCKED = new Set([
  'host',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'expect',
  'upgrade',
  'te',
  'trailer',
  'user-agent',
  'accept-encoding',
  'cookie',
]);
const BLOCKED_PREFIXES = ['content-', 'kept-', 'proxy-'];

/** Whether a header name can't be used (empty is fine: no header). */
export function headerNameProblem(raw: string): boolean {
  const name = raw.trim();
  if (name === '') return false;
  const lower = name.toLowerCase();
  return (
    !HEADER_RE.test(name) || BLOCKED.has(lower) || BLOCKED_PREFIXES.some((p) => lower.startsWith(p))
  );
}

const normalUrl = (raw: string): string => {
  try {
    return new URL(raw.trim()).toString();
  } catch {
    return raw.trim();
  }
};

/** Whether the typed address and header name are the saved ones (the secret stays with them). */
export function sameTarget(saved: LabelWebhook, url: string, headerName: string): boolean {
  return normalUrl(saved.url) === normalUrl(url) && (saved.headerName ?? '') === headerName.trim();
}

/**
 * The secret as the server takes it: printable ASCII, at most 512 characters, spaces only inside
 * (`Bearer abc` is fine, a space at either end or a tab is not).
 */
export const secretProblem = (raw: string): boolean =>
  raw.length > 512 || !/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(raw);

/** What the server refuses about an address before it looks at the rest: a #fragment, over 500. */
export function urlProblem(raw: string): 'fragment' | 'long' | null {
  const url = raw.trim();
  if (url.includes('#')) return 'fragment';
  return url.length > 500 ? 'long' : null;
}

export const MAX_PARAMS = 20;
const NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const VALUE_MAX = 200;

export type ParamRow = { id: number; key: string; value: string };

/** Why a row can't be saved, or null. A fully empty row is ignored, not a problem. */
export function paramProblem(
  r: ParamRow,
  before: ParamRow[],
): 'name' | 'value' | 'duplicate' | 'half' | null {
  const key = r.key.trim();
  if (key === '' && r.value === '') return null;
  if (key === '' || r.value === '') return 'half';
  if (!NAME_RE.test(key)) return 'name';
  if (r.value.length > VALUE_MAX) return 'value';
  if (before.some((b) => b.key.trim() === key)) return 'duplicate';
  return null;
}

export function rowsToParams(rows: ParamRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const key = r.key.trim();
    if (key !== '' && r.value !== '') out[key] = r.value;
  }
  return out;
}

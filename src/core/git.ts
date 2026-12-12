// Pure helpers for the git tools: base64 for the contents API, ref-name checks, workflow inputs. node --test covers them.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** UTF-8 text to base64, the form GitHub's contents API wants. */
export function toBase64(textIn: string): string {
  const bytes = new TextEncoder().encode(textIn);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

/** Base64 (GitHub wraps it in newlines) back to UTF-8 text. Returns null for binary files. */
export function fromBase64(b64: string): string | null {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) | (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    bytes.push((n >> 16) & 255);
    if (i + 2 < clean.length) bytes.push((n >> 8) & 255);
    if (i + 3 < clean.length) bytes.push(n & 255);
  }
  // Decode UTF-8 by hand: Hermes doesn't promise TextDecoder.
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >> 5 === 6 ? 2 : b >> 4 === 14 ? 3 : b >> 3 === 30 ? 4 : 0;
    if (!len || i + len > bytes.length) return null;
    let cp = len === 1 ? b : b & (0xff >> (len + 1));
    for (let k = 1; k < len; k++) {
      if (bytes[i + k] >> 6 !== 2) return null;
      cp = (cp << 6) | (bytes[i + k] & 63);
    }
    if (cp === 0) return null;
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

/** The main rules of `git check-ref-format`, enough to catch typos before GitHub does. */
export function refProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give it a name.';
  if (/[\s~^:?*[\\]/.test(n) || n.includes('..') || n.includes('@{')) return 'No spaces, “..” or any of ~ ^ : ? * [ \\';
  if (n.startsWith('/') || n.endsWith('/') || n.endsWith('.') || n.endsWith('.lock') || n.includes('//') || n.startsWith('-')) return 'That name isn’t allowed in git.';
  return null;
}

/** Repo-relative file path: no leading slash, no empty or dot segments. */
export function pathProblem(path: string): string | null {
  const p = path.trim();
  if (!p) return 'Give the file a path.';
  if (p.split('/').some((seg) => !seg || seg === '.' || seg === '..')) return 'Use a path like src/app.ts, with no empty, “.” or “..” parts.';
  return null;
}

/** Workflow inputs typed one per line as key=value. */
export function parseInputs(raw: string): { inputs: Record<string, string>; bad: string[] } {
  const inputs: Record<string, string> = {};
  const bad: string[] = [];
  for (const line of raw.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const at = line.indexOf('=');
    if (at < 1) bad.push(line);
    else inputs[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { inputs, bad };
}

export const firstLine = (message: string) => message.split('\n')[0];

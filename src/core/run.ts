// Runs one GitHub call per repo, one at a time. Waits out rate limits (twice per repo at most), stops on a dead token,
// and lets the user stop between repos. Never runs two calls at once.
export type Outcome = { name: string; ok: boolean; error?: string };
type Failure = { status?: number; retryAfter?: number; message?: string };

export type RunResult = { results: Outcome[]; stopped: boolean; fatal: string | null };

export async function runAll(
  names: string[],
  del: (name: string) => Promise<void>,
  opts: {
    onProgress?: (results: Outcome[]) => void;
    shouldStop?: () => boolean;
    wait?: (ms: number) => Promise<void>;
    /** Pause between deletes, so GitHub's abuse limits don't kick in on long runs. */
    gapMs?: number;
  } = {},
): Promise<RunResult> {
  const wait = opts.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const gap = opts.gapMs ?? 350;
  const results: Outcome[] = [];
  for (let i = 0; i < names.length; i++) {
    if (opts.shouldStop?.()) return { results, stopped: true, fatal: null };
    const name = names[i];
    for (let attempt = 0; ; attempt++) {
      try {
        await del(name);
        results.push({ name, ok: true });
        break;
      } catch (e) {
        const f = (e ?? {}) as Failure;
        if (f.retryAfter !== undefined && attempt < 2) {
          await wait(Math.min(f.retryAfter, 90) * 1000);
          continue;
        }
        const error = f.message ?? 'Unknown error.';
        results.push({ name, ok: false, error });
        // A rejected token fails every remaining repo the same way, so stop instead of burning through them.
        if (f.status === 401) {
          opts.onProgress?.([...results]);
          return { results, stopped: false, fatal: error };
        }
        break;
      }
    }
    opts.onProgress?.([...results]);
    if (i < names.length - 1 && gap > 0) await wait(gap);
  }
  return { results, stopped: false, fatal: null };
}

// GitHub REST calls GHRR needs: who am I, list my repos, delete one. The token only ever goes to api.github.com.
export type Repo = {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  createdAt: string;
  pushedAt: string | null;
  /** Kilobytes, as GitHub reports it. */
  size: number;
  stars: number;
  description: string | null;
  language: string | null;
};

export type User = { login: string; name: string | null; avatar: string };

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Seconds to wait before retrying, when GitHub rate-limited the call. */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

const API = 'https://api.github.com';

async function call(token: string, path: string, method = 'GET'): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
  } catch {
    throw new GitHubError(0, 'No connection to GitHub. Check your internet and try again.');
  }
  if (res.ok) return res;
  let msg = '';
  try {
    msg = ((await res.json()) as { message?: string }).message ?? '';
  } catch {
    // Body isn't JSON; the status alone explains it.
  }
  const limited = res.status === 429 || (res.status === 403 && /rate limit/i.test(msg));
  if (limited) {
    const after = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const wait = after > 0 ? after : reset > 0 ? Math.max(1, reset - Math.floor(Date.now() / 1000)) : 60;
    throw new GitHubError(res.status, 'GitHub is rate-limiting requests. Wait a minute and try again.', wait);
  }
  if (res.status === 401) throw new GitHubError(401, 'GitHub rejected the token. It may be expired or revoked. Sign in with a new one.');
  if (res.status === 403)
    throw new GitHubError(403, 'The token isn’t allowed to do this. Classic tokens need the delete_repo scope; fine-grained tokens need Administration: write.');
  if (res.status === 404) throw new GitHubError(404, 'Not found. It may already be deleted, or the token can’t see it.');
  throw new GitHubError(res.status, msg || `GitHub answered ${res.status}.`);
}

/** The signed-in user, plus the token's scopes (null for fine-grained tokens, which don't report them). */
export async function getUser(token: string): Promise<{ user: User; scopes: string[] | null }> {
  const res = await call(token, '/user');
  const j = (await res.json()) as { login: string; name: string | null; avatar_url: string };
  const header = res.headers.get('x-oauth-scopes');
  return {
    user: { login: j.login, name: j.name, avatar: j.avatar_url },
    scopes: header === null ? null : header.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

type RawRepo = {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  created_at: string;
  pushed_at: string | null;
  size: number;
  stargazers_count: number;
  description: string | null;
  language: string | null;
};

/** Every repo the user owns (not org repos, not collaborations), 100 per page. */
export async function listRepos(token: string): Promise<Repo[]> {
  const out: Repo[] = [];
  for (let page = 1; page < 200; page++) {
    const res = await call(token, `/user/repos?affiliation=owner&sort=created&direction=asc&per_page=100&page=${page}`);
    const batch = (await res.json()) as RawRepo[];
    for (const r of batch)
      out.push({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        private: r.private,
        fork: r.fork,
        archived: r.archived,
        createdAt: r.created_at,
        pushedAt: r.pushed_at,
        size: r.size,
        stars: r.stargazers_count,
        description: r.description,
        language: r.language,
      });
    if (batch.length < 100) break;
  }
  return out;
}

export async function deleteRepo(token: string, fullName: string): Promise<void> {
  await call(token, `/repos/${fullName}`, 'DELETE');
}

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,delete_repo&description=GHRR';
export const RESTORE_URL = 'https://github.com/settings/deleted_repositories';

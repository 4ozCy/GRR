// GitHub REST calls GHRMT needs. The token only ever goes to api.github.com.
import type { Change, Source } from '../core/actions.ts';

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
  topics: string[];
  url: string;
  hasIssues: boolean;
  hasWiki: boolean;
  hasProjects: boolean;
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

async function call(token: string, path: string, method = 'GET', body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body === undefined ? null : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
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
  // GitHub's own 403 text is specific ("Repository was archived so is read-only."), so show it when there is one.
  if (res.status === 403)
    throw new GitHubError(403, msg || 'The token isn’t allowed to do this. Classic tokens need the repo and delete_repo scopes; fine-grained tokens need Administration: write.');
  if (res.status === 404) throw new GitHubError(404, 'Not found. It may already be gone, or the token can’t see it.');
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
  topics?: string[];
  html_url: string;
  has_issues: boolean;
  has_wiki: boolean;
  has_projects: boolean;
};

const LIST_PATH: Record<Source, string> = {
  // Only repos the user owns: org repos and collaborations aren't theirs to delete.
  owned: '/user/repos?affiliation=owner&sort=created&direction=asc',
  starred: '/user/starred?sort=created&direction=asc',
  watching: '/user/subscriptions?',
};

/** Every repo in the list, 100 per page. */
export async function listRepos(token: string, source: Source = 'owned'): Promise<Repo[]> {
  const out: Repo[] = [];
  const base = LIST_PATH[source];
  for (let page = 1; page < 200; page++) {
    const res = await call(token, `${base}${base.endsWith('?') ? '' : '&'}per_page=100&page=${page}`);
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
        topics: r.topics ?? [],
        url: r.html_url,
        hasIssues: r.has_issues,
        hasWiki: r.has_wiki,
        hasProjects: r.has_projects,
      });
    if (batch.length < 100) break;
  }
  return out;
}

/** Makes the one call a bulk action needs for one repo. */
export async function applyChange(token: string, fullName: string, change: Change): Promise<void> {
  switch (change.kind) {
    case 'delete':
      await call(token, `/repos/${fullName}`, 'DELETE');
      return;
    case 'patch':
      await call(token, `/repos/${fullName}`, 'PATCH', change.body);
      return;
    case 'topics':
      await call(token, `/repos/${fullName}/topics`, 'PUT', { names: change.names });
      return;
    case 'unstar':
      await call(token, `/user/starred/${fullName}`, 'DELETE');
      return;
    case 'unwatch':
      await call(token, `/repos/${fullName}/subscription`, 'DELETE');
      return;
  }
}

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,delete_repo,notifications&description=GHRMT';
export const RESTORE_URL = 'https://github.com/settings/deleted_repositories';

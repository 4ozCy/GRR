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
  homepage: string | null;
  defaultBranch: string;
  isTemplate: boolean;
  forks: number;
  openIssues: number;
  owner: string;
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
    // 422s carry the useful part in errors[0], e.g. "name already exists on this account".
    const j = (await res.json()) as { message?: string; errors?: ({ message?: string } | string)[] };
    const first = j.errors?.[0];
    const detail = typeof first === 'string' ? first : first?.message;
    msg = [j.message, detail].filter(Boolean).join(': ');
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
  homepage: string | null;
  default_branch: string;
  is_template?: boolean;
  forks_count: number;
  open_issues_count: number;
  owner: { login: string };
};

export const toRepo = (r: RawRepo): Repo => ({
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
  homepage: r.homepage || null,
  defaultBranch: r.default_branch,
  isTemplate: !!r.is_template,
  forks: r.forks_count,
  openIssues: r.open_issues_count,
  owner: r.owner.login,
});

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
    out.push(...batch.map(toRepo));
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

/** Edits repo settings (name, description, visibility, features…) and returns the repo as GitHub now has it. */
export async function updateRepo(token: string, fullName: string, body: Record<string, unknown>): Promise<Repo> {
  return toRepo((await (await call(token, `/repos/${fullName}`, 'PATCH', body)).json()) as RawRepo);
}

export async function setTopics(token: string, fullName: string, names: string[]): Promise<void> {
  await call(token, `/repos/${fullName}/topics`, 'PUT', { names });
}

export type NewRepo = { name: string; description?: string; private: boolean; auto_init: boolean; gitignore_template?: string; license_template?: string; homepage?: string };

export async function createRepo(token: string, body: NewRepo): Promise<Repo> {
  return toRepo((await (await call(token, '/user/repos', 'POST', body)).json()) as RawRepo);
}

/** Starts a fork into the user's account. GitHub finishes copying in the background. */
export async function forkRepo(token: string, fullName: string): Promise<Repo> {
  return toRepo((await (await call(token, `/repos/${fullName}/forks`, 'POST', {})).json()) as RawRepo);
}

/** Hands the repo to another user or org. They may have to accept it before it moves. */
export async function transferRepo(token: string, fullName: string, newOwner: string): Promise<void> {
  await call(token, `/repos/${fullName}/transfer`, 'POST', { new_owner: newOwner });
}

export type Branch = { name: string; protected: boolean };

export async function listBranches(token: string, fullName: string): Promise<Branch[]> {
  const out: Branch[] = [];
  for (let page = 1; page < 50; page++) {
    const batch = (await (await call(token, `/repos/${fullName}/branches?per_page=100&page=${page}`)).json()) as Branch[];
    out.push(...batch.map((b) => ({ name: b.name, protected: b.protected })));
    if (batch.length < 100) break;
  }
  return out;
}

export async function deleteBranch(token: string, fullName: string, branch: string): Promise<void> {
  await call(token, `/repos/${fullName}/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, 'DELETE');
}

const seg = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export type Commit = { sha: string; message: string; author: string; date: string; url: string };

export async function listCommits(token: string, fullName: string, branch: string, count = 15): Promise<Commit[]> {
  const raw = (await (await call(token, `/repos/${fullName}/commits?sha=${encodeURIComponent(branch)}&per_page=${count}`)).json()) as {
    sha: string;
    html_url: string;
    commit: { message: string; author: { name: string; date: string } | null };
    author: { login: string } | null;
  }[];
  return raw.map((c) => ({ sha: c.sha, message: c.commit.message, author: c.author?.login ?? c.commit.author?.name ?? 'unknown', date: c.commit.author?.date ?? '', url: c.html_url }));
}

/** A file on a branch: its blob sha (needed to update it) and base64 content. Null when the path doesn't exist yet. */
export async function getFile(token: string, fullName: string, path: string, branch: string): Promise<{ sha: string; content: string } | null> {
  try {
    const f = (await (await call(token, `/repos/${fullName}/contents/${seg(path)}?ref=${encodeURIComponent(branch)}`)).json()) as { type?: string; sha: string; content?: string };
    if (Array.isArray(f) || f.type !== 'file') throw new GitHubError(422, 'That path is a folder, not a file.');
    return { sha: f.sha, content: f.content ?? '' };
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  }
}

/** Creates or updates one file in a single commit. Pass the current blob sha to update an existing file. */
export async function commitFile(
  token: string,
  fullName: string,
  f: { path: string; message: string; base64: string; branch?: string; sha?: string },
): Promise<Commit> {
  const res = (await (
    await call(token, `/repos/${fullName}/contents/${seg(f.path)}`, 'PUT', { message: f.message, content: f.base64, ...(f.branch ? { branch: f.branch } : null), ...(f.sha ? { sha: f.sha } : null) })
  ).json()) as { commit: { sha: string; message: string; html_url: string; author: { name: string; date: string } } };
  return { sha: res.commit.sha, message: res.commit.message, author: res.commit.author.name, date: res.commit.author.date, url: res.commit.html_url };
}

export type Tag = { name: string; sha: string };

export async function listTags(token: string, fullName: string): Promise<Tag[]> {
  const out: Tag[] = [];
  for (let page = 1; page < 20; page++) {
    const batch = (await (await call(token, `/repos/${fullName}/tags?per_page=100&page=${page}`)).json()) as { name: string; commit: { sha: string } }[];
    out.push(...batch.map((t) => ({ name: t.name, sha: t.commit.sha })));
    if (batch.length < 100) break;
  }
  return out;
}

/** Pushes a lightweight tag pointing at a commit. */
export async function createTag(token: string, fullName: string, name: string, sha: string): Promise<void> {
  await call(token, `/repos/${fullName}/git/refs`, 'POST', { ref: `refs/tags/${name}`, sha });
}

export async function deleteTag(token: string, fullName: string, name: string): Promise<void> {
  await call(token, `/repos/${fullName}/git/refs/tags/${seg(name)}`, 'DELETE');
}

export async function createRelease(token: string, fullName: string, tag: string): Promise<string> {
  const r = (await (await call(token, `/repos/${fullName}/releases`, 'POST', { tag_name: tag, name: tag, generate_release_notes: true })).json()) as { html_url: string };
  return r.html_url;
}

/** Merges head into base on GitHub. 'merged' carries the new commit; 'nothing' means base already has head. */
export async function mergeBranches(token: string, fullName: string, base: string, head: string, message?: string): Promise<{ kind: 'merged'; sha: string } | { kind: 'nothing' }> {
  try {
    const res = await call(token, `/repos/${fullName}/merges`, 'POST', { base, head, ...(message ? { commit_message: message } : null) });
    if (res.status === 204) return { kind: 'nothing' };
    return { kind: 'merged', sha: ((await res.json()) as { sha: string }).sha };
  } catch (e) {
    if (e instanceof GitHubError && e.status === 409) throw new GitHubError(409, `${head} and ${base} conflict. Merge them on a computer or in a pull request.`);
    throw e;
  }
}

export type Workflow = { id: number; name: string; path: string; state: string };

export async function listWorkflows(token: string, fullName: string): Promise<Workflow[]> {
  const r = (await (await call(token, `/repos/${fullName}/actions/workflows?per_page=100`)).json()) as { workflows: Workflow[] };
  return r.workflows.map((w) => ({ id: w.id, name: w.name, path: w.path, state: w.state }));
}

/** Starts a workflow that has a workflow_dispatch trigger. GitHub answers before the run exists. */
export async function dispatchWorkflow(token: string, fullName: string, id: number, ref: string, inputs: Record<string, string>): Promise<void> {
  await call(token, `/repos/${fullName}/actions/workflows/${id}/dispatches`, 'POST', { ref, ...(Object.keys(inputs).length ? { inputs } : null) });
}

export type Run = { id: number; name: string; status: string; conclusion: string | null; branch: string; event: string; createdAt: string; url: string };

export async function listRuns(token: string, fullName: string, count = 10): Promise<Run[]> {
  const r = (await (await call(token, `/repos/${fullName}/actions/runs?per_page=${count}`)).json()) as {
    workflow_runs: { id: number; name: string; status: string; conclusion: string | null; head_branch: string; event: string; created_at: string; html_url: string }[];
  };
  return r.workflow_runs.map((w) => ({ id: w.id, name: w.name, status: w.status, conclusion: w.conclusion, branch: w.head_branch, event: w.event, createdAt: w.created_at, url: w.html_url }));
}

export async function runAction(token: string, fullName: string, id: number, what: 'rerun' | 'rerun-failed-jobs' | 'cancel'): Promise<void> {
  await call(token, `/repos/${fullName}/actions/runs/${id}/${what}`, 'POST');
}

export async function gitignoreTemplates(token: string): Promise<string[]> {
  return (await (await call(token, '/gitignore/templates')).json()) as string[];
}

export async function licenses(token: string): Promise<{ key: string; name: string }[]> {
  return ((await (await call(token, '/licenses')).json()) as { key: string; name: string }[]).map((l) => ({ key: l.key, name: l.name }));
}

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,delete_repo,workflow,notifications&description=GHRMT';
export const RESTORE_URL = 'https://github.com/settings/deleted_repositories';

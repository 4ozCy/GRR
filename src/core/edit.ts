// Single-repo editing rules: what a valid name or topic list looks like, and which fields changed. Pure, so node --test covers it.
import type { Repo } from '../github/api.ts';
import { cleanTopic } from './actions.ts';

/** GitHub repo names: letters, digits, '.', '-' and '_', up to 100 characters, and not '.' or '..'. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give it a name.';
  if (n.length > 100) return 'Names can be 100 characters at most.';
  if (n === '.' || n === '..') return 'That name is reserved.';
  if (!/^[A-Za-z0-9._-]+$/.test(n)) return 'Use letters, numbers, dots, hyphens and underscores only.';
  return null;
}

/** Topics typed as "a, b c" become ['a', 'b', 'c']. Returns the bad ones too so the form can point at them. */
export function parseTopics(raw: string): { topics: string[]; bad: string[] } {
  const topics: string[] = [];
  const bad: string[] = [];
  for (const part of raw.split(/[\s,]+/).filter(Boolean)) {
    const t = cleanTopic(part);
    if (!t) bad.push(part);
    else if (!topics.includes(t)) topics.push(t);
  }
  return { topics, bad };
}

/** What the edit form holds. */
export type Draft = {
  name: string;
  description: string;
  homepage: string;
  topics: string;
  defaultBranch: string;
  private: boolean;
  hasIssues: boolean;
  hasWiki: boolean;
  hasProjects: boolean;
  isTemplate: boolean;
};

export const draftOf = (r: Repo): Draft => ({
  name: r.name,
  description: r.description ?? '',
  homepage: r.homepage ?? '',
  topics: r.topics.join(' '),
  defaultBranch: r.defaultBranch,
  private: r.private,
  hasIssues: r.hasIssues,
  hasWiki: r.hasWiki,
  hasProjects: r.hasProjects,
  isTemplate: r.isTemplate,
});

/** The PATCH body for the fields that changed, plus the new topic list when topics changed. */
export function diff(r: Repo, d: Draft): { body: Record<string, unknown>; topics: string[] | null } {
  const body: Record<string, unknown> = {};
  if (d.name.trim() !== r.name) body.name = d.name.trim();
  if (d.description.trim() !== (r.description ?? '')) body.description = d.description.trim();
  if (d.homepage.trim() !== (r.homepage ?? '')) body.homepage = d.homepage.trim();
  if (d.defaultBranch !== r.defaultBranch) body.default_branch = d.defaultBranch;
  if (d.private !== r.private) body.private = d.private;
  if (d.hasIssues !== r.hasIssues) body.has_issues = d.hasIssues;
  if (d.hasWiki !== r.hasWiki) body.has_wiki = d.hasWiki;
  if (d.hasProjects !== r.hasProjects) body.has_projects = d.hasProjects;
  if (d.isTemplate !== r.isTemplate) body.is_template = d.isTemplate;
  const next = parseTopics(d.topics).topics;
  const same = next.length === r.topics.length && next.every((t, i) => t === r.topics[i]);
  return { body, topics: same ? null : next };
}

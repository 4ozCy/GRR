// What GHRMT can do to a batch of repos, and which repos each action would skip. Pure, so node --test covers it.
import type { IconName } from '../components/ui.tsx';
import type { Repo } from '../github/api.ts';

/** Where the list comes from: repos you own, repos you starred, repos you watch. */
export type Source = 'owned' | 'starred' | 'watching';
export const SOURCES: { value: Source; label: string }[] = [
  { value: 'owned', label: 'Mine' },
  { value: 'starred', label: 'Starred' },
  { value: 'watching', label: 'Watching' },
];

export type ActionId =
  | 'delete'
  | 'archive'
  | 'unarchive'
  | 'private'
  | 'public'
  | 'addTopic'
  | 'removeTopic'
  | 'noIssues'
  | 'noWiki'
  | 'noProjects'
  | 'unstar'
  | 'unwatch';

/** The one GitHub call an action makes per repo. The job runner turns it into a request. */
export type Change =
  | { kind: 'delete' }
  | { kind: 'patch'; body: Record<string, unknown> }
  | { kind: 'topics'; names: string[] }
  | { kind: 'unstar' }
  | { kind: 'unwatch' };

export type Action = {
  id: ActionId;
  /** Button text: "Archive". */
  label: string;
  /** Progress text: "Archiving". */
  doing: string;
  /** Result text, after "3 repos": "archived". */
  done: string;
  /** One word stamped on the turntable when the run ends. */
  stamp: string;
  icon: IconName;
  /** One line for the action menu. */
  hint: string;
  /** Can't be undone from GHRMT: needs the typed confirmation. */
  danger: boolean;
  needsTopic?: boolean;
  /** True when the repo leaves the current list once the action works. */
  removes: boolean;
  source: Source;
  change: (r: Repo, topic: string) => Change;
  /** The repo as it looks after the action, for updating the list without a reload. */
  after: (r: Repo, topic: string) => Repo;
  /** Why this repo can't take the action, or null when it can. */
  skip: (r: Repo, topic: string) => string | null;
};

// GitHub makes archived repos read-only, so every change but unarchive and delete fails on them.
const readOnly = (r: Repo) => (r.archived ? 'Archived repos are read-only. Unarchive it first.' : null);
const same = (r: Repo) => r;

export const ACTIONS: Action[] = [
  {
    id: 'archive',
    label: 'Archive',
    doing: 'Archiving',
    done: 'archived',
    stamp: 'Archived',
    icon: 'inventory-2',
    hint: 'Make them read-only. You can unarchive later.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { archived: true } }),
    after: (r) => ({ ...r, archived: true }),
    skip: (r) => (r.archived ? 'Already archived.' : null),
  },
  {
    id: 'unarchive',
    label: 'Unarchive',
    doing: 'Unarchiving',
    done: 'unarchived',
    stamp: 'Unarchived',
    icon: 'unarchive',
    hint: 'Make archived repos writable again.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { archived: false } }),
    after: (r) => ({ ...r, archived: false }),
    skip: (r) => (r.archived ? null : 'Not archived.'),
  },
  {
    id: 'private',
    label: 'Make private',
    doing: 'Hiding',
    done: 'made private',
    stamp: 'Private',
    icon: 'lock-outline',
    hint: 'Hide them from everyone but you and collaborators.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { private: true } }),
    after: (r) => ({ ...r, private: true }),
    skip: (r) => (r.private ? 'Already private.' : readOnly(r)),
  },
  {
    id: 'public',
    label: 'Make public',
    doing: 'Publishing',
    done: 'made public',
    stamp: 'Public',
    icon: 'public',
    hint: 'Anyone can see the code and history. Check for secrets first.',
    danger: true,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { private: false } }),
    after: (r) => ({ ...r, private: false }),
    skip: (r) => (r.private ? readOnly(r) : 'Already public.'),
  },
  {
    id: 'addTopic',
    label: 'Add topic',
    doing: 'Tagging',
    done: 'tagged',
    stamp: 'Tagged',
    icon: 'sell',
    hint: 'Tag them with a topic, like "old" or "school".',
    danger: false,
    needsTopic: true,
    removes: false,
    source: 'owned',
    change: (r, t) => ({ kind: 'topics', names: [...r.topics, t] }),
    after: (r, t) => ({ ...r, topics: [...r.topics, t] }),
    skip: (r, t) => (r.topics.includes(t) ? 'Already has this topic.' : r.topics.length >= 20 ? 'GitHub allows 20 topics per repo.' : readOnly(r)),
  },
  {
    id: 'removeTopic',
    label: 'Remove topic',
    doing: 'Untagging',
    done: 'untagged',
    stamp: 'Untagged',
    icon: 'label-off',
    hint: 'Take a topic off every selected repo.',
    danger: false,
    needsTopic: true,
    removes: false,
    source: 'owned',
    change: (r, t) => ({ kind: 'topics', names: r.topics.filter((x) => x !== t) }),
    after: (r, t) => ({ ...r, topics: r.topics.filter((x) => x !== t) }),
    skip: (r, t) => (r.topics.includes(t) ? readOnly(r) : 'Doesn’t have this topic.'),
  },
  {
    id: 'noIssues',
    label: 'Turn off issues',
    doing: 'Updating',
    done: 'had issues turned off',
    stamp: 'Done',
    icon: 'bug-report',
    hint: 'Hide the Issues tab. Existing issues stay saved.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { has_issues: false } }),
    after: (r) => ({ ...r, hasIssues: false }),
    skip: (r) => (r.hasIssues ? readOnly(r) : 'Issues already off.'),
  },
  {
    id: 'noWiki',
    label: 'Turn off wiki',
    doing: 'Updating',
    done: 'had the wiki turned off',
    stamp: 'Done',
    icon: 'menu-book',
    hint: 'Hide the Wiki tab.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { has_wiki: false } }),
    after: (r) => ({ ...r, hasWiki: false }),
    skip: (r) => (r.hasWiki ? readOnly(r) : 'Wiki already off.'),
  },
  {
    id: 'noProjects',
    label: 'Turn off projects',
    doing: 'Updating',
    done: 'had projects turned off',
    stamp: 'Done',
    icon: 'view-kanban',
    hint: 'Hide the Projects tab.',
    danger: false,
    removes: false,
    source: 'owned',
    change: () => ({ kind: 'patch', body: { has_projects: false } }),
    after: (r) => ({ ...r, hasProjects: false }),
    skip: (r) => (r.hasProjects ? readOnly(r) : 'Projects already off.'),
  },
  {
    id: 'delete',
    label: 'Delete',
    doing: 'Deleting',
    done: 'deleted',
    stamp: 'Deleted',
    icon: 'delete-forever',
    hint: 'Gone from GitHub. Most come back within 90 days via GitHub settings.',
    danger: true,
    removes: true,
    source: 'owned',
    change: () => ({ kind: 'delete' }),
    after: same,
    skip: () => null,
  },
  {
    id: 'unstar',
    label: 'Unstar',
    doing: 'Unstarring',
    done: 'unstarred',
    stamp: 'Unstarred',
    icon: 'star-outline',
    hint: 'Remove your star. You can star them again any time.',
    danger: false,
    removes: true,
    source: 'starred',
    change: () => ({ kind: 'unstar' }),
    after: same,
    skip: () => null,
  },
  {
    id: 'unwatch',
    label: 'Unwatch',
    doing: 'Unwatching',
    done: 'unwatched',
    stamp: 'Unwatched',
    icon: 'notifications-off',
    hint: 'Stop notifications from these repos.',
    danger: false,
    removes: true,
    source: 'watching',
    change: () => ({ kind: 'unwatch' }),
    after: same,
    skip: () => null,
  },
];

export const actionById = (id: string | undefined): Action | undefined => ACTIONS.find((a) => a.id === id);
export const actionsFor = (source: Source) => ACTIONS.filter((a) => a.source === source);

/** GitHub topic rules: lowercase letters, digits and hyphens, up to 50 characters, starting with a letter or digit. */
export function cleanTopic(raw: string): string | null {
  const t = raw.trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9][a-z0-9-]{0,49}$/.test(t) ? t : null;
}

/** Splits a batch into the repos the action will touch and the ones it skips, with the reason. */
export function plan(action: Action, repos: Repo[], topic = '') {
  const todo: Repo[] = [];
  const skipped: { repo: Repo; reason: string }[] = [];
  for (const r of repos) {
    const reason = action.skip(r, topic);
    if (reason) skipped.push({ repo: r, reason });
    else todo.push(r);
  }
  return { todo, skipped };
}

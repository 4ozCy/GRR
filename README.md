# GHRMT

GitHub repo multi-tool. Create, edit and clean up your GitHub repos from your phone, one at a time or a whole stack at once.

> Vibe-coded with Claude. Check what you select before you run anything.

## What it does

**One repo**
- Create a repo: private or public, README, .gitignore template, license
- Rename it, edit the description, website and topics
- Switch the default branch, turn issues, wiki, projects and template on or off
- List branches and delete the ones you're done with (default and protected branches stay)
- Archive, unarchive, transfer to another user or org, delete
- Fork a starred or watched repo into your account

**Git, from your phone**
- Commit: open a text file on any branch, edit it, commit. Or create a new file. GHRMT won't overwrite a file you haven't opened.
- Tags: push a tag at the latest commit of a branch, publish a release with generated notes, delete tags
- Merge one branch into another (GitHub stops on conflicts and changes nothing)
- Actions: run any workflow with a `workflow_dispatch` trigger on a branch, with inputs. See recent runs, cancel, re-run, or re-run failed jobs
- Tap › on any row to open it

**Bulk actions on your repos**
- Delete (typed confirmation, 90-day restore link)
- Archive and unarchive
- Make private, make public (typed confirmation)
- Add or remove a topic
- Turn off issues, wiki or projects

**Starred and watching**
- Unstar repos in bulk
- Unwatch repos in bulk to cut notifications

**Finding the right repos**
- Sort by oldest, newest, least active, name or size
- Filter by public, private, forks, archived and language
- Search names, owners, descriptions and topics
- Quick select: empty repos, forks you never pushed to, no push in 2 years, no description, no stars
- Long-press a repo to select it and everything above it

**Also**
- Insights: totals, languages, clean-up candidates, oldest, newest, biggest and most-starred repos
- Export the shown list as CSV through the share sheet
- Runs keep going in the background with a progress notification, and you get a notification when they finish
- GHRMT skips repos an action can't touch and tells you why (archived repos are read-only, for example)

Free, no ads, no tracking.

## Sign in

GHRMT uses a personal access token (classic) with the `repo`, `delete_repo`, `workflow` and `notifications` scopes. The "Open GitHub" button opens the token page with all four ticked. `workflow` lets you commit to files in `.github/workflows`. Older tokens without it still work for everything else. Paste the token back into the app.

The token stays on your phone in the secure store. GHRMT talks only to `api.github.com`.

## Undo

- Deleted repos: GitHub keeps most for 90 days at Settings > Repositories > Deleted repositories. Forks usually can't come back.
- Renames: GitHub redirects the old URL to the new one.
- Everything else: run the opposite action (unarchive, make private, remove topic) or star the repo again.

## Install

Grab `ghrmt.apk` from [Releases](../../releases). It installs as an update over GHRR.

## Build

Every push to `main` runs `.github/workflows/release-apk.yml`, which builds the APK and publishes a release. It needs an `EXPO_TOKEN` repo secret.

```bash
npm install
npm test
npx tsc --noEmit
npx expo lint
```

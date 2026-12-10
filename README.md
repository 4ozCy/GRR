# GHRR

GitHub repo removal. Delete a pile of your GitHub repos at once, sorted oldest to newest (or newest, stale, name, size).

> Vibe-coded with Claude. Read what you select before you delete it.

## Features

- Sort by oldest, newest, stale (last push), name or size
- Filter public, private, forks, archived, plus search
- Long-press a repo to select it and everything above it
- Review screen: type your username to confirm
- Live progress with a Stop button, retries on rate limits
- Free, no ads, no tracking

## Sign in

GHRR uses a personal access token (classic) with the `repo` and `delete_repo` scopes. The app's "Open GitHub" button opens the token page with both scopes ticked. Paste the token back into the app.

The token stays on your phone in the secure store. GHRR talks only to `api.github.com`.

## Undo

GitHub keeps deleted repos for 90 days at Settings > Repositories > Deleted repositories. Forks usually can't come back.

## Install

Grab `ghrr.apk` from [Releases](../../releases).

## Build

Every push to `main` runs `.github/workflows/release-apk.yml`, which builds the APK and publishes a release. It needs an `EXPO_TOKEN` repo secret.

```bash
npm install
npm test
npx tsc --noEmit
npx expo lint
```

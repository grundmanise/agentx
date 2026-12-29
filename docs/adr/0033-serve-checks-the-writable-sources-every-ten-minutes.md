---
status: accepted
date: 2026-12-29
---

# Serve checks the writable sources every ten minutes

The desktop app stays open for days. A person who works on two machines, or shares a source with colleagues, publishes to a source from elsewhere, and this machine must learn of it without being asked. [ADR 0015](0015-serve-polls-the-account-remote-with-ls-remote-and-fetches-only-on-a-difference.md) polled the one repository a person's own skills were in. Now those are in every source the machine can write to ([ADR 0032](0032-every-skill-comes-from-a-source-and-some-sources-are-writable.md)).

## Decision

- While it runs, serve checks every writable source 10 minutes after the report of the check before, so that no two checks run at once.
- **A check is one `git ls-remote` per source**, for the ref it follows, compared with what the last fetch left on its source ref. Only a source that differs is fetched, by the update check of that source alone.
- **A check that finds nothing new** takes no lock, writes no `version` and sets off no scan. It moves on the time in `checks/updates` and says so in an `update_check` event, since no inventory follows.
- **A source out of reach** warns when it starts to fail, then stays quiet until it answers again. It does not stop the check of the others, and the time stays where it was.
- **Read-only sources** are checked at start and by `agentx skill check-updates`. They belong to others, there can be many, and the user takes their updates when they choose.
- With no writable source, serve runs no git for this.

## Considered and rejected

- Fetching every 10 minutes: each fetch negotiates with the remote, and recording it bumps `version`, which makes serve scan the whole machine for nothing.
- Checking every source: one call per repository of others every 10 minutes, for updates that can wait for the next start.

## Consequences

- What a colleague or another machine publishes shows within about 10 minutes. Applying it stays the user's step.
- Each writable source costs one round trip every 10 minutes while the app is open.
- A source that is added, or becomes writable, is in the next check, since each check reads the settings.
- This supersedes ADR 0015.

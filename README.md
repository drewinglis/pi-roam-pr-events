# Pull request events

A Pi Roam plugin (`drewinglis.pr-events`) that lets an agent watch a pull request on GitHub or Gitea and end its turn. A
message wakes its session when something happens, also after a restart of Pi.

## What wakes the agent

- **CI finished**: once for a commit, when no check is pending in two reads in a row. It lists the failed checks with
  their links. A check that fails again, or passes after failing, is told too.
- **A comment or review** by someone on the forge's `commentAuthors` list, quoted, with a review's comments on lines.
- **A conflict** with the base branch, once.
- **A merge or close**, which also ends the watching.

## For agents

The tools are `subscribe({ url })`, `unsubscribe({ url })` and `list()`, in `drewinglis__pr_events__tools`, for a
session's main agent. `subscribe` answers how the pull request stands now, and only later changes wake the agent.

People can switch the tools off for a place, under **Pull request events** in its settings.

## The widget tray

With [pi-roam-widgets](https://github.com/drewinglis/pi-roam-widgets) installed too, a card beside the chat lists the
session's pull requests, each with its link, its CI and one state: the first of merged, closed, merge conflicts, changes
requested, draft, approved and ready for review that holds.

- Those that need the most work come first: merge conflicts, changes requested, failed CI, approved, draft, ready for
  review, closed, merged. Of the same kind, the newest comes first. The setting `order` changes this.
- Only the first 5 show until a person presses **Show more**.
- It is as new as the last read, so up to an interval old.
- A merged or closed one stays until a person dismisses it. One the agent stops watching goes at once.
- One that can't be read for 15 minutes says so, and keeps its last state.
- On Gitea, a draft never shows a new conflict: Gitea calls every draft unmergeable.

Without the tray, everything else works. Pi Roam then notes once per page load that nothing serves
`drewinglis.widgets.widgets`, which is harmless.

## The metric

With [pi-roam-otel](https://github.com/drewinglis/pi-roam-otel) 0.2.0 or newer installed too, the gauge
`pi_roam.pr_events.watched` (in Prometheus, `pi_roam_pr_events_watched`) counts the watched pull requests by `state`:
`watching`, `failing` (can't be read now) or `paused`. One that several sessions watch counts once. Those of archived
sessions don't count.

```promql
sum(pi_roam_pr_events_watched)
```

Without it, everything else works. Pi Roam then notes that nothing serves `drewinglis.otel.gauges`, which is harmless.

## Settings

`drewinglis.pr-events.json`, beside Pi's `pi.json`, is read again whenever it changes:

```json
{
  "forges": {
    "https://github.com": { "type": "github", "commentAuthors": ["octocat"] },
    "https://git.example.com": { "type": "gitea", "commentAuthors": ["octocat"] }
  },
  "intervalSeconds": 30,
  "order": ["conflict", "changes", "ciFailed", "approved", "draft", "ready", "closed", "merged"]
}
```

Without it, only GitHub works, and nobody's comments wake an agent.

**`order`** sorts the list in the widget tray; above is the default. Kinds you leave out follow in the default order, so
`["approved"]` only moves approved ones to the top. `ciFailed` is an approved, draft or ready one with a failed check.

**Who to list.** An agent acts on what these people write, so list only people you'd let write to it. Anyone else's
comment never wakes it. The next message names them, without their words. Don't list the account the agent itself
comments as, or it answers itself. A GitHub App's login ends in `[bot]`, so it isn't taken for a person of the same name.

**Tokens** come from git: whatever `git credential fill` answers for the forge, asked at each read. A GitHub App needs
read access to pull requests, issues, checks and commit statuses. Without the last two, `subscribe` answers
`checks: null` and CI never wakes the agent.

## Requests

The server reads each pull request once per interval, however many sessions watch it. On GitHub, one GraphQL request reads
up to 20 of them for 1 to 5 points of an hourly budget of 5,000 or more. When less than a quarter of the budget is left,
it reads every 5 minutes. On Gitea, a read takes at least 4 requests.

## Limits

- **News is up to two intervals late**: CI and conflicts wait for a second read that agrees.
- **It pauses after 10 messages** when no person has written to the session in between, so an agent can't go on answering
  itself. It resumes when the agent subscribes again after a person's message.
- **Each read looks at the newest 30 comments and 30 reviews.** Edits to a comment are no news.
- **A pull request that can't be read** for 15 minutes is told once, and tried on.
- **An archived session** hears what it missed once it is restored.
- **A session watches at most 20** pull requests.

## Install

```sh
pi-roam plugin install git:github.com/drewinglis/pi-roam-pr-events
```

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` starts a real Pi Roam server with a scripted model and a fake forge. `npm run test:page` draws the settings in
jsdom.

On NixOS, npm's Biome binary doesn't run: set `BIOME_BINARY` to one from nixpkgs or Biome's static `musl` build.

## License

[MIT](LICENSE)

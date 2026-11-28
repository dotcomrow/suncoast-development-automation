# Public changelog without a database

The public feed is stored in the existing public dotcomrow/.github repository:

https://raw.githubusercontent.com/dotcomrow/.github/main/changelog/feed.json

Only the approved public representation is stored there. The private shared automation repository retains the release plan and evidence contracts. Internal releases do not create public entries.

## SSR

Fetch the fixed URL server-side, preferably with bounded timeout and cache/revalidation. Keep the last known good response on transient failures, and distinguish an unavailable feed from a genuinely empty feed. Validate schema_version and entries. Sort newest first; filter by product_key, matching changes.type_key and text search before paginating; derive dates and month groups for the existing changelog-entries template. No new database tables, direct browser access tokens, or Kubernetes service are necessary. Empty feed is valid.

## Publishing

The shared publish-changelog composite action is opt-in and must execute in an authorized production workflow after real deployment verification and release finalization. Call at a reviewed commit SHA, not a moving branch. Pass the same exact plan and trusted evidence. Supply SUNCOAST_CHANGELOG_TOKEN only to the publisher step using a short-lived GitHub App installation token scoped to contents:write on dotcomrow/.github. The default caller GITHUB_TOKEN cannot be assumed to have cross-repository write permission. Keep private release content out of public commit messages, payloads and logs. Do not enable the publisher for untrusted PR workflows.

The publisher strips internal fields, adds releases by stable slug, preserves the first release date on retry, rejects conflicting edits, and uses GitHub file SHA compare-and-swap with bounded retries. It will not overwrite different published notes on retry. Existing release corrections must be explicit reviewed changes. This is an append-only publication feed, not a replica of all engineering releases. The initial implementation has a 750 KB limit; archival or static-object hosting can be considered if the feed grows. No public publisher credential has been configured or live release publication tested yet.

Local dry-run:
```sh
node scripts/changelog-feed.mjs update --plan /tmp/release-plan.json --evidence /tmp/verified-production.json --feed /tmp/feed.json
```

Do not use fabricated deployment evidence in production.

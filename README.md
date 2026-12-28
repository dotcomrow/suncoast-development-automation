# Suncoast development automation

Shared AI-agent standards and release tooling for the dotcomrow organization. This initial implementation is opt-in: it does not modify application manifests, deploy anything, or publish public changelog content by itself.

## Release contract

AI agents author a release manifest for an intentional release, separate from ordinary commits. See [schema](schemas/release-metadata.schema.json) and [example](examples/release-metadata.json). Default to internal. Explicitly public metadata must be customer-facing and safe for publication. Do not include credentials, raw commit logs, private URLs, security exploit details, internal topology or customer data.

1. Run repository-specific tests and build gates.
2. Check out the exact revision with complete tag history. Run the prepare action with the appropriate tag namespace and known initial baseline. Build/publish the immutable version and commit tags alongside the required existing latest tag. Never let preview or older concurrent builds replace production latest.
3. Complete the repository's existing production deployment. The caller must verify the actual revision and, for containers, actual running image digest and readiness. For web/package releases, use the appropriate production availability check.
4. Only then construct trusted deployment evidence from the verifier and use the finalize action. This writes release notes and an internal changelog payload; by default it creates no release. Explicitly opt in to GitHub release publication once the pilot is verified. A retry at the same source revision reuses the version tag.
5. The optional publish-changelog action projects explicitly public verified releases into the organization JSON feed without a database. See [public changelog](docs/changelog-feed.md). The live publisher credential and SSR binding are not yet configured. Never expose source_key or the raw plan/evidence in public responses.

## Local usage

Node 22+; no npm dependencies.

```sh
node --test tests/*.test.mjs
node scripts/release.mjs prepare --metadata examples/release-metadata.json --output /tmp/release-plan.json --repository dotcomrow/example
node scripts/release.mjs finalize --plan /tmp/release-plan.json --evidence /tmp/verified-production.json --notes /tmp/release-notes.md --changelog /tmp/changelog.json
```

The example is test data, not a verified release. Do not use it to publish.

## GitHub Actions integration

The private repository must be enabled for use by authorized organization repositories under Actions access settings. Call the composite actions at a reviewed commit SHA (not a floating branch), after checkout with fetch-depth: 0 and correct permissions. See [integration and rollout](docs/integration.md).

No new application, database or secret provider is needed for the core tooling. Keep release publication serialized for each caller's tag namespace and use the repository's existing branch and environment safeguards.

## Security / rollout

See [secrets migration policy](standards/secrets.md). Repository-local AGENTS.md remains authoritative for local conventions. The shared rules in [dotcomrow/.github](https://github.com/dotcomrow/.github/blob/main/AGENTS.md) supplement—not replace—those instructions. Subscriber access is a separate authorization workstream. No secrets are committed here.

## License

Original work in this repository is licensed under the
[GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
Third-party materials and files with separate license notices retain their own terms.

# Integration and rollout

## Pilot order

1. Verify the shared action CI and private Actions repository sharing.
2. Use user-preferences-service as a pilot. Preserve its existing prod branch, GHCR latest and sha tags, manifests, checks, and restart mechanism. Do not change its running pods merely to test this tool.
3. Inventory stable tags and select a baseline. Use separate stable tag namespaces where a repository publishes several independent packages. Existing shell-build-* build identifiers remain compatible; do not rewrite tags.
4. Add prepare after tests and before image build. Transfer the exact plan as a trusted build artifact to the deployment stage. Serialize release planning through verified deployment per namespace; avoid stale promotion of latest. Do not enable automatic release publication until the actual rollout verification path is proven.
5. For Kubernetes, verify desired revision, actual image digests for all intended containers/replicas, rollout completion, readiness and production health. For Cloudflare, verify the actual deployed worker/version and public endpoint after Terraform apply. A healthy Argo application or successful build alone is not sufficient.
6. Produce a verifier-owned evidence document. The finalize action validates the contract and correlation; it does not contact Kubernetes, Cloudflare or package registries and must not be used with fabricated evidence. Example shape:

```json
{
  "environment": "production",
  "verified": true,
  "source_sha": "<full git sha>",
  "available_at": "<UTC ISO timestamp>",
  "artifact_kind": "container",
  "artifact_digest": "sha256:<64 hex characters>",
  "verification_reference": "<internal verified deployment identity>"
}
```

7. In a trusted production workflow invoke prepare/finalize using the reviewed shared commit ref, grant contents:write only to the release job and expose GH_TOKEN from the caller when publishing. The finalize action defaults to no GitHub write. It creates a lightweight tag only if missing and verifies the exact existing tag target; it never force-pushes or overwrites a release. Existing tag namespaces, protection rules and release channels remain authoritative. A GitHub release is not itself a deployment event.
8. Use the database-free [public JSON feed](changelog-feed.md). The publisher projects only approved presentation fields, updates by stable slug, and retains the first release date on retry. The finalize payload remains internal. Internal releases produce no public entry. Do not publish historical examples as real records.
9. Add SSR list binding and filter/pagination tests, then validate preview and enable publication for one explicitly eligible public product. Roll out incrementally.

## Current boundaries

- No API credentials or new Kubernetes resources are required by these initial scripts.
- The shared repository is private; Actions cross-repository use requires organization configuration.
- No automated production deployment or live public feed publication is enabled yet.
- Do not replace the existing shell release tooling, CMS runbook, or any bootstrap mechanisms until verified in the relevant environment.

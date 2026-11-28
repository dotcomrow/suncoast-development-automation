# Agent instructions

Read the organization baseline at https://github.com/dotcomrow/.github/blob/418e61629c637a2ffdd42daeff02eec6f9e1bcf5/AGENTS.md and preserve repository-specific contracts.

This repository contains shared tooling, not application infrastructure. Run node --test tests/*.test.mjs on every code change. Maintain backward-compatible release contract versions or introduce a new schema version; keep the validation code and schema consistent. Never embed credentials. Public release content is explicit opt-in; production evidence must come from the actual trusted deployment verifier. Do not assume a mutable latest tag proves a deployed revision.

Do not modify callers or enable automatic production publication before testing the pilot integration. Preserve latest publication/consumption for dotcomrow-owned Docker images, add immutable tags when useful, and do not modify existing secrets bootstrap paths.

# Secrets migration and subscriber visibility policy

Scope: audit all active dotcomrow repositories; do not change cluster bootstrap or live secrets without verified dependency inventory and an application-by-application rollout.

- The External Secrets Operator is currently declared by argocd-post-install/apps/external-secrets.yaml; tf-k8s-cluster-infra includes foundational Vault/bootstrap provisioning. Sync waves alone do not prove readiness. Establish actual Vault authentication, controller/CRD and SecretStore readiness before conversion.
- For eligible post-bootstrap workload credentials prefer namespace-specific Vault SecretStore / ExternalSecret using least-privilege workload identity. The user-preferences-service manifests are a reference, subject to live verification.
- Preserve existing target Secret name, keys and rotation/reload semantics. Establish provider values and verify access before switching; avoid competing controllers, owner references and deletion-policy hazards. Roll out and verify workloads before retiring previous producers. Maintain rollback.
- Preserve credentials required before ESO, its provider or its authentication are available. Review dynamic Vault credentials, operator-generated TLS material, controller-owned tokens and bootstrap exceptions independently; do not blindly convert them.
- Audit Git history, Terraform state, rendered manifests, ConfigMaps, CI logs, dashboard/log access and application configuration without printing secret values. Rotate any confirmed exposed credentials; deletion from HEAD is insufficient.
- Subscriber observer access must use explicitly allowlisted resource kinds/namespaces or curated sanitized views; no Secret list/get/watch, no exec/attach/port-forward/proxy, no credential-bearing diagnostics, no raw customer data, no secret-provider permissions. Verify real effective access including inherited RBAC and Teleport/Argo/Keycloak mappings before granting access. ESO does not eliminate Kubernetes Secret objects.

Audit and migration status: pending workstation/cluster access. No live migrations are performed by this repository.

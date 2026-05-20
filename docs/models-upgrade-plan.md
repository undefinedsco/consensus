# Models Upgrade Plan

`@undefineds.co/models` should evolve into the official Pod storage contract
package. Consensus depends on that package for durable semantics; it must not
copy paths or predicates into app shells.

## Required Additions

1. Descriptor exports for official resources.
2. A descriptor registry API.
3. `pod_schema` helpers for descriptor discovery and local matching.
4. `pod_storage` validation helpers that produce typed plans.
5. Repository-backed commit helpers for supported resources.
6. Contract tests proving descriptor fields match schema predicates and storage bases.

## First Descriptor

The first descriptor should be `udfs.credential.v1`, backed by the existing
credential resource:

- storage base: `/settings/credentials.ttl`
- unique key: `service + providerId + secretType`
- merge policy: `upsert`
- writable fields: `label`, `apiKey`, `status`
- secret field: `apiKey`

The current schema has provider, service, status, apiKey, baseUrl, proxyUrl,
label, default/usage fields, and OAuth fields. It should gain explicit
descriptor-facing fields only if needed:

- `providerId`: stable provider string for generic tool requirements.
- `secretType`: stable secret kind such as `api-key` or `tunnel-token`.

If `provider` URI is sufficient for AI providers, keep it for AI-provider links;
do not overload it for infrastructure credentials like Cloudflare tunnel tokens.

## Package Boundary

Models owns:

- descriptor definitions,
- storage bases and subject templates,
- field predicates,
- supported operations,
- validation rules,
- repository-backed writes.

Consensus owns:

- multi-turn disambiguation,
- descriptor recommendation,
- candidate/proposal guidance,
- model registry and promotion policy.

Secretary owns:

- user interaction,
- asking clarification questions,
- requesting validation/commit,
- explaining the result.

## Upgrade Sequence

1. Add descriptor types in `@undefineds.co/models`.
2. Add `credentialDescriptor`.
3. Add `createDescriptorRegistry`.
4. Add descriptor/schema parity tests.
5. Add `pod_schema.describe/list/match` exports.
6. Add `pod_storage.validate` for credential upsert.
7. Add repository-backed credential commit helper.
8. Replace local Consensus MVP descriptor copy with package import.

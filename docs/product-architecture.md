# Consensus Product Architecture

Consensus is an independent product for reaching shared Solid schema agreement.
It has its own UI and Responses-compatible API, but the public facts it produces
are Solid resources, not a private database contract.

The core question remains:

```text
Given this storage intent, which shared schema URI should be used?
```

Consensus is not the LinX chat store, and it is not an agent scheduler.
Consensus product conversations, whether anonymous or authenticated, are stored
in the Consensus Pod. Public shared facts are a separate area of that Pod and
contain only sanitized modeling samples, decisions, and promotion records.
Long-running work uses xpod's high-level task and agent runtime; Consensus does
not build or expose its own queue, scheduler, or worker runtime.

## Product Surfaces

Consensus has three user-facing surfaces:

- Consensus UI: a model encyclopedia for browsing schemas, field semantics,
  samples, proposal history, jury votes, decisions, and promotion status.
- Responses API: `POST /v1/conversations` plus `POST /v1/responses` for
  stateful modeling discussions with structured output.
- Product tools: `schema.search(query)`, `schema.describe(uri)`,
  `proposal.submit(sample)`, and `decision.get(uri | proposalUri)` for SDKs,
  AI Secretary, CLI, App, TUI, runtimes, tools, and MCP servers.

Local clients can still expose `pod_schema` and `pod_storage` helpers, but those
helpers are adapters around schema URIs and descriptor-backed writes. They are
not a separate Consensus protocol.

## Data Ownership And Sample Boundary

Consensus follows a strict ownership split:

- Consensus Pod private product area: stores Responses `Conversation`,
  `Response`, product message items, actor metadata, task runs, and raw product
  interaction needed to operate Consensus.
- Consensus Pod public modeling area: stores only modeling artifacts such as
  `ModelingSample`, `SchemaEvidence`, `DescriptorProposal`, `JuryVote`,
  `ConsensusDecision`, and `PromotionRecord`.
- User Pod: is not the default storage owner for Consensus product chats. A
  logged-in user's WebID may be recorded as actor/provenance metadata, but the
  Consensus conversation still belongs to the Consensus Pod.
- xpod Runtime/Scheduler: runs background task and agent work for crawling,
  sampling, jury review, and publishing.

Consensus can keep the complete product conversation in its private product area.
That private record is not a public schema fact and must not be synchronized into
the public modeling catalog. A message can contribute to public modeling only
through an explicit sample resource. By default that `ModelingSample` contains:

- a sanitized competency question,
- field semantics and expected cardinality,
- a small example shape with secrets and personal data removed,
- `sourceMessage` or `sourceThread` as a URI when the source can be referenced
  without disclosure,
- or a source hash when even the URI would disclose too much.

Raw excerpts are an exception path. They may enter the public modeling area only
when the user explicitly authorizes that use, and the sample must record consent
and provenance. Public sample writes must never include raw secrets, private
payloads, or complete chat transcripts.

Anonymous usage is first-class. When no WebID is present, Consensus creates a
pseudonymous actor such as `anonymousId` and stores the conversation in the
Consensus Pod private product area. When a WebID is present, Consensus stores the
same kind of private product record with `actorWebId` metadata. Authentication
changes provenance and access policy; it does not move the product chat to the
user Pod.

All durable relations use URI-valued fields. `sourceMessage`, `sourceThread`,
`schemaUri`, `proposalUri`, `decisionUri`, `evidence`, and `promotedFrom` are
links to resources. Local ids may exist inside UI state, logs, idempotency keys,
or route params, but they must not carry public semantic relationships.

## Public Schema Resources

The public Consensus Pod is the shared fact source for community schema
agreement. It should contain resources in these families:

```text
SchemaTerm
ModelingSample
SchemaEvidence
DescriptorProposal
JuryVote
ConsensusDecision
PromotionRecord
```

Typical relations:

```ts
type ModelingSample = {
  uri: string
  competencyQuestion: string
  fieldSemantics: Record<string, unknown>
  exampleShape: Record<string, unknown>
  sourceMessage?: string
  sourceThread?: string
  sourceHash?: string
  consent?: string
  provenance: string
}

type ConsensusDecision = {
  uri: string
  schemaUri: string
  proposalUri: string
  evidence: string[]
  status: 'verified-community' | 'rejected' | 'superseded'
}
```

`verified-community` is the highest status an automated Consensus jury can
produce. `official` still requires publishing through `@undefineds.co/models`,
including versioning, tests, release notes, and a formal descriptor export.

## Private Product Resources

The Consensus Pod private product area contains resources that are necessary to
operate the product but are not public schema facts:

```ts
type ConsensusConversation = {
  uri: string
  storageScope: 'consensus-pod-private'
  visibility: 'private'
  protocol: 'openai-responses'
  actor:
    | { kind: 'anonymous'; anonymousId: string }
    | { kind: 'solid-webid'; webId: string }
  metadata: Record<string, unknown>
  items: string[]
}

type ConsensusResponseItem = {
  uri: string
  storageScope: 'consensus-pod-private'
  visibility: 'private'
  conversation: string
  responseId: string
  input: unknown
  result: ConsensusModelingResult
  metadata: Record<string, unknown>
}
```

These resources may reference public modeling resources, and public modeling
resources may reference them through URI/hash/provenance when disclosure is safe.
The public area must not copy private transcripts by default.

The MVP store keeps an in-memory index for fast tests and local demos, but it can
also receive a `ConsensusPodClient` that writes every private and public resource
to its URI as a JSON-LD document. This keeps the product boundary pointed at the
Consensus Pod even before the xpod 0.3 runtime is available.

## Protocol

Consensus must stay OpenAI Responses-compatible at the wire layer.

- Create durable modeling discussion state with `POST /v1/conversations`.
- Continue a modeling discussion with `POST /v1/responses` and the
  `conversation` request field.
- Return modeling decisions as structured JSON response text under a declared
  JSON schema.
- Do not expose a custom `consensus.ask({ conversationId })` protocol.
- SDKs may wrap the protocol with convenience helpers, but wrappers must not
  become the product boundary.

Product-level capabilities:

```ts
schema.search(query)
schema.describe(uri)
proposal.submit(sample)
decision.get(uri | proposalUri)
```

Those helpers resolve, inspect, or submit Solid resources by URI. They do not
return `modelId`, `descriptorId`, or `proposalId` as relationship fields.

## Result States

Consensus result shapes use schema URIs as the public identifier:

```ts
type ConsensusModelingResult =
  | {
      status: 'resolved'
      schemaUri: string
      fieldMapping: Record<string, unknown>
      confidence: number
      evidence: string[]
    }
  | {
      status: 'candidate_schemas'
      candidates: Array<{
        schemaUri: string
        confidence: number
        difference: string
        evidence: string[]
      }>
    }
  | {
      status: 'needs_clarification'
      questions: Array<{
        id: string
        question: string
        options?: string[]
      }>
    }
  | {
      status: 'needs_model_proposal'
      proposalSeed: {
        title: string
        samples: ModelingSample[]
        reason: string
      }
    }
  | {
      status: 'unsupported'
      reason: string
    }
```

Implementation code may keep local runtime ids, but Responses, API helpers, CLI
output, and durable Pod links should expose `schemaUri` and other URI fields.

## Runtime Boundary

Consensus uses xpod as a high-level task and agent runtime. The architecture can
assume a high-level internal capability shaped like:

```ts
xpod.tasks.submit({
  type: 'consensus.jury.vote-descriptor',
  input,
  target: consensusPublicPod,
  priority: 'normal',
  idempotencyKey,
})
```

Consensus should not depend on Inngest APIs directly. Inngest may be an xpod
implementation detail, but Consensus documentation and product code should speak
in terms of xpod tasks, agents, targets, idempotency, retries, and results.
xpod 0.3 may materialize these through `Task`, `Run`, and `RunStep` resources
rather than a public `/v1/tasks` API; Consensus only relies on the high-level
task submission/execution boundary.

Required task types are split into collection and induction families:

```text
consensus.schema.collect-source
consensus.schema.extract-terms
consensus.evidence.collect-usage
consensus.sample.induce-modeling
consensus.proposal.generate-descriptor
consensus.jury.vote-descriptor
consensus.decision.aggregate
consensus.catalog.publish-verified
```

xpod owns claim/execute, retry, concurrency limits, schedules, failure records,
and observability. Consensus handlers receive task URIs, payload URIs, and a
Consensus public Pod context. Handlers write outputs back to the public Pod and
mark the xpod task completed, failed, or retryable through the xpod task API.

The detailed task contract is maintained in `docs/xpod-task-design.md`.
Consensus requires xpod `0.3.1` or newer for the public
`@undefineds.co/xpod/api/tasks` boundary and verifies that `TaskService`
materializes Consensus tasks into xpod `Task -> Run -> RunStep` state.
The product route `/v1/responses` writes private conversation resources first
and then submits resolved responses as `consensus.sample.induce-modeling`
tasks. Explicit collection or induction tasks can be submitted through
`/v1/xpod/tasks`.
`npm start` can be wired to a real Consensus Pod by setting
`CONSENSUS_PUBLIC_POD_BASE`, `CONSENSUS_PRIVATE_POD_BASE`, and either
`CONSENSUS_POD_TOKEN` or `CONSENSUS_POD_AUTHORIZATION`. An optional
`CONSENSUS_XPOD_TASKS_ENDPOINT` provides the external `xpod.tasks.submit`
facade when the service is not constructed with an in-process `TaskService`.
Set `CONSENSUS_REQUIRE_XPOD_TASKS=true` in deployments that must treat xpod
task submission as mandatory instead of a best-effort background integration.

## Workflow

The background workflow has four lanes:

1. Crawler: xpod schedules `consensus.schema.collect-source`; the handler fetches public
   schema documents and writes `SchemaSource`, `SchemaTerm`, and
   `SchemaEvidence` resources with provenance.
2. Sample: the UI/service stores the product conversation in the Consensus Pod
   private product area, then `consensus.sample.induce-modeling` derives a
   sanitized `ModelingSample` for the public modeling area according to the
   active sharing policy.
3. Proposal: `consensus.proposal.generate-descriptor` turns samples and schema evidence
   into candidate `DescriptorProposal` resources.
4. Jury: `consensus.jury.vote-descriptor` runs multiple agents/models in parallel and
   writes `JuryVote` resources about candidate schema URIs and field mappings.
5. Decision: `consensus.decision.aggregate` computes disagreement,
   confidence, and fingerprint similarity, then writes a `ConsensusDecision`.
6. Publish: `consensus.catalog.publish-verified` exposes successful decisions as
   `verified-community`; official promotion still goes through an
   `@undefineds.co/models` release.

## First Product Loop

The first accepted loop is intentionally narrow:

```text
User intent: save a Cloudflare token
  -> Consensus asks whether it is an API token or tunnel token
  -> User answers tunnel-token
  -> Consensus resolves https://vocab.xpod.dev/credential#Credential
  -> schema.describe(uri) describes the descriptor
  -> pod_storage validates an upsert
  -> pod_storage commits a resource-shaped record
```

This proves:

- the product can clarify ambiguous modeling intent,
- the answer is tied to a durable conversation,
- the result maps to an official schema URI,
- storage is descriptor-backed instead of prompt-invented,
- the Secretary/tool layer can execute the decision.

## Non-Goals For MVP

- No custom chat protocol beyond Responses-compatible Conversations and
  Responses.
- No Consensus-owned scheduler, queue, or agent runtime.
- No user-Pod dependency for Consensus product conversations.
- No complete chat synchronization into the public modeling area.
- No public raw sample library without explicit consent and provenance.
- No automatic `official` promotion without an `@undefineds.co/models` release.

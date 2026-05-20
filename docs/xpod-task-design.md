# xpod 0.3 Task Design

Consensus does not own a scheduler, queue, worker runtime, or agent runtime.
xpod 0.3 owns those mechanics. Consensus owns the task semantics, payload
resources, handlers, and the Solid resources that task results write.

The integration target is:

```ts
xpod.tasks.submit({
  type,
  input: { resourceUri },
  target: consensusPublicPod,
  priority,
  idempotencyKey,
})
```

Consensus must not depend on Inngest APIs directly. If xpod uses Inngest
internally, that remains an xpod implementation detail.
xpod 0.3 may expose this as internal `TaskService` calls and materialized
`Task -> Run -> RunStep` resources instead of a public `/v1/tasks` protocol.
Consensus should bind to the high-level task/handler contract, not to a specific
transport.

## Pod Targets

- `https://consensus.xpod.dev/private/` stores private product resources:
  Responses conversations, response items, actor metadata, task runs, and
  operational provenance.
- `https://consensus.xpod.dev/public/` stores public modeling facts:
  schema sources, schema terms, evidence, sanitized samples, proposals, votes,
  decisions, and promotion records.

Anonymous and authenticated users both write product conversation state to the
private Consensus Pod area. Authentication only changes actor/provenance
metadata and access policy.

## Collection Tasks

Collection tasks gather public schema material and usage evidence. They must not
copy private Consensus conversations or user Pod content.

| Task Type | Input Resource | Output Resources |
| --- | --- | --- |
| `consensus.schema.collect-source` | `SchemaSourceSeed` with source URL and crawl policy | `SchemaSource`, `SchemaEvidence` |
| `consensus.schema.extract-terms` | `SchemaSource` URI | `SchemaTerm`, `SchemaEvidence` |
| `consensus.evidence.collect-usage` | schema URI plus public evidence source URI | `SchemaEvidence` |

Collection handlers should be idempotent by task type, source URI, target Pod,
and normalized source URL.

## Induction Tasks

Induction tasks summarize product usage into public modeling facts and converge
on schema decisions.

| Task Type | Input Resource | Output Resources |
| --- | --- | --- |
| `consensus.sample.induce-modeling` | private `ConsensusConversation` and optional `ConsensusResponseItem` URI | sanitized `ModelingSample` |
| `consensus.proposal.generate-descriptor` | `ModelingSample` plus candidate schema URIs | `DescriptorProposal` |
| `consensus.jury.vote-descriptor` | `DescriptorProposal` URI and jury profile | `JuryVote` |
| `consensus.decision.aggregate` | proposal URI plus vote URIs | `ConsensusDecision` |
| `consensus.catalog.publish-verified` | `ConsensusDecision` URI | `PromotionRecord` |

`consensus.sample.induce-modeling` is the only task that reads private product
conversation resources. Its output must pass the same public sample sanitizer as
manual `proposal.submit` calls. It may write `sourceMessage`, `sourceThread`,
`sourceHash`, or private Consensus resource URIs as provenance, but it must not
publish complete transcripts by default.

## Handler Contract

Every Consensus task handler receives:

- the xpod task URI,
- a task payload URI or `input.resourceUri`,
- the target Consensus Pod base,
- a service/session context with access to the Consensus Pod,
- retry metadata and idempotency key.

Every handler must:

- read inputs by URI, not by opaque local ids,
- write output resources to the target Consensus Pod,
- return output resource URIs,
- mark the task completed, failed, or retryable through xpod,
- avoid duplicate output resources when retried with the same idempotency key.

The MVP handler registry is `src/xpod-task-handlers.js`. It is intentionally
transport-neutral: xpod can call it from `TaskService`, an internal worker, or a
future public task API as long as it passes `{ type, input }` and a Consensus Pod
store/session. Current handlers cover:

- schema source collection,
- schema term extraction,
- public usage evidence collection,
- private conversation to sanitized `ModelingSample` induction,
- descriptor proposal generation,
- jury vote writing,
- decision aggregation,
- verified catalog publishing.

Collection handlers write only public schema/evidence resources. The sample
induction handler is the only handler that reads private Consensus product
conversation resources, and its public output still goes through the same
sanitized proposal path used by manual `proposal.submit`.

`src/consensus-pod-client.js` provides the current fetch-based persistence
adapter. In MVP tests it writes JSON-LD documents with `@id` set to the resource
URI and `@type` set to the Consensus resource class. When xpod 0.3 supplies a
real Pod session, the same store can be constructed with that session-backed
client so handler outputs land in the Consensus Pod instead of only the in-memory
index.

## Adapter Boundary

Consensus keeps the task contract and adapter code separate from the in-memory
MVP store:

- `src/xpod-task-contracts.js` defines URI-based collection and induction task
  contracts.
- `src/xpod-task-adapter.js` accepts an injected `xpod` object and calls
  `xpod.tasks.submit(...)` when that capability exists.
- The same adapter also supports a `TaskService`-compatible object at
  `xpod.taskService.createTask(...)`. In that mode it creates a `once` task with
  the Consensus task payload embedded in the prompt and mirrored in
  `metadata.consensusTask`.

The adapter validates that every task is anchored to a resource URI such as
`resourceUri`, `conversationUri`, `proposalUri`, or `decisionUri`. It also
generates deterministic idempotency keys from task type, target Pod, and anchor
URI. This keeps the current MVP testable while allowing product routes to use
xpod 0.3.1 task materialization without depending on xpod internals.

`src/xpod-task-executor.js` completes the opposite side of the boundary. It
extracts a Consensus task payload from xpod Task/Run `metadata.consensusTask` or
from the JSON prompt generated by the adapter, then calls the handler registry
and returns a RunStep-shaped result containing output resource URIs. This lets
xpod own task creation/materialization while Consensus owns task semantics and
handler execution.

## Status After xpod 0.3 Dependency Upgrade

Consensus depends on xpod 0.3 and includes a runtime capability probe in
`src/xpod-capabilities.js`. The required public boundary is
`@undefineds.co/xpod/api/tasks`, introduced for the xpod `0.3.1` release line.
Consensus must not import `dist/api/tasks/*` directly.

Current dependency expectations:

- Consensus `package.json` should depend on `@undefineds.co/xpod@^0.3.1` or
  newer once the npm package is published.
- `@undefineds.co/xpod/api/tasks` must export `TaskService`,
  `TaskTriggerKind`, `InngestTaskScheduler`, and related task contract types.
- `createConsensusXpodTaskAdapter` can consume either a future
  `xpod.tasks.submit(...)` facade or a concrete xpod `TaskService` instance.
- xpod 0.3 task docs and types model execution as `Task -> Run -> RunStep`.

Current integration checklist:

1. xpod `0.3.1` or newer must be installed with
   `@undefineds.co/xpod/api/tasks`.
2. `/v1/responses` stores private product conversation/response resources first,
   then submits `consensus.sample.induce-modeling` through
   `createConsensusXpodTaskAdapter` when the modeling result is resolved.
3. `/v1/xpod/tasks` submits explicit collection or induction tasks through the
   same adapter.
4. Tests must cover collection task smoke paths, anonymous private conversation
   induction, sanitized public `ModelingSample` output, and proposal/jury/
   decision/publish handlers.
5. `/v1/conversations` and `/v1/responses` remain OpenAI
   Responses-compatible; xpod task metadata is returned only under response
   metadata.

# Consensus

Consensus is an independent product for shared Solid schema agreement. It
provides a UI and Responses-compatible API for deciding which schema URI should
be used for durable Pod data.

Core principles:

- Consensus is a standalone product, not a LinX chat module.
- The wire protocol stays OpenAI Responses-compatible:
  `POST /v1/conversations` and `POST /v1/responses`.
- Consensus supports anonymous and authenticated use. In both cases, product
  conversation state is stored in the Consensus Solid Pod.
- The Consensus Pod has a private product area for Responses conversations and
  task runs, plus a public modeling area for shared schema facts.
- The public modeling area stores only sanitized modeling artifacts such as
  `ModelingSample`, `SchemaEvidence`, `DescriptorProposal`, `JuryVote`,
  `ConsensusDecision`, and `PromotionRecord`.
- Public result and relation fields use URIs, especially `schemaUri`; do not use
  `modelId`, `descriptorId`, or `proposalId` as public relationship carriers.
- xpod owns high-level task and agent runtime work. Consensus does not build its
  own scheduler, queue, or runtime. Consensus depends on xpod 0.3 and uses the
  public `@undefineds.co/xpod/api/tasks` boundary when available.
- Automated Consensus decisions can produce `verified-community`; `official`
  schemas must be released through `@undefineds.co/models`.

## Run

```bash
npm test
npm run demo
npm start
```

The service listens on `http://localhost:8787` by default.

Runtime environment:

- `CONSENSUS_PUBLIC_POD_BASE` - public modeling resource base.
- `CONSENSUS_PRIVATE_POD_BASE` - private product conversation/resource base.
- `CONSENSUS_POD_TOKEN` or `CONSENSUS_POD_AUTHORIZATION` - authorization used
  when writing Consensus Pod resources.
- `CONSENSUS_XPOD_TASKS_ENDPOINT` - optional xpod task facade endpoint for
  `xpod.tasks.submit(...)` integration.
- `CONSENSUS_XPOD_TASKS_TOKEN` or `CONSENSUS_XPOD_TASKS_AUTHORIZATION` -
  optional authorization for the xpod task facade.
- `CONSENSUS_REQUIRE_XPOD_TASKS=true` - fail resolved `/v1/responses` requests
  instead of silently skipping background task submission when xpod is not
  configured.

## Product Capabilities

- `schema.search(query)` finds candidate schemas.
- `schema.describe(uri)` returns descriptor details for a schema URI.
- `proposal.submit(sample)` submits a sanitized modeling sample or proposal seed.
- `decision.get(uri | proposalUri)` reads published decision facts.

## Current Modules

- `src/responses-app.js` - in-memory Responses-compatible app.
- `src/modeling-engine.js` - deterministic MVP modeling resolver.
- `src/descriptors.js` - initial official descriptor registry.
- `src/tools/pod-schema.js` - local descriptor discovery tool.
- `src/tools/pod-storage.js` - descriptor-backed validate/commit tool.
- `src/consensus-pod-store.js` - MVP Consensus Pod store with private product
  records, public modeling facts, and xpod task contracts.
- `src/consensus-pod-client.js` - fetch-based JSON-LD Pod client for writing
  Consensus resources by URI.
- `src/public-consensus-store.js` - legacy compatibility re-export for earlier
  MVP imports.
- `src/xpod-task-contracts.js` - collection and induction task contracts for
  the xpod 0.3 boundary.
- `src/xpod-task-adapter.js` - injectable adapter that turns Consensus task
  requests into xpod `tasks.submit` calls or xpod `TaskService` materialization.
- `/v1/responses` - stores product conversation data in the private Consensus
  Pod and submits resolved modeling responses to xpod as
  `consensus.sample.induce-modeling` tasks.
- `/v1/xpod/tasks` - product route for explicit collection or induction task
  submission through the same xpod adapter.
- `src/xpod-task-handlers.js` - MVP handler registry for xpod-materialized
  collection and induction tasks.
- `src/xpod-task-executor.js` - adapter that extracts Consensus task payloads
  from xpod Task/Run prompt or metadata and executes handlers.
- `src/xpod-capabilities.js` - runtime probe for xpod 0.3 task API exports.
- `test/consensus-flow.test.js` - first accepted product loop.

## Docs

- `docs/product-architecture.md` - product boundary, data ownership, and MVP
  loop.
- `docs/xpod-task-design.md` - xpod 0.3 collection and induction task contract.
- `docs/models-upgrade-plan.md` - required `@undefineds.co/models` upgrades.
- `docs/secretary-tools-and-skills.md` - AI Secretary tools and skill behavior.
- `skills/ai-secretary-consensus/SKILL.md` - skill draft.
- `docs/research-ontology-consensus.md` - earlier ontology consensus research
  notes.

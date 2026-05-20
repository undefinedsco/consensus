# Consensus Agent Guide

Consensus is a product repository for shared Pod modeling decisions.

## Rules

- Keep the wire protocol OpenAI Responses-compatible: `/v1/conversations` and `/v1/responses`.
- Do not introduce a custom `consensus.ask({ conversationId })` service protocol.
- Treat `@undefineds.co/models` as the future source of official descriptors, schema predicates, storage bases, and repository-backed commits.
- Do not copy secrets, API keys, or local Claude configuration into commits.
- Product language can be Chinese or English, but protocol and code identifiers should stay stable English.

## Acceptance

The MVP acceptance gate is:

```bash
npm test
```

The required proof is one complete modeling round from ambiguous user intent to
descriptor-backed storage commit.

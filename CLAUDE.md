# CLAUDE.md

This repository is the Consensus product MVP.

Consensus is a Responses-compatible modeling advisor for shared Pod storage
contracts. It starts from the earlier ontology consensus research, but the
current product boundary is practical:

- expose `/v1/conversations` and `/v1/responses`,
- resolve ambiguous storage intents into model descriptors,
- validate writes through `pod_schema` and `pod_storage`,
- keep `@undefineds.co/models` as the future source of official descriptors and
  repository-backed commits.

## Current Acceptance Gate

```bash
npm test
```

The required proof is one full modeling round:

```text
Cloudflare token intent
  -> clarification question
  -> tunnel-token answer
  -> udfs.credential.v1 resolution
  -> descriptor lookup
  -> storage validation
  -> storage commit
```

## Important Files

- `README.md` — product overview and run instructions.
- `docs/product-architecture.md` — product boundary and MVP loop.
- `docs/models-upgrade-plan.md` — required `@undefineds.co/models` upgrades.
- `docs/secretary-tools-and-skills.md` — Secretary tool and skill design.
- `docs/research-ontology-consensus.md` — preserved research notes.
- `skills/ai-secretary-consensus/SKILL.md` — Secretary skill draft.

## Rules

- Do not add a custom `consensus.ask({ conversationId })` protocol.
- Pass conversation continuation through the Responses `conversation` field.
- Do not commit local credentials or Claude configuration.
- Keep code dependency-light until the first product loop is stable.

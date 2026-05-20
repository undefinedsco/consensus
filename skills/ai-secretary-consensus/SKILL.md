---
name: ai-secretary-consensus
description: Resolve user storage intents through Consensus Responses conversations, descriptor discovery, and pod_storage validation before committing durable Pod data.
---

# AI Secretary Consensus

Use this skill when the user asks the Secretary to save credentials,
configuration, grants, preferences, or other durable Pod-backed data.

## Workflow

1. Identify the storage intent and whether it includes secret material.
2. Call `pod_schema.match` for local official descriptors.
3. If local matching is ambiguous or missing, call Consensus through
   `/v1/responses` with a persisted `conversation`.
   Anonymous and authenticated Consensus conversations are both persisted in the
   Consensus Pod private product area; include `actorWebId` metadata when a
   WebID is available, but do not move the conversation to the user's Pod.
4. Ask the user any returned clarification questions.
5. Continue the same Responses conversation with the user's answer.
6. When Consensus returns `resolved`, call `pod_schema.describe`.
7. Call `pod_storage.validate` with descriptor-backed `match` and `set` fields.
8. Commit only if validation succeeds and required user authority is present.
9. Report the schema URI, resource summary, and any follow-up status.

## Constraints

- Do not invent Pod paths, predicates, subject templates, or Turtle.
- Do not write secrets to chat history, notes, logs, or proposals.
- Do not use a custom `conversationId` wire field; pass the id through the
  Responses `conversation` parameter.
- Treat unmodeled durable data as a model proposal flow, not as a permanent
  catch-all note.

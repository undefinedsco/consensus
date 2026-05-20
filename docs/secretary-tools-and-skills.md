# AI Secretary Tools And Skills

AI Secretary should use Consensus through tools, not through prompt-side path
guessing.

## Tools

### `consensus.responses.create`

Starts or continues a modeling conversation.

Input:

- `model`
- `conversation`
- `input`
- `metadata`
- optional structured output schema

Output:

- a Responses-compatible response object,
- structured text containing `ConsensusModelingResult`.

Storage boundary:

- anonymous and authenticated Consensus conversations are stored in the
  Consensus Pod private product area,
- authenticated calls may include `actorWebId` metadata for provenance,
- the Secretary must not assume the user's Pod owns Consensus product chat.

### `pod_schema.describe`

Returns the descriptor for a schema URI.

Use when Consensus returns `resolved` or `candidate_schemas`.

### `pod_schema.match`

Local-only descriptor matching. Use this before Consensus when local official
descriptors are enough.

### `pod_storage.validate`

Creates a storage plan from descriptor-backed mutation input. The Secretary may
show this plan to the user before commit.

### `pod_storage.commit`

Commits a validated plan through the shared model/repository boundary.

## Skill: `ai-secretary-consensus`

The skill should guide Secretary through this sequence:

1. Restate the user storage intent.
2. Try local `pod_schema.match`.
3. If ambiguous, call Consensus `/v1/responses`.
4. Ask the user any returned clarification questions.
5. Resolve to a descriptor and field mapping.
6. Call `pod_storage.validate`.
7. Show a concise confirmation when the write is new, ambiguous, or sensitive.
8. Call `pod_storage.commit` only after validation and required authority.
9. Report the saved schema URI and resource summary.

## Safety Rules

- Never invent Pod paths.
- Never invent RDF predicates.
- Never store a secret in free-form notes.
- Never bypass descriptor validation.
- Never commit a low-confidence or ambiguous plan without user confirmation.
- Mask secret values in summaries and logs.

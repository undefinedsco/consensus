import { randomUUID } from "node:crypto"
import { consensusTypes } from "./consensus-types.js"
import { createDescriptorRegistry } from "./descriptors.js"
import {
  createXpodTaskContracts,
  defaultPrivatePodBase,
  defaultPublicPodBase,
  normalizePodBase,
} from "./xpod-task-contracts.js"

export { consensusTypes } from "./consensus-types.js"

const verifiedCommunity = "verified-community"

export function createConsensusPodStore({
  registry = createDescriptorRegistry(),
  publicPodBase = defaultPublicPodBase,
  privatePodBase = defaultPrivatePodBase,
  podClient,
  now = () => new Date().toISOString(),
} = {}) {
  const base = normalizePodBase(publicPodBase)
  const privateBase = normalizePodBase(privatePodBase)
  const facts = new Map()
  const privateFacts = new Map()
  const pendingWrites = new Set()
  const decisionsBySchemaUri = new Map()
  const decisionsByProposalUri = new Map()
  const xpodTaskContracts = createXpodTaskContracts({ publicPodBase: base, privatePodBase: privateBase })

  function searchSchema(input = {}) {
    const args = typeof input === "string" ? { query: input } : input
    const candidates = registry.search(args).map((candidate) => {
      const decisions = decisionsBySchemaUri.get(candidate.uri) ?? []
      return {
        schemaUri: candidate.uri,
        resourceKind: candidate.resourceKind,
        class: candidate.class,
        namespace: candidate.namespace,
        source: candidate.source,
        trustLevel: candidate.trustLevel,
        description: candidate.description,
        score: candidate.score,
        matchedFields: candidate.matchedFields,
        communityStatus: latestDecisionStatus(decisions),
        decisions: decisions.map((decision) => decision.uri),
      }
    })

    return { ok: true, candidate_schemas: candidates }
  }

  function describeSchema(input = {}) {
    const schemaUri = typeof input === "string" ? input : input.uri ?? input.schemaUri
    const descriptor = registry.describe(schemaUri)
    if (!descriptor) {
      return invalid("schema_not_found", `Schema not found: ${schemaUri}`)
    }

    const decisions = decisionsBySchemaUri.get(schemaUri) ?? []
    return {
      ok: true,
      schemaUri,
      descriptor,
      decisions: decisions.map((decision) => decision.uri),
      communityStatus: latestDecisionStatus(decisions),
    }
  }

  function submitProposal(input = {}) {
    const sampleInput = input.sample ?? input
    const sampleResult = sanitizeModelingSample(sampleInput)
    if (!sampleResult.ok) return sampleResult

    const inference = inferSchemaForSample(sampleResult.sample)
    if (!inference) {
      return invalid(
        "schema_not_resolved",
        "No known schema matched the sanitized modeling sample.",
      )
    }

    const createdAt = now()
    const sample = {
      uri: artifactUri("modeling-samples"),
      type: consensusTypes.ModelingSample,
      ...sampleResult.sample,
      createdAt,
    }

    const evidence = {
      uri: artifactUri("schema-evidence"),
      type: consensusTypes.SchemaEvidence,
      schemaUri: inference.schemaUri,
      sampleUri: sample.uri,
      confidence: inference.confidence,
      reason: inference.reason,
      provenance: sample.provenance,
      createdAt,
    }

    const proposal = {
      uri: artifactUri("descriptor-proposals"),
      type: consensusTypes.DescriptorProposal,
      schemaUri: inference.schemaUri,
      sampleUri: sample.uri,
      evidence: [evidence.uri],
      title: input.title ?? `Use ${inference.schemaUri} for ${sample.competencyQuestion}`,
      status: "accepted",
      proposedAt: createdAt,
    }

    const vote = {
      uri: artifactUri("jury-votes"),
      type: consensusTypes.JuryVote,
      schemaUri: inference.schemaUri,
      proposalUri: proposal.uri,
      evidence: [evidence.uri],
      vote: "accept",
      confidence: inference.confidence,
      rationale: inference.reason,
      votedAt: createdAt,
    }

    const decision = {
      uri: artifactUri("consensus-decisions"),
      type: consensusTypes.ConsensusDecision,
      schemaUri: inference.schemaUri,
      proposalUri: proposal.uri,
      evidence: [evidence.uri],
      votes: [vote.uri],
      status: verifiedCommunity,
      decidedAt: createdAt,
    }

    addFact(sample)
    addFact(evidence)
    addFact(proposal)
    addFact(vote)
    addFact(decision)
    indexDecision(decision)

    return {
      ok: true,
      sample,
      evidence,
      proposal,
      votes: [vote],
      decision,
    }
  }

  function getDecision(input = {}) {
    const target = typeof input === "string"
      ? input
      : input.uri ?? input.decisionUri ?? input.schemaUri ?? input.proposalUri

    if (!target) {
      return invalid("decision_lookup_required", "Provide a decision URI, schema URI, or proposal URI.")
    }

    const direct = facts.get(target)
    if (direct?.type === consensusTypes.ConsensusDecision) {
      return { ok: true, decision: direct }
    }

    const byProposal = decisionsByProposalUri.get(target)
    if (byProposal) {
      return { ok: true, decision: byProposal }
    }

    const bySchema = decisionsBySchemaUri.get(target)
    if (bySchema?.length) {
      return { ok: true, decision: bySchema.at(-1) }
    }

    return invalid("decision_not_found", `Decision not found: ${target}`)
  }

  function readFact(uri) {
    const fact = facts.get(uri)
    if (!fact) return invalid("fact_not_found", `Consensus fact not found: ${uri}`)
    return { ok: true, fact }
  }

  async function readPersistedFact(uri) {
    if (!podClient?.readResource) return readFact(uri)
    return podClient.readResource(uri)
  }

  function createProductConversation({
    id,
    metadata = {},
    actor = inferActor(metadata),
    createdAt = now(),
  } = {}) {
    const conversation = {
      uri: privateArtifactUri("conversations"),
      type: consensusTypes.Conversation,
      storageScope: "consensus-pod-private",
      visibility: "private",
      protocol: "openai-responses",
      id,
      actor,
      metadata: cloneJson(metadata),
      createdAt,
      items: [],
    }
    addPrivateFact(conversation)
    return conversation
  }

  function appendProductResponse({ conversation, responseId, input, result, metadata = {}, createdAt = now() }) {
    const item = {
      uri: privateArtifactUri("responses"),
      type: consensusTypes.Response,
      storageScope: "consensus-pod-private",
      visibility: "private",
      conversation: conversation.uri,
      responseId,
      actor: inferActor(metadata, conversation.actor),
      input: cloneJsonCompatible(input),
      result: cloneJson(result),
      metadata: cloneJson(metadata),
      createdAt,
    }

    conversation.items.push(item.uri)
    addPrivateFact(conversation)
    addPrivateFact(item)
    return item
  }

  function readPrivateFact(uri) {
    const fact = privateFacts.get(uri)
    if (!fact) return invalid("private_fact_not_found", `Consensus private fact not found: ${uri}`)
    return { ok: true, fact }
  }

  async function readPersistedPrivateFact(uri) {
    if (!podClient?.readResource) return readPrivateFact(uri)
    return podClient.readResource(uri)
  }

  function writePublicFact(fact) {
    if (!isRecord(fact) || !nonEmptyString(fact.uri)) {
      return invalid("fact_uri_required", "Public Consensus facts must include a URI.")
    }
    addFact(cloneJson(fact))
    return { ok: true, fact: facts.get(fact.uri) }
  }

  function writePrivateFact(fact) {
    if (!isRecord(fact) || !nonEmptyString(fact.uri)) {
      return invalid("fact_uri_required", "Private Consensus facts must include a URI.")
    }
    addPrivateFact(cloneJson(fact))
    return { ok: true, fact: privateFacts.get(fact.uri) }
  }

  function listXpodTaskContracts(input = {}) {
    const family = typeof input === "string" ? input : input.family
    const contracts = family
      ? xpodTaskContracts.filter((contract) => contract.family === family)
      : xpodTaskContracts

    return { ok: true, taskContracts: contracts.map(cloneJson) }
  }

  function addFact(fact) {
    facts.set(fact.uri, fact)
    persistFact(fact)
  }

  function addPrivateFact(fact) {
    privateFacts.set(fact.uri, fact)
    persistFact(fact)
  }

  function persistFact(fact) {
    if (!podClient?.writeResource) return

    const write = Promise.resolve()
      .then(() => podClient.writeResource(cloneJson(fact)))
      .finally(() => pendingWrites.delete(write))
    pendingWrites.add(write)
  }

  async function flush() {
    const results = await Promise.all([...pendingWrites])
    return { ok: results.every((result) => result?.ok !== false), results }
  }

  function indexDecision(decision) {
    const decisions = decisionsBySchemaUri.get(decision.schemaUri) ?? []
    decisions.push(decision)
    decisionsBySchemaUri.set(decision.schemaUri, decisions)
    decisionsByProposalUri.set(decision.proposalUri, decision)
  }

  function artifactUri(collection) {
    return `${base}${collection}/${randomUUID()}.ttl`
  }

  function privateArtifactUri(collection) {
    return `${privateBase}${collection}/${randomUUID()}.ttl`
  }

  function inferSchemaForSample(sample) {
    if (sample.schemaUri) {
      const descriptor = registry.describe(sample.schemaUri)
      if (descriptor) {
        return {
          schemaUri: descriptor.uri,
          confidence: 0.9,
          reason: "The sample explicitly requested a known schema URI.",
        }
      }
    }

    const intent = [
      sample.competencyQuestion,
      JSON.stringify(sample.fieldSemantics),
      JSON.stringify(sample.exampleShape),
    ].join("\n")

    const [match] = registry.match({
      intent,
      context: {
        fieldSemantics: sample.fieldSemantics,
        exampleShape: sample.exampleShape,
      },
    })

    if (match) {
      return {
        schemaUri: match.descriptor.uri,
        confidence: match.confidence,
        reason: match.reason,
      }
    }

    const [candidate] = registry.search({ query: intent, limit: 1 })
    if (!candidate) return null

    return {
      schemaUri: candidate.uri,
      confidence: Math.min(0.8, candidate.score / 100),
      reason: "The sample text matched a known schema descriptor.",
    }
  }

  return {
    facts,
    privateFacts,
    schema: {
      search: searchSchema,
      describe: describeSchema,
    },
    proposal: {
      submit: submitProposal,
    },
    decision: {
      get: getDecision,
    },
    product: {
      createConversation: createProductConversation,
      appendResponse: appendProductResponse,
      read: readPrivateFact,
      readPersisted: readPersistedPrivateFact,
    },
    tasks: {
      listContracts: listXpodTaskContracts,
    },
    read: readFact,
    readPersisted: readPersistedFact,
    writePublicFact,
    writePrivateFact,
    flush,
  }
}

function inferActor(metadata = {}, fallback) {
  const actorWebId = metadata.actorWebId ?? metadata.webId ?? metadata.userWebId
  if (nonEmptyString(actorWebId)) {
    return {
      kind: "solid-webid",
      webId: actorWebId.trim(),
    }
  }

  const anonymousId = metadata.anonymousId ?? metadata.sessionId ?? metadata.clientSessionId
  if (nonEmptyString(anonymousId)) {
    return {
      kind: "anonymous",
      anonymousId: anonymousId.trim(),
    }
  }

  if (fallback) return cloneJson(fallback)

  return {
    kind: "anonymous",
    anonymousId: `anon_${randomUUID()}`,
  }
}

function sanitizeModelingSample(input) {
  if (!isRecord(input)) {
    return invalid("invalid_sample", "Modeling sample must be an object.")
  }

  if (hasAny(input, ["messages", "chatTranscript", "fullTranscript", "rawConversation"])) {
    return invalid("complete_chat_not_allowed", "Complete chat transcripts cannot be written to the public Consensus Pod.")
  }

  if (hasAny(input, ["rawPayload", "originalPayload"])) {
    return invalid("raw_payload_not_allowed", "Raw payloads cannot be written to the public Consensus Pod.")
  }

  const hasRawExcerpt = input.rawExcerpt !== undefined || input.rawText !== undefined || input.rawMessage !== undefined
  if (hasRawExcerpt && !input.consent) {
    return invalid("consent_required", "Raw excerpts require explicit consent.")
  }

  if (!nonEmptyString(input.provenance)) {
    return invalid("provenance_required", "Modeling samples must record provenance.")
  }

  if (!nonEmptyString(input.competencyQuestion)) {
    return invalid("competency_question_required", "Modeling samples need a sanitized competency question.")
  }

  if (!isRecord(input.fieldSemantics)) {
    return invalid("field_semantics_required", "Modeling samples need field semantics.")
  }

  if (!isRecord(input.exampleShape)) {
    return invalid("example_shape_required", "Modeling samples need a sanitized example shape.")
  }

  const sourceMessage = optionalUri(input.sourceMessage, "sourceMessage")
  if (!sourceMessage.ok) return sourceMessage

  const sourceThread = optionalUri(input.sourceThread, "sourceThread")
  if (!sourceThread.ok) return sourceThread

  if (!input.sourceMessage && !input.sourceThread && !input.sourceHash) {
    return invalid("source_required", "Use sourceMessage, sourceThread, or sourceHash to link the sample provenance.")
  }

  if (input.sourceHash !== undefined && !nonEmptyString(input.sourceHash)) {
    return invalid("source_hash_invalid", "sourceHash must be a non-empty string.")
  }

  if (containsDisallowedSecret(input.exampleShape)) {
    return invalid("raw_secret_not_allowed", "exampleShape must not include raw secret material.")
  }

  const sample = {
    competencyQuestion: input.competencyQuestion.trim(),
    fieldSemantics: cloneJson(input.fieldSemantics),
    exampleShape: cloneJson(input.exampleShape),
    provenance: input.provenance.trim(),
  }

  if (input.schemaUri !== undefined) sample.schemaUri = input.schemaUri
  if (input.expectedCardinality !== undefined) sample.expectedCardinality = input.expectedCardinality
  if (input.sourceMessage !== undefined) sample.sourceMessage = input.sourceMessage
  if (input.sourceThread !== undefined) sample.sourceThread = input.sourceThread
  if (input.sourceHash !== undefined) sample.sourceHash = input.sourceHash
  if (input.consent !== undefined) sample.consent = input.consent
  if (hasRawExcerpt) sample.rawExcerpt = input.rawExcerpt ?? input.rawText ?? input.rawMessage

  return { ok: true, sample }
}

function optionalUri(value, field) {
  if (value === undefined) return { ok: true }
  if (typeof value !== "string") return invalid("uri_required", `${field} must be a URI string.`)

  try {
    new URL(value)
    return { ok: true }
  } catch {
    return invalid("uri_required", `${field} must be a valid URI.`)
  }
}

function containsDisallowedSecret(value) {
  if (Array.isArray(value)) return value.some(containsDisallowedSecret)
  if (!isRecord(value)) return false

  return Object.entries(value).some(([key, child]) => {
    if (isSecretPayloadKey(key) && !isRedactedPlaceholder(child)) return true
    return containsDisallowedSecret(child)
  })
}

function isSecretPayloadKey(key) {
  return [
    "apiKey",
    "api_key",
    "token",
    "accessToken",
    "refreshToken",
    "password",
    "rawSecret",
    "secretValue",
    "authorization",
  ].includes(key)
}

function isRedactedPlaceholder(value) {
  if (value === null || value === undefined) return true
  if (typeof value !== "string") return false
  return ["", "<redacted>", "redacted", "***", "[redacted]"].includes(value.trim().toLowerCase())
}

function latestDecisionStatus(decisions) {
  return decisions.length ? decisions.at(-1).status : undefined
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0
}

function hasAny(object, keys) {
  return keys.some((key) => object[key] !== undefined)
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function cloneJsonCompatible(value) {
  if (value === undefined) return null
  if (typeof value === "string") return value
  return cloneJson(value)
}

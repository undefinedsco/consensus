import { createHash } from "node:crypto"
import { consensusTypes } from "./consensus-types.js"
import {
  defaultPrivatePodBase,
  defaultPublicPodBase,
  normalizePodBase,
} from "./xpod-task-contracts.js"

export function createConsensusTaskHandlers({
  consensusPod,
  publicPodBase = defaultPublicPodBase,
  privatePodBase = defaultPrivatePodBase,
  now = () => new Date().toISOString(),
} = {}) {
  const publicBase = normalizePodBase(publicPodBase)
  const privateBase = normalizePodBase(privatePodBase)
  const handlerByType = new Map([
    ["consensus.schema.collect-source", collectSchemaSource],
    ["consensus.schema.extract-terms", extractSchemaTerms],
    ["consensus.evidence.collect-usage", collectUsageEvidence],
    ["consensus.sample.induce-modeling", induceModelingSample],
    ["consensus.proposal.generate-descriptor", generateDescriptorProposal],
    ["consensus.jury.vote-descriptor", voteDescriptor],
    ["consensus.decision.aggregate", aggregateDecision],
    ["consensus.catalog.publish-verified", publishVerified],
  ])

  async function handle(task = {}) {
    const handler = handlerByType.get(task.type)
    if (!handler) {
      return invalid("unknown_task_type", `Unknown Consensus task type: ${task.type}`)
    }

    if (!consensusPod) {
      return invalid("consensus_pod_required", "Consensus task handlers require a Consensus Pod store.")
    }

    return handler(task.input ?? {}, task)
  }

  function list() {
    return [...handlerByType.keys()]
  }

  function collectSchemaSource(input) {
    if (!nonEmptyString(input.resourceUri) || !nonEmptyString(input.sourceUrl)) {
      return invalid("schema_source_input_required", "schema collection requires resourceUri and sourceUrl.")
    }

    const source = {
      uri: input.resourceUri,
      type: consensusTypes.SchemaSource,
      sourceUrl: input.sourceUrl,
      crawlPolicy: input.crawlPolicy ?? "public-schema-only",
      status: "collected",
      collectedAt: now(),
    }
    const evidence = {
      uri: publicFactUri("schema-evidence", `source-${hash(input.sourceUrl)}`),
      type: consensusTypes.SchemaEvidence,
      sourceUri: source.uri,
      evidenceKind: "schema-source",
      provenance: input.sourceUrl,
      createdAt: source.collectedAt,
    }

    consensusPod.writePublicFact(source)
    consensusPod.writePublicFact(evidence)
    return completed([source.uri, evidence.uri], { source, evidence })
  }

  function extractSchemaTerms(input) {
    const sourceUri = input.sourceUri ?? input.resourceUri
    if (!nonEmptyString(sourceUri)) {
      return invalid("schema_source_uri_required", "schema term extraction requires sourceUri or resourceUri.")
    }

    const sourceResult = consensusPod.read(sourceUri)
    if (!sourceResult.ok) return sourceResult

    const source = sourceResult.fact
    const term = {
      uri: publicFactUri("schema-terms", `term-${hash(source.sourceUrl ?? source.uri)}`),
      type: consensusTypes.SchemaTerm,
      sourceUri: source.uri,
      termUri: input.termUri ?? source.termUri ?? source.sourceUrl,
      label: input.label ?? "Imported schema source",
      extractedAt: now(),
    }
    const evidence = {
      uri: publicFactUri("schema-evidence", `term-${hash(term.termUri ?? term.uri)}`),
      type: consensusTypes.SchemaEvidence,
      sourceUri: source.uri,
      termUri: term.termUri,
      evidenceKind: "schema-term",
      provenance: source.uri,
      createdAt: term.extractedAt,
    }

    consensusPod.writePublicFact(term)
    consensusPod.writePublicFact(evidence)
    return completed([term.uri, evidence.uri], { term, evidence })
  }

  function collectUsageEvidence(input) {
    if (!nonEmptyString(input.schemaUri) || !nonEmptyString(input.evidenceSourceUri)) {
      return invalid("usage_evidence_input_required", "usage evidence collection requires schemaUri and evidenceSourceUri.")
    }

    const evidence = {
      uri: publicFactUri("schema-evidence", `usage-${hash(`${input.schemaUri}:${input.evidenceSourceUri}`)}`),
      type: consensusTypes.SchemaEvidence,
      schemaUri: input.schemaUri,
      sourceUri: input.evidenceSourceUri,
      evidenceKind: "usage",
      provenance: input.evidenceSourceUri,
      createdAt: now(),
    }
    consensusPod.writePublicFact(evidence)
    return completed([evidence.uri], { evidence })
  }

  function induceModelingSample(input) {
    if (!nonEmptyString(input.conversationUri)) {
      return invalid("conversation_uri_required", "modeling sample induction requires conversationUri.")
    }

    const conversationResult = consensusPod.product.read(input.conversationUri)
    if (!conversationResult.ok) return conversationResult

    const responseResult = input.responseUri ? consensusPod.product.read(input.responseUri) : undefined
    if (responseResult && !responseResult.ok) return responseResult

    const response = responseResult?.fact
    const sample = {
      competencyQuestion: input.competencyQuestion ?? deriveCompetencyQuestion(response),
      fieldSemantics: input.fieldSemantics ?? deriveFieldSemantics(response),
      exampleShape: input.exampleShape ?? deriveExampleShape(response),
      sourceMessage: input.sourceMessage,
      sourceThread: input.sourceThread,
      sourceHash: input.sourceHash ?? `sha256:${hash(JSON.stringify({
        conversationUri: input.conversationUri,
        responseUri: input.responseUri,
      }))}`,
      provenance: input.provenance ?? "xpod induced sanitized modeling sample",
      schemaUri: input.schemaUri ?? deriveSchemaUri(response),
    }

    const submitted = consensusPod.proposal.submit({ sample })
    if (!submitted.ok) return submitted

    return completed([
      submitted.sample.uri,
      submitted.evidence.uri,
      submitted.proposal.uri,
      submitted.decision.uri,
    ], submitted)
  }

  function generateDescriptorProposal(input) {
    if (!nonEmptyString(input.sampleUri)) {
      return invalid("sample_uri_required", "descriptor proposal generation requires sampleUri.")
    }

    const sampleResult = consensusPod.read(input.sampleUri)
    if (!sampleResult.ok) return sampleResult

    const submitted = consensusPod.proposal.submit({ sample: sampleResult.fact })
    if (!submitted.ok) return submitted
    return completed([submitted.proposal.uri], submitted)
  }

  function voteDescriptor(input) {
    if (!nonEmptyString(input.proposalUri)) {
      return invalid("proposal_uri_required", "descriptor voting requires proposalUri.")
    }

    const proposalResult = consensusPod.read(input.proposalUri)
    if (!proposalResult.ok) return proposalResult

    const proposal = proposalResult.fact
    const vote = {
      uri: publicFactUri("jury-votes", `vote-${hash(input.proposalUri)}`),
      type: consensusTypes.JuryVote,
      proposalUri: proposal.uri,
      schemaUri: proposal.schemaUri,
      vote: input.vote ?? "accept",
      confidence: input.confidence ?? 0.8,
      rationale: input.rationale ?? "MVP handler accepted descriptor proposal.",
      votedAt: now(),
    }
    consensusPod.writePublicFact(vote)
    return completed([vote.uri], { vote })
  }

  function aggregateDecision(input) {
    if (!nonEmptyString(input.proposalUri)) {
      return invalid("proposal_uri_required", "decision aggregation requires proposalUri.")
    }

    const proposalResult = consensusPod.read(input.proposalUri)
    if (!proposalResult.ok) return proposalResult

    const proposal = proposalResult.fact
    const decision = {
      uri: publicFactUri("consensus-decisions", `decision-${hash(input.proposalUri)}`),
      type: consensusTypes.ConsensusDecision,
      schemaUri: proposal.schemaUri,
      proposalUri: proposal.uri,
      votes: input.voteUris ?? [],
      evidence: proposal.evidence ?? [],
      status: input.status ?? "verified-community",
      decidedAt: now(),
    }
    consensusPod.writePublicFact(decision)
    return completed([decision.uri], { decision })
  }

  function publishVerified(input) {
    if (!nonEmptyString(input.decisionUri)) {
      return invalid("decision_uri_required", "catalog publishing requires decisionUri.")
    }

    const decisionResult = consensusPod.read(input.decisionUri)
    if (!decisionResult.ok) return decisionResult

    const decision = decisionResult.fact
    const promotion = {
      uri: publicFactUri("promotion-records", `promotion-${hash(input.decisionUri)}`),
      type: consensusTypes.PromotionRecord,
      decisionUri: decision.uri,
      schemaUri: decision.schemaUri,
      status: "published",
      publishedAt: now(),
    }
    consensusPod.writePublicFact(promotion)
    return completed([promotion.uri], { promotion })
  }

  function publicFactUri(collection, slug) {
    return `${publicBase}${collection}/${slug}.ttl`
  }

  return {
    handle,
    list,
  }
}

function deriveCompetencyQuestion(response) {
  const schemaUri = deriveSchemaUri(response)
  if (schemaUri) {
    return `Which schema should store ${schemaUri}?`
  }
  return "Which shared schema should be used for this storage intent?"
}

function deriveSchemaUri(response) {
  if (response?.result?.schemaUri) return response.result.schemaUri
  return response?.result?.candidates?.[0]?.schemaUri
}

function deriveFieldSemantics(response) {
  if (response?.result?.fieldMapping && typeof response.result.fieldMapping === "object") {
    return response.result.fieldMapping
  }
  return {
    resource: "storage intent",
  }
}

function deriveExampleShape(response) {
  const mapping = response?.result?.fieldMapping
  if (mapping && typeof mapping === "object") {
    return redactSecrets(mapping)
  }
  return {
    value: "<redacted>",
  }
}

function redactSecrets(value) {
  if (Array.isArray(value)) return value.map(redactSecrets)
  if (!value || typeof value !== "object") return value

  return Object.fromEntries(Object.entries(value).map(([key, child]) => {
    if (isSecretKey(key)) return [key, "<redacted>"]
    return [key, redactSecrets(child)]
  }))
}

function isSecretKey(key) {
  return ["token", "apiKey", "api_key", "password", "secret", "rawSecret"].includes(key)
}

function completed(outputUris, data) {
  return {
    ok: true,
    status: "completed",
    outputUris,
    ...data,
  }
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 16)
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0
}

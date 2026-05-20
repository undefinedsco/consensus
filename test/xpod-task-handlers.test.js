import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusPodStore } from "../src/consensus-pod-store.js"
import { credentialSchemaUri } from "../src/descriptors.js"
import { createModelingEngine } from "../src/modeling-engine.js"
import { createConsensusTaskHandlers } from "../src/xpod-task-handlers.js"

test("handles schema source collection and writes public Consensus Pod facts", async () => {
  const consensusPod = createConsensusPodStore()
  const handlers = createConsensusTaskHandlers({ consensusPod })

  const result = await handlers.handle({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.status, "completed")
  assert.deepEqual(result.outputUris, [
    "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
    result.evidence.uri,
  ])

  const source = consensusPod.read("https://consensus.xpod.dev/public/schema-sources/solid.ttl")
  assert.equal(source.ok, true)
  assert.equal(source.fact.type, "https://vocab.xpod.dev/consensus#SchemaSource")
  assert.equal(source.fact.sourceUrl, "https://www.w3.org/ns/solid/terms")

  const evidence = consensusPod.read(result.evidence.uri)
  assert.equal(evidence.ok, true)
  assert.equal(evidence.fact.type, "https://vocab.xpod.dev/consensus#SchemaEvidence")
  assert.equal(evidence.fact.sourceUri, source.fact.uri)
})

test("extracts schema terms from collected public sources", async () => {
  const consensusPod = createConsensusPodStore()
  const handlers = createConsensusTaskHandlers({ consensusPod })
  await handlers.handle({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })

  const result = await handlers.handle({
    type: "consensus.schema.extract-terms",
    input: {
      sourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      termUri: "https://www.w3.org/ns/solid/terms#oidcIssuer",
      label: "OIDC issuer",
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.term.type, "https://vocab.xpod.dev/consensus#SchemaTerm")
  assert.equal(result.term.termUri, "https://www.w3.org/ns/solid/terms#oidcIssuer")
  assert.equal(consensusPod.read(result.term.uri).ok, true)
  assert.equal(consensusPod.read(result.evidence.uri).ok, true)
})

test("induces sanitized modeling samples from private Consensus conversations", async () => {
  const consensusPod = createConsensusPodStore()
  const handlers = createConsensusTaskHandlers({ consensusPod })
  const conversation = consensusPod.product.createConversation({
    id: "conv_test",
    metadata: {
      anonymousId: "anon-handler",
    },
  })
  const resolved = createModelingEngine().resolve({
    conversation,
    input: JSON.stringify({ token_type: "tunnel-token" }),
  })
  const response = consensusPod.product.appendResponse({
    conversation,
    responseId: "resp_test",
    input: "real secret token should stay private",
    result: resolved,
    metadata: {
      anonymousId: "anon-handler",
    },
  })

  const result = await handlers.handle({
    type: "consensus.sample.induce-modeling",
    input: {
      conversationUri: conversation.uri,
      responseUri: response.uri,
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.sample.type, "https://vocab.xpod.dev/consensus#ModelingSample")
  assert.equal(result.sample.schemaUri, credentialSchemaUri)
  assert.equal(result.sample.sourceHash.startsWith("sha256:"), true)
  assert.equal("rawConversation" in result.sample, false)
  assert.equal("messages" in result.sample, false)
  assert.equal(JSON.stringify(result.sample).includes("real secret token"), false)

  const persistedSample = consensusPod.read(result.sample.uri)
  assert.equal(persistedSample.ok, true)
  assert.equal(persistedSample.fact.type, "https://vocab.xpod.dev/consensus#ModelingSample")
})

test("runs proposal vote decision and publish handlers through URI resources", async () => {
  const consensusPod = createConsensusPodStore()
  const handlers = createConsensusTaskHandlers({ consensusPod })
  const sampleSubmission = consensusPod.proposal.submit({
    sample: {
      competencyQuestion: "How should a Cloudflare tunnel token be stored?",
      fieldSemantics: {
        service: "runtime domain",
        providerId: "credential provider",
        secretType: "provider-specific credential kind",
      },
      exampleShape: {
        service: "infra",
        providerId: "cloudflare",
        secretType: "tunnel-token",
        token: "<redacted>",
      },
      sourceHash: "sha256:handler-proposal-flow",
      provenance: "handler test",
    },
  })

  assert.equal(sampleSubmission.ok, true)

  const vote = await handlers.handle({
    type: "consensus.jury.vote-descriptor",
    input: {
      proposalUri: sampleSubmission.proposal.uri,
    },
  })
  assert.equal(vote.ok, true)
  assert.equal(vote.vote.proposalUri, sampleSubmission.proposal.uri)

  const decision = await handlers.handle({
    type: "consensus.decision.aggregate",
    input: {
      proposalUri: sampleSubmission.proposal.uri,
      voteUris: [vote.vote.uri],
    },
  })
  assert.equal(decision.ok, true)
  assert.equal(decision.decision.schemaUri, credentialSchemaUri)

  const published = await handlers.handle({
    type: "consensus.catalog.publish-verified",
    input: {
      decisionUri: decision.decision.uri,
    },
  })
  assert.equal(published.ok, true)
  assert.equal(published.promotion.decisionUri, decision.decision.uri)
  assert.equal(consensusPod.read(published.promotion.uri).ok, true)
})

test("rejects unknown handlers and handlers without a Consensus Pod store", async () => {
  const handlers = createConsensusTaskHandlers({ consensusPod: createConsensusPodStore() })
  const unknown = await handlers.handle({
    type: "consensus.unknown",
    input: {},
  })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, "unknown_task_type")

  const missingStore = createConsensusTaskHandlers()
  const result = await missingStore.handle({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })
  assert.equal(result.ok, false)
  assert.equal(result.error.code, "consensus_pod_required")
})

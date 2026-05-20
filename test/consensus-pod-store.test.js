import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusApp } from "../src/responses-app.js"
import { createConsensusPodStore } from "../src/consensus-pod-store.js"
import { createPublicConsensusStore } from "../src/public-consensus-store.js"
import { credentialSchemaUri } from "../src/descriptors.js"

test("exposes schema search and describe as product capabilities", async () => {
  const app = createConsensusApp()

  const search = app.schema.search({ query: "cloudflare tunnel token" })
  assert.equal(search.ok, true)
  assert.equal(search.candidate_schemas[0].schemaUri, credentialSchemaUri)

  const description = app.schema.describe({ uri: credentialSchemaUri })
  assert.equal(description.ok, true)
  assert.equal(description.schemaUri, credentialSchemaUri)
  assert.equal(description.descriptor.storage.base, "/settings/credentials.ttl")
})

test("keeps legacy publicConsensus store import compatible while using consensusPod naming", () => {
  const consensusPod = createConsensusPodStore()
  const legacyStore = createPublicConsensusStore()
  const app = createConsensusApp({ publicConsensus: legacyStore })

  assert.equal(consensusPod.schema.describe({ uri: credentialSchemaUri }).ok, true)
  assert.equal(legacyStore.schema.describe({ uri: credentialSchemaUri }).ok, true)
  assert.equal(app.consensusPod, legacyStore)
  assert.equal(app.publicConsensus, legacyStore)
})

test("submits sanitized modeling samples and publishes a verified community decision", async () => {
  const app = createConsensusApp()
  const submitted = app.proposal.submit({
    sample: cloudflareTunnelSample(),
  })

  assert.equal(submitted.ok, true)
  assert.equal(submitted.sample.type, "https://vocab.xpod.dev/consensus#ModelingSample")
  assert.equal(submitted.sample.sourceThread, "https://pod.example/threads/thread-1")
  assert.equal(submitted.evidence.schemaUri, credentialSchemaUri)
  assert.equal(submitted.proposal.schemaUri, credentialSchemaUri)
  assert.equal(submitted.votes[0].proposalUri, submitted.proposal.uri)
  assert.equal(submitted.decision.schemaUri, credentialSchemaUri)
  assert.equal(submitted.decision.proposalUri, submitted.proposal.uri)
  assert.equal(submitted.decision.status, "verified-community")

  const byProposal = app.decision.get({ proposalUri: submitted.proposal.uri })
  assert.equal(byProposal.ok, true)
  assert.deepEqual(byProposal.decision, submitted.decision)

  const bySchema = app.decision.get({ uri: credentialSchemaUri })
  assert.equal(bySchema.ok, true)
  assert.deepEqual(bySchema.decision, submitted.decision)

  for (const artifact of [
    submitted.sample,
    submitted.evidence,
    submitted.proposal,
    submitted.votes[0],
    submitted.decision,
  ]) {
    assertNoPublicIdRelationFields(artifact)
  }
})

test("stores anonymous product conversations in the private Consensus Pod", async () => {
  const app = createConsensusApp()
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      product: "consensus",
      locale: "zh-CN",
    },
  })

  assert.equal(conversation.object, "conversation")
  assert.equal(conversation.storage_scope, "consensus-pod-private")
  assert.equal(conversation.visibility, "private")
  assert.equal(conversation.actor.kind, "anonymous")
  assert.match(conversation.actor.anonymousId, /^anon_/)
  assert.match(conversation.uri, /^https:\/\/consensus\.xpod\.dev\/private\/conversations\//)

  const persisted = app.consensusPod.product.read(conversation.uri)
  assert.equal(persisted.ok, true)
  assert.equal(persisted.fact.storageScope, "consensus-pod-private")
  assert.equal(persisted.fact.actor.kind, "anonymous")
})

test("stores authenticated Consensus conversations in the Consensus Pod with actor metadata", async () => {
  const app = createConsensusApp()
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      actorWebId: "https://alice.example/profile#me",
      product: "consensus",
    },
  })

  assert.equal(conversation.storage_scope, "consensus-pod-private")
  assert.equal(conversation.actor.kind, "solid-webid")
  assert.equal(conversation.actor.webId, "https://alice.example/profile#me")
  assert.match(conversation.uri, /^https:\/\/consensus\.xpod\.dev\/private\/conversations\//)

  const persisted = app.consensusPod.product.read(conversation.uri)
  assert.equal(persisted.ok, true)
  assert.equal(persisted.fact.actor.webId, "https://alice.example/profile#me")
})

test("persists response items as private Consensus Pod resources", async () => {
  const app = createConsensusApp()
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      anonymousId: "browser-session-1",
    },
  })

  const response = await post(app, "/v1/responses", {
    conversation: conversation.id,
    input: "我要保存这个 Cloudflare token",
  })

  const updated = await get(app, `/v1/conversations/${conversation.id}`)
  assert.equal(updated.items.length, 1)
  assert.match(updated.items[0].uri, /^https:\/\/consensus\.xpod\.dev\/private\/responses\//)

  const persistedConversation = app.consensusPod.product.read(conversation.uri)
  assert.equal(persistedConversation.ok, true)
  assert.equal(persistedConversation.fact.items.length, 1)

  const persistedResponse = app.consensusPod.product.read(updated.items[0].uri)
  assert.equal(persistedResponse.ok, true)
  assert.equal(persistedResponse.fact.responseId, response.id)
  assert.equal(persistedResponse.fact.conversation, conversation.uri)
  assert.equal(persistedResponse.fact.actor.kind, "anonymous")
  assert.equal(persistedResponse.fact.actor.anonymousId, "browser-session-1")
})

test("creates an anonymous Consensus Pod conversation when responses omit conversation", async () => {
  const app = createConsensusApp()
  const response = await post(app, "/v1/responses", {
    input: "我要保存这个 Cloudflare token",
    metadata: {
      anonymousId: "anon-direct-response",
    },
  })

  assert.equal(response.status, "completed")
  assert.equal(response.conversation.id.startsWith("conv_"), true)

  const conversation = await get(app, `/v1/conversations/${response.conversation.id}`)
  assert.equal(conversation.storage_scope, "consensus-pod-private")
  assert.equal(conversation.actor.kind, "anonymous")
  assert.equal(conversation.actor.anonymousId, "anon-direct-response")
  assert.equal(conversation.items.length, 1)
})

test("exposes xpod 0.3 collection and induction task contracts", async () => {
  const app = createConsensusApp()

  const all = app.consensusPod.tasks.listContracts()
  assert.equal(all.ok, true)

  const taskTypes = all.taskContracts.map((contract) => contract.taskType)
  assert.deepEqual(taskTypes, [
    "consensus.schema.collect-source",
    "consensus.schema.extract-terms",
    "consensus.evidence.collect-usage",
    "consensus.sample.induce-modeling",
    "consensus.proposal.generate-descriptor",
    "consensus.jury.vote-descriptor",
    "consensus.decision.aggregate",
    "consensus.catalog.publish-verified",
  ])

  assert.equal(all.taskContracts.every((contract) => contract.runner === "xpod-0.3"), true)
  assert.equal(all.taskContracts.every((contract) => contract.target === "https://consensus.xpod.dev/public/"), true)

  const collection = await get(app, "/v1/xpod/task-contracts?family=collection")
  assert.equal(collection.taskContracts.length, 3)
  assert.equal(collection.taskContracts.every((contract) => contract.family === "collection"), true)

  const induction = await get(app, "/v1/xpod/task-contracts?family=induction")
  assert.equal(induction.taskContracts.length, 5)
  assert.equal(induction.taskContracts.every((contract) => contract.family === "induction"), true)
})

test("submits resolved response induction to xpod without blocking anonymous private storage", async () => {
  const submissions = []
  const app = createConsensusApp({
    xpodTaskAdapter: {
      async submit(payload) {
        submissions.push(payload)
        return {
          ok: true,
          payload,
          submitted: {
            taskUri: "https://consensus.xpod.dev/private/tasks/induce-1.ttl",
            runUri: "https://consensus.xpod.dev/private/runs/induce-1.ttl#run",
          },
        }
      },
    },
  })
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      anonymousId: "anon-xpod-product-flow",
    },
  })

  const clarification = await post(app, "/v1/responses", {
    conversation: conversation.id,
    input: "我要保存这个 Cloudflare token",
    metadata: {
      anonymousId: "anon-xpod-product-flow",
    },
  })
  assert.equal(clarification.metadata.xpodTask, undefined)
  assert.equal(submissions.length, 0)

  const resolved = await post(app, "/v1/responses", {
    conversation: conversation.id,
    input: JSON.stringify({ token_type: "tunnel-token" }),
    metadata: {
      anonymousId: "anon-xpod-product-flow",
    },
  })

  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].type, "consensus.sample.induce-modeling")
  assert.deepEqual(submissions[0].input, {
    conversationUri: conversation.uri,
    responseUri: app.conversations.get(conversation.id).items[1].uri,
    policy: "sanitize-before-publication",
  })
  assert.equal(submissions[0].metadata.actor.kind, "anonymous")
  assert.equal(submissions[0].metadata.actor.anonymousId, "anon-xpod-product-flow")
  assert.equal(JSON.stringify(submissions[0]).includes("Cloudflare token"), false)
  assert.deepEqual(resolved.metadata.xpodTask, {
    ok: true,
    type: "consensus.sample.induce-modeling",
    taskUri: "https://consensus.xpod.dev/private/tasks/induce-1.ttl",
    runUri: "https://consensus.xpod.dev/private/runs/induce-1.ttl#run",
  })

  const persistedConversation = app.consensusPod.product.read(conversation.uri)
  assert.equal(persistedConversation.ok, true)
  assert.equal(persistedConversation.fact.items.length, 2)
})

test("submits collection tasks through the product xpod task route", async () => {
  const submissions = []
  const app = createConsensusApp({
    xpodTaskAdapter: {
      async submit(payload) {
        submissions.push(payload)
        return {
          ok: true,
          payload,
          submitted: {
            taskUri: "https://consensus.xpod.dev/private/tasks/collect-1.ttl",
          },
        }
      },
    },
  })

  const result = await post(app, "/v1/xpod/tasks", {
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })

  assert.equal(result.ok, true)
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].type, "consensus.schema.collect-source")
  assert.equal(result.submitted.taskUri, "https://consensus.xpod.dev/private/tasks/collect-1.ttl")
})

test("can require xpod task submission for resolved product responses", async () => {
  const app = createConsensusApp({ requireXpodTasks: true })
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      activeRuntime: "cloudflared",
    },
  })

  await assert.rejects(
    app.handle(new Request("http://consensus.test/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversation: conversation.id,
        input: JSON.stringify({ token_type: "tunnel-token" }),
      }),
    })),
    /require xpod task submission/,
  )
})

test("rejects raw public samples without explicit consent and provenance", () => {
  const app = createConsensusApp()

  const rawWithoutConsent = app.proposal.submit({
    ...cloudflareTunnelSample(),
    rawExcerpt: "user said to store token abc123",
  })
  assert.equal(rawWithoutConsent.ok, false)
  assert.equal(rawWithoutConsent.error.code, "consent_required")

  const missingProvenance = app.proposal.submit({
    ...cloudflareTunnelSample(),
    provenance: "",
  })
  assert.equal(missingProvenance.ok, false)
  assert.equal(missingProvenance.error.code, "provenance_required")

  const completeChat = app.proposal.submit({
    ...cloudflareTunnelSample(),
    messages: [{ role: "user", content: "full chat copy" }],
  })
  assert.equal(completeChat.ok, false)
  assert.equal(completeChat.error.code, "complete_chat_not_allowed")

  const rawSecret = app.proposal.submit({
    ...cloudflareTunnelSample(),
    exampleShape: {
      service: "infra",
      providerId: "cloudflare",
      secretType: "tunnel-token",
      token: "cf-real-secret",
    },
  })
  assert.equal(rawSecret.ok, false)
  assert.equal(rawSecret.error.code, "raw_secret_not_allowed")
})

test("serves product capability routes over HTTP", async () => {
  const app = createConsensusApp()

  const search = await post(app, "/v1/schema/search", { query: "credential cloudflare" })
  assert.equal(search.ok, true)
  assert.equal(search.candidate_schemas[0].schemaUri, credentialSchemaUri)

  const description = await get(app, `/v1/schema/describe?uri=${encodeURIComponent(credentialSchemaUri)}`)
  assert.equal(description.ok, true)
  assert.equal(description.schemaUri, credentialSchemaUri)

  const submitted = await post(app, "/v1/proposals", {
    sample: cloudflareTunnelSample(),
  })
  assert.equal(submitted.ok, true)
  assert.equal(submitted.decision.status, "verified-community")

  const decision = await get(app, `/v1/decisions?proposalUri=${encodeURIComponent(submitted.proposal.uri)}`)
  assert.equal(decision.ok, true)
  assert.equal(decision.decision.schemaUri, credentialSchemaUri)
  assert.equal(decision.decision.proposalUri, submitted.proposal.uri)
})

function cloudflareTunnelSample() {
  return {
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
    sourceThread: "https://pod.example/threads/thread-1",
    sourceHash: "sha256:cloudflare-tunnel-token-shape",
    provenance: "user-submitted sanitized sample",
  }
}

async function post(app, path, body) {
  const response = await app.handle(new Request(`http://consensus.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))

  assert.equal(response.status, 200)
  return response.json()
}

async function get(app, path) {
  const response = await app.handle(new Request(`http://consensus.test${path}`))
  assert.equal(response.status, 200)
  return response.json()
}

function assertNoPublicIdRelationFields(value) {
  const forbidden = ["modelId", "descriptorId", "proposalId"]
  const seen = new Set()
  visit(value)

  function visit(current) {
    if (!current || typeof current !== "object" || seen.has(current)) return
    seen.add(current)

    for (const [key, child] of Object.entries(current)) {
      assert.equal(forbidden.includes(key), false, `unexpected public relation field: ${key}`)
      visit(child)
    }
  }
}

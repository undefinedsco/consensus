import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusPodClient, fromJsonLd, toJsonLd } from "../src/consensus-pod-client.js"
import { createConsensusPodStore } from "../src/consensus-pod-store.js"

test("serializes Consensus resources as JSON-LD documents with URI identity", () => {
  const jsonLd = toJsonLd({
    uri: "https://consensus.xpod.dev/public/schema-evidence/e1.ttl",
    type: "https://vocab.xpod.dev/consensus#SchemaEvidence",
    schemaUri: "https://vocab.xpod.dev/credential#Credential",
    evidence: ["https://consensus.xpod.dev/public/schema-evidence/source.ttl"],
  })

  assert.equal(jsonLd["@id"], "https://consensus.xpod.dev/public/schema-evidence/e1.ttl")
  assert.equal(jsonLd["@type"], "https://vocab.xpod.dev/consensus#SchemaEvidence")
  assert.equal(jsonLd.schemaUri, "https://vocab.xpod.dev/credential#Credential")
  assert.equal(jsonLd.uri, undefined)
  assert.equal(jsonLd.type, undefined)

  const resource = fromJsonLd(jsonLd)
  assert.equal(resource.uri, "https://consensus.xpod.dev/public/schema-evidence/e1.ttl")
  assert.equal(resource.type, "https://vocab.xpod.dev/consensus#SchemaEvidence")
  assert.equal(resource.schemaUri, "https://vocab.xpod.dev/credential#Credential")
})

test("writes and reads Consensus Pod resources through fetch", async () => {
  const calls = []
  const documents = new Map()
  const client = createConsensusPodClient({
    async fetch(uri, init) {
      calls.push({ uri, init })
      if (init.method === "PUT") {
        documents.set(uri, init.body)
        return jsonResponse({ ok: true })
      }
      if (init.method === "GET") {
        const body = documents.get(uri)
        return jsonResponse(JSON.parse(body), { status: body ? 200 : 404 })
      }
      return jsonResponse({ ok: false }, { status: 405 })
    },
  })

  const write = await client.writeResource({
    uri: "https://consensus.xpod.dev/private/conversations/conv.ttl",
    type: "https://vocab.xpod.dev/consensus#Conversation",
    storageScope: "consensus-pod-private",
  })
  assert.equal(write.ok, true)

  const read = await client.readResource("https://consensus.xpod.dev/private/conversations/conv.ttl")
  assert.equal(read.ok, true)
  assert.equal(read.resource.uri, "https://consensus.xpod.dev/private/conversations/conv.ttl")
  assert.equal(read.resource.type, "https://vocab.xpod.dev/consensus#Conversation")
  assert.equal(calls[0].init.method, "PUT")
  assert.equal(calls[0].init.headers["content-type"], "application/ld+json; charset=utf-8")
  assert.equal(calls[1].init.method, "GET")
})

test("persists anonymous private conversations and public facts through injected Pod client", async () => {
  const writes = []
  const client = createConsensusPodClient({
    async fetch(uri, init) {
      if (init.method === "PUT") {
        writes.push({ uri, body: JSON.parse(init.body) })
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ ok: false }, { status: 404 })
    },
  })
  const consensusPod = createConsensusPodStore({ podClient: client })

  const conversation = consensusPod.product.createConversation({
    id: "conv_persisted",
    metadata: {
      anonymousId: "anon-persisted",
    },
  })
  const evidence = consensusPod.writePublicFact({
    uri: "https://consensus.xpod.dev/public/schema-evidence/e1.ttl",
    type: "https://vocab.xpod.dev/consensus#SchemaEvidence",
    schemaUri: "https://vocab.xpod.dev/credential#Credential",
    provenance: "test",
  })

  assert.equal(evidence.ok, true)
  const flushed = await consensusPod.flush()
  assert.equal(flushed.ok, true)
  assert.equal(writes.length, 2)

  const privateWrite = writes.find((write) => write.uri === conversation.uri)
  assert.equal(privateWrite.body["@id"], conversation.uri)
  assert.equal(privateWrite.body["@type"], "https://vocab.xpod.dev/consensus#Conversation")
  assert.equal(privateWrite.body.actor.anonymousId, "anon-persisted")

  const publicWrite = writes.find((write) => write.uri === evidence.fact.uri)
  assert.equal(publicWrite.body["@id"], evidence.fact.uri)
  assert.equal(publicWrite.body["@type"], "https://vocab.xpod.dev/consensus#SchemaEvidence")
  assert.equal(publicWrite.body.schemaUri, "https://vocab.xpod.dev/credential#Credential")
})

test("persists updated conversation items when appending private responses", async () => {
  const writes = []
  const client = createConsensusPodClient({
    async fetch(uri, init) {
      if (init.method === "PUT") {
        writes.push({ uri, body: JSON.parse(init.body) })
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ ok: false }, { status: 404 })
    },
  })
  const consensusPod = createConsensusPodStore({ podClient: client })
  const conversation = consensusPod.product.createConversation({
    id: "conv_items",
    metadata: {
      anonymousId: "anon-items",
    },
  })
  const response = consensusPod.product.appendResponse({
    conversation,
    responseId: "resp_items",
    input: "private text",
    result: { status: "resolved" },
  })

  const flushed = await consensusPod.flush()
  assert.equal(flushed.ok, true)

  const conversationWrites = writes.filter((write) => write.uri === conversation.uri)
  assert.equal(conversationWrites.length, 2)
  assert.deepEqual(conversationWrites.at(-1).body.items, [response.uri])

  const responseWrite = writes.find((write) => write.uri === response.uri)
  assert.equal(responseWrite.body.conversation, conversation.uri)
})

function jsonResponse(body, { status = 200 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
    },
  })
}

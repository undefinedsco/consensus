import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusApp } from "../src/responses-app.js"
import { credentialSchemaUri } from "../src/descriptors.js"
import { createPodSchemaTool } from "../src/tools/pod-schema.js"
import { createPodStorageTool } from "../src/tools/pod-storage.js"

test("runs one Consensus modeling round from clarification to credential storage plan", async () => {
  const app = createConsensusApp()
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      product: "linx",
      purpose: "pod-storage",
      activeRuntime: "cloudflared",
      locale: "zh-CN",
    },
  })

  assert.equal(conversation.object, "conversation")

  const clarification = parseResult(await post(app, "/v1/responses", {
    model: "consensus-modeling",
    conversation: conversation.id,
    input: "我要保存这个 Cloudflare token",
    metadata: {
      product: "linx",
      purpose: "pod-storage",
      activeRuntime: "cloudflared",
    },
  }))

  assert.equal(clarification.status, "needs_clarification")
  assert.equal(clarification.questions[0].id, "token_type")

  const resolved = parseResult(await post(app, "/v1/responses", {
    model: "consensus-modeling",
    conversation: conversation.id,
    input: JSON.stringify({ token_type: "tunnel-token" }),
  }))

  assert.deepEqual(resolved, {
    status: "resolved",
    schemaUri: credentialSchemaUri,
    fieldMapping: {
      service: "infra",
      providerId: "cloudflare",
      secretType: "tunnel-token",
      label: "Cloudflare Tunnel Token",
      status: "active",
    },
    confidence: 0.96,
    evidence: [
      "Built-in credential descriptor matched Cloudflare secret storage intent.",
    ],
  })

  const podSchema = createPodSchemaTool()
  const descriptorResult = podSchema.describe({ uri: resolved.schemaUri })
  assert.equal(descriptorResult.ok, true)
  assert.equal(descriptorResult.descriptor.storage.base, "/settings/credentials.ttl")

  const searchResult = podSchema.search({ query: "cloudflare tunnel token" })
  assert.equal(searchResult.ok, true)
  assert.equal(searchResult.candidates[0].uri, credentialSchemaUri)

  const podStorage = createPodStorageTool()
  const validation = podStorage.validate({
    schemaUri: resolved.schemaUri,
    operation: "upsert",
    match: {
      service: resolved.fieldMapping.service,
      providerId: resolved.fieldMapping.providerId,
      secretType: resolved.fieldMapping.secretType,
    },
    set: {
      label: resolved.fieldMapping.label,
      status: resolved.fieldMapping.status,
    },
  })

  assert.equal(validation.ok, true)
  assert.equal(validation.plan.resourceUri, "/settings/credentials.ttl#infra-cloudflare-tunnel-token")

  const committed = podStorage.commit({ planId: validation.plan.id })
  assert.equal(committed.ok, true)
  assert.equal(committed.resource.schemaUri, credentialSchemaUri)
  assert.equal(committed.resource.providerId, "cloudflare")
  assert.equal(committed.resource.secretType, "tunnel-token")
})

async function post(app, path, body) {
  const response = await app.handle(new Request(`http://consensus.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))

  assert.equal(response.status, 200)
  return response.json()
}

function parseResult(response) {
  const text = response.output[0].content[0].text
  return JSON.parse(text)
}

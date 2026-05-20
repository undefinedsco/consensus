import { createConsensusApp } from "../src/responses-app.js"
import { createPodStorageTool } from "../src/tools/pod-storage.js"

const app = createConsensusApp()
const storage = createPodStorageTool()

const conversation = await post("/v1/conversations", {
  metadata: {
    product: "linx",
    purpose: "pod-storage",
    activeRuntime: "cloudflared",
    locale: "zh-CN",
  },
})

const first = parseResult(await post("/v1/responses", {
  model: "consensus-modeling",
  conversation: conversation.id,
  input: "我要保存这个 Cloudflare token",
}))

const second = parseResult(await post("/v1/responses", {
  model: "consensus-modeling",
  conversation: conversation.id,
  input: JSON.stringify({ token_type: "tunnel-token" }),
}))

const validation = storage.validate({
  schemaUri: second.schemaUri,
  operation: "upsert",
  match: {
    service: second.fieldMapping.service,
    providerId: second.fieldMapping.providerId,
    secretType: second.fieldMapping.secretType,
  },
  set: {
    label: second.fieldMapping.label,
    status: second.fieldMapping.status,
  },
})

const committed = storage.commit({ planId: validation.plan.id })

console.log(JSON.stringify({
  conversation: conversation.id,
  first,
  second,
  validation,
  committed,
}, null, 2))

async function post(path, body) {
  const response = await app.handle(new Request(`http://consensus.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))
  return response.json()
}

function parseResult(response) {
  return JSON.parse(response.output[0].content[0].text)
}

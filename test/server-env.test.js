import assert from "node:assert/strict"
import test from "node:test"
import { createNodeServer, createServerAppFromEnv } from "../src/server.js"

test("server env config stores anonymous and authenticated data in the configured Consensus Pod", async () => {
  const writes = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (uri, init) => {
    if (init.method === "PUT") {
      writes.push({
        uri,
        headers: init.headers,
        body: JSON.parse(init.body),
      })
      return jsonResponse({ ok: true })
    }
    return jsonResponse({ ok: false }, { status: 404 })
  }

  try {
    const app = createServerAppFromEnv({
      CONSENSUS_PUBLIC_POD_BASE: "https://pod.example/consensus/public/",
      CONSENSUS_PRIVATE_POD_BASE: "https://pod.example/consensus/private/",
      CONSENSUS_POD_TOKEN: "pod-token",
    })

    const anonymous = await post(app, "/v1/conversations", {
      metadata: {
        anonymousId: "anon-server-env",
      },
    })
    const authenticated = await post(app, "/v1/conversations", {
      metadata: {
        actorWebId: "https://alice.example/profile#me",
      },
    })
    await app.consensusPod.flush()

    assert.match(anonymous.uri, /^https:\/\/pod\.example\/consensus\/private\/conversations\//)
    assert.match(authenticated.uri, /^https:\/\/pod\.example\/consensus\/private\/conversations\//)
    assert.equal(writes.length, 2)
    assert.equal(writes.every((write) => write.headers.authorization === "Bearer pod-token"), true)

    const anonymousWrite = writes.find((write) => write.body.actor?.anonymousId === "anon-server-env")
    assert.equal(anonymousWrite.body.storageScope, "consensus-pod-private")
    assert.equal(anonymousWrite.body["@id"], anonymous.uri)

    const authenticatedWrite = writes.find((write) => write.body.actor?.webId === "https://alice.example/profile#me")
    assert.equal(authenticatedWrite.body.storageScope, "consensus-pod-private")
    assert.equal(authenticatedWrite.body["@id"], authenticated.uri)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("server env waits for persisted response resources before returning", async () => {
  const writes = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (uri, init) => {
    if (init.method === "PUT") {
      writes.push({
        uri,
        body: JSON.parse(init.body),
      })
      return jsonResponse({ ok: true })
    }
    return jsonResponse({ ok: false }, { status: 404 })
  }

  try {
    const app = createServerAppFromEnv({
      CONSENSUS_PRIVATE_POD_BASE: "https://pod.example/consensus/private/",
    })
    const conversation = await post(app, "/v1/conversations", {
      metadata: {
        anonymousId: "anon-response-persist",
      },
    })
    const response = await post(app, "/v1/responses", {
      conversation: conversation.id,
      input: "我要保存这个 Cloudflare token",
    })

    const responseWrite = writes.find((write) => write.body.responseId === response.id)
    assert.match(responseWrite.uri, /^https:\/\/pod\.example\/consensus\/private\/responses\//)

    const latestConversationWrite = writes
      .filter((write) => write.uri === conversation.uri)
      .at(-1)
    assert.deepEqual(latestConversationWrite.body.items, [responseWrite.uri])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("server env can enforce xpod task wiring for resolved responses", async () => {
  const app = createServerAppFromEnv({
    CONSENSUS_REQUIRE_XPOD_TASKS: "true",
  })
  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      activeRuntime: "cloudflared",
    },
  })
  const server = createNodeServer({ app })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))

  try {
    const { port } = server.address()
    const response = await fetch(`http://127.0.0.1:${port}/v1/responses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversation: conversation.id,
        input: JSON.stringify({ token_type: "tunnel-token" }),
      }),
    })

    assert.equal(response.status, 500)
    const body = await response.json()
    assert.match(body.error.message, /require xpod task submission/)
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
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

function jsonResponse(body, { status = 200 } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
    },
  })
}

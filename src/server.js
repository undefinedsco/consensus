import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { createConsensusPodClient } from "./consensus-pod-client.js"
import { createConsensusPodStore } from "./consensus-pod-store.js"
import { createConsensusApp } from "./responses-app.js"

if (isMainModule()) {
  const app = createServerAppFromEnv()
  const port = Number(process.env.PORT ?? 8787)
  const server = createNodeServer({ app, port })

  server.listen(port, () => {
    console.log(`Consensus listening on http://localhost:${port}`)
  })
}

export function createNodeServer({ app, port = 8787 }) {
  return createServer(async (nodeRequest, nodeResponse) => {
    try {
      const request = toWebRequest(nodeRequest, port)
      const response = await app.handle(request)
      nodeResponse.writeHead(response.status, Object.fromEntries(response.headers.entries()))
      nodeResponse.end(await response.text())
    } catch (error) {
      nodeResponse.writeHead(500, { "content-type": "application/json; charset=utf-8" })
      nodeResponse.end(JSON.stringify({ error: { message: error.message } }))
    }
  })
}

export function createServerAppFromEnv(env = process.env) {
  const publicPodBase = env.CONSENSUS_PUBLIC_POD_BASE
  const privatePodBase = env.CONSENSUS_PRIVATE_POD_BASE
  const podClient = createPodClientFromEnv(env)
  const consensusPod = createConsensusPodStore({
    publicPodBase,
    privatePodBase,
    podClient,
  })

  return createConsensusApp({
    consensusPod,
    xpod: createXpodFacadeFromEnv(env),
    requireXpodTasks: env.CONSENSUS_REQUIRE_XPOD_TASKS === "1" || env.CONSENSUS_REQUIRE_XPOD_TASKS === "true",
  })
}

function createPodClientFromEnv(env) {
  const headers = createPodHeadersFromEnv(env)
  if (!headers && !env.CONSENSUS_PUBLIC_POD_BASE && !env.CONSENSUS_PRIVATE_POD_BASE) return undefined

  return createConsensusPodClient({ headers: headers ?? {} })
}

function createPodHeadersFromEnv(env) {
  if (env.CONSENSUS_POD_AUTHORIZATION) {
    return {
      authorization: env.CONSENSUS_POD_AUTHORIZATION,
    }
  }

  if (env.CONSENSUS_POD_TOKEN) {
    return {
      authorization: `Bearer ${env.CONSENSUS_POD_TOKEN}`,
    }
  }

  return undefined
}

function createXpodFacadeFromEnv(env) {
  if (!env.CONSENSUS_XPOD_TASKS_ENDPOINT) return undefined

  const endpoint = env.CONSENSUS_XPOD_TASKS_ENDPOINT
  const headers = {
    "content-type": "application/json; charset=utf-8",
  }
  if (env.CONSENSUS_XPOD_TASKS_AUTHORIZATION) {
    headers.authorization = env.CONSENSUS_XPOD_TASKS_AUTHORIZATION
  } else if (env.CONSENSUS_XPOD_TASKS_TOKEN) {
    headers.authorization = `Bearer ${env.CONSENSUS_XPOD_TASKS_TOKEN}`
  }

  return {
    tasks: {
      async submit(payload) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(`xpod task submission failed: ${response.status}`)
        }
        return data
      },
    },
  }
}

function toWebRequest(nodeRequest, port) {
  const origin = `http://${nodeRequest.headers.host ?? `localhost:${port}`}`
  const url = new URL(nodeRequest.url ?? "/", origin)
  const headers = new Headers()
  for (const [key, value] of Object.entries(nodeRequest.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item)
    } else if (value !== undefined) {
      headers.set(key, value)
    }
  }

  return new Request(url, {
    method: nodeRequest.method,
    headers,
    body: nodeRequest.method === "GET" || nodeRequest.method === "HEAD" ? undefined : nodeRequest,
    duplex: "half",
  })
}

function isMainModule() {
  return process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
}

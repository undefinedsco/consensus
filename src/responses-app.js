import { randomUUID } from "node:crypto"
import { createConsensusPodStore } from "./consensus-pod-store.js"
import { createModelingEngine } from "./modeling-engine.js"
import { createConsensusXpodTaskAdapter } from "./xpod-task-adapter.js"

export function createConsensusApp({
  engine = createModelingEngine(),
  consensusPod,
  publicConsensus,
  xpod,
  xpodTaskAdapter,
  xpodTaskContext,
  xpodTaskWorkspace,
  xpodTaskRunner,
  xpodTaskAuthBinding,
  requireXpodTasks = false,
} = {}) {
  const podStore = consensusPod ?? publicConsensus ?? createConsensusPodStore()
  const taskAdapter = xpodTaskAdapter ?? (xpod
    ? createConsensusXpodTaskAdapter({
      xpod,
      context: xpodTaskContext,
      workspace: xpodTaskWorkspace,
      runner: xpodTaskRunner,
      authBinding: xpodTaskAuthBinding,
    })
    : undefined)
  const conversations = new Map()
  const responses = new Map()

  function createConversation(body = {}) {
    const now = nowUnix()
    const id = `conv_${randomUUID()}`
    const persisted = podStore.product.createConversation({
      id,
      metadata: body.metadata ?? {},
      createdAt: new Date(now * 1000).toISOString(),
    })
    const conversation = {
      id,
      object: "conversation",
      created_at: now,
      metadata: body.metadata ?? {},
      uri: persisted.uri,
      storage_scope: persisted.storageScope,
      visibility: persisted.visibility,
      actor: persisted.actor,
      items: [],
    }
    conversations.set(conversation.id, conversation)
    return conversation
  }

  async function createResponse(body = {}) {
    const conversation = resolveConversation(body.conversation, body.metadata)
    const result = engine.resolve({
      conversation,
      input: body.input,
      metadata: body.metadata ?? {},
    })
    const text = JSON.stringify(result)
    const now = nowUnix()
    const response = {
      id: `resp_${randomUUID()}`,
      object: "response",
      created_at: now,
      model: body.model ?? "consensus-modeling",
      conversation: { id: conversation.id },
      output: [
        {
          id: `msg_${randomUUID()}`,
          type: "message",
          role: "assistant",
          status: "completed",
          content: [
            {
              type: "output_text",
              text,
            },
          ],
        },
      ],
      status: "completed",
      metadata: body.metadata ?? {},
    }

    const persistedItem = podStore.product.appendResponse({
      conversation: podStore.product.read(conversation.uri).fact,
      responseId: response.id,
      input: body.input,
      result,
      metadata: body.metadata ?? {},
      createdAt: new Date(now * 1000).toISOString(),
    })

    const taskSubmission = await submitResponseInductionTask({
      conversation,
      response,
      modelingResult: result,
      persistedItem,
      body,
    })
    if (taskSubmission) {
      if (requireXpodTasks && taskSubmission.ok === false) {
        throw new Error(taskSubmission.error?.message ?? "Consensus xpod task submission failed.")
      }
      response.metadata = {
        ...response.metadata,
        xpodTask: summarizeTaskSubmission(taskSubmission),
      }
    }

    conversation.items.push({
      id: `item_${randomUUID()}`,
      uri: persistedItem.uri,
      response_id: response.id,
      input: body.input,
      result,
      created_at: now,
    })
    responses.set(response.id, response)
    await podStore.flush()
    return response
  }

  async function submitResponseInductionTask({
    conversation,
    response,
    modelingResult,
    persistedItem,
    body,
  }) {
    if (!taskAdapter?.submit) {
      if (!requireXpodTasks) return undefined
      return {
        ok: false,
        error: {
          code: "xpod_task_submit_unavailable",
          message: "Consensus resolved responses require xpod task submission, but no xpod task service was configured.",
        },
      }
    }
    if (body.metadata?.skipXpodTask === true || body.xpodTask === false) return undefined
    if (modelingResult?.status !== "resolved") return undefined

    const submitted = await taskAdapter.submit({
      type: "consensus.sample.induce-modeling",
      input: {
        conversationUri: conversation.uri,
        responseUri: persistedItem.uri,
        policy: "sanitize-before-publication",
      },
      priority: body.metadata?.xpodTaskPriority ?? "normal",
      metadata: {
        responseId: response.id,
        conversationId: conversation.id,
        actor: conversation.actor,
      },
    })

    return submitted
  }

  async function submitXpodTask(body = {}) {
    if (!taskAdapter?.submit) {
      return {
        ok: false,
        error: {
          code: "xpod_task_submit_unavailable",
          message: "Consensus was not configured with an xpod task service.",
        },
      }
    }

    return taskAdapter.submit(body)
  }

  function resolveConversation(conversationInput, metadata = {}) {
    if (typeof conversationInput === "string" && conversations.has(conversationInput)) {
      return conversations.get(conversationInput)
    }

    if (conversationInput?.id && conversations.has(conversationInput.id)) {
      return conversations.get(conversationInput.id)
    }

    return createConversation({ metadata })
  }

  async function handle(request) {
    const url = new URL(request.url)
    const method = request.method.toUpperCase()

    if (method === "GET" && url.pathname === "/health") {
      return json({ ok: true })
    }

    if (method === "POST" && url.pathname === "/v1/conversations") {
      return json(createConversation(await readJson(request)))
    }

    if (method === "POST" && url.pathname === "/v1/responses") {
      return json(await createResponse(await readJson(request)))
    }

    if (method === "POST" && url.pathname === "/v1/schema/search") {
      return resultJson(podStore.schema.search(await readJson(request)))
    }

    if (method === "GET" && url.pathname === "/v1/schema/describe") {
      return resultJson(podStore.schema.describe({
        uri: url.searchParams.get("uri") ?? undefined,
        schemaUri: url.searchParams.get("schemaUri") ?? undefined,
      }))
    }

    if (method === "POST" && url.pathname === "/v1/schema/describe") {
      return resultJson(podStore.schema.describe(await readJson(request)))
    }

    if (method === "POST" && url.pathname === "/v1/proposals") {
      return resultJson(podStore.proposal.submit(await readJson(request)))
    }

    if (method === "GET" && url.pathname === "/v1/decisions") {
      return resultJson(podStore.decision.get({
        uri: url.searchParams.get("uri") ?? undefined,
        decisionUri: url.searchParams.get("decisionUri") ?? undefined,
        schemaUri: url.searchParams.get("schemaUri") ?? undefined,
        proposalUri: url.searchParams.get("proposalUri") ?? undefined,
      }))
    }

    if (method === "POST" && url.pathname === "/v1/decisions/get") {
      return resultJson(podStore.decision.get(await readJson(request)))
    }

    if (method === "GET" && url.pathname === "/v1/xpod/task-contracts") {
      return resultJson(podStore.tasks.listContracts({
        family: url.searchParams.get("family") ?? undefined,
      }))
    }

    if (method === "POST" && url.pathname === "/v1/xpod/tasks") {
      return resultJson(await submitXpodTask(await readJson(request)))
    }

    if (method === "GET" && url.pathname.startsWith("/v1/conversations/")) {
      const id = url.pathname.split("/").at(-1)
      const conversation = conversations.get(id)
      if (!conversation) return json({ error: { message: "Conversation not found" } }, 404)
      return json(conversation)
    }

    return json({ error: { message: "Not found" } }, 404)
  }

  return {
    conversations,
    responses,
    schema: podStore.schema,
    proposal: podStore.proposal,
    decision: podStore.decision,
    consensusPod: podStore,
    publicConsensus: podStore,
    createConversation,
    createResponse,
    submitXpodTask,
    handle,
  }
}

function summarizeTaskSubmission(result) {
  if (!result?.ok) return result

  return {
    ok: true,
    type: result.payload?.type,
    taskUri: result.submitted?.taskUri ?? result.submitted?.task?.uri ?? result.submitted?.task?.id,
    runUri: result.submitted?.runUri ?? result.submitted?.run?.uri ?? result.submitted?.run?.id,
    status: result.submitted?.task?.status ?? result.submitted?.status,
  }
}

async function readJson(request) {
  const text = await request.text()
  if (!text) return {}
  return JSON.parse(text)
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
  })
}

function resultJson(result) {
  if (result?.ok === false) {
    return json(result, 400)
  }

  return json(result)
}

function nowUnix() {
  return Math.floor(Date.now() / 1000)
}

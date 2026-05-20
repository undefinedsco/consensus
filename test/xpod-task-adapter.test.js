import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusApp } from "../src/responses-app.js"
import { createConsensusXpodTaskAdapter } from "../src/xpod-task-adapter.js"
import { createXpodTaskContracts } from "../src/xpod-task-contracts.js"

test("submits Consensus collection tasks through the xpod 0.3 task boundary", async () => {
  const submittedPayloads = []
  const adapter = createConsensusXpodTaskAdapter({
    xpod: {
      tasks: {
        async submit(payload) {
          submittedPayloads.push(payload)
          return {
            taskUri: "https://consensus.xpod.dev/private/task-runs/run-1.ttl",
            runUri: "https://consensus.xpod.dev/private/task-runs/run-1.ttl#run",
          }
        },
      },
    },
  })

  const result = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })

  assert.equal(result.ok, true)
  assert.equal(submittedPayloads.length, 1)
  assert.deepEqual(submittedPayloads[0], {
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
    target: "https://consensus.xpod.dev/public/",
    priority: "normal",
    idempotencyKey: "consensus.schema.collect-source:https://consensus.xpod.dev/public/:https://consensus.xpod.dev/public/schema-sources/solid.ttl",
    metadata: {
      contractUri: "https://consensus.xpod.dev/public/xpod-task-contracts/consensus.schema.collect-source.ttl",
      family: "collection",
      runner: "xpod-0.3",
    },
  })
  assert.equal(result.submitted.runUri, "https://consensus.xpod.dev/private/task-runs/run-1.ttl#run")
})

test("submits private conversation induction tasks without exposing transcript text", async () => {
  const submittedPayloads = []
  const adapter = createConsensusXpodTaskAdapter({
    xpod: {
      tasks: {
        async submit(payload) {
          submittedPayloads.push(payload)
          return { taskUri: "https://consensus.xpod.dev/private/task-runs/sample-1.ttl" }
        },
      },
    },
  })

  const result = await adapter.submit({
    type: "consensus.sample.induce-modeling",
    input: {
      conversationUri: "https://consensus.xpod.dev/private/conversations/conv-1.ttl",
      responseUri: "https://consensus.xpod.dev/private/responses/resp-1.ttl",
      policy: "sanitize-before-publication",
    },
    priority: "low",
  })

  assert.equal(result.ok, true)
  assert.equal(submittedPayloads[0].type, "consensus.sample.induce-modeling")
  assert.equal(submittedPayloads[0].priority, "low")
  assert.equal(submittedPayloads[0].metadata.family, "induction")
  assert.equal("input" in submittedPayloads[0], true)
  assert.equal("rawConversation" in submittedPayloads[0].input, false)
  assert.equal("messages" in submittedPayloads[0].input, false)
  assert.equal(
    submittedPayloads[0].idempotencyKey,
    "consensus.sample.induce-modeling:https://consensus.xpod.dev/public/:https://consensus.xpod.dev/private/conversations/conv-1.ttl",
  )
})

test("materializes Consensus tasks through an xpod TaskService-compatible boundary", async () => {
  const createdTasks = []
  const context = {
    webId: "https://consensus.xpod.dev/profile#service",
  }
  const adapter = createConsensusXpodTaskAdapter({
    context,
    workspace: "https://consensus.xpod.dev/workspaces/schema-consensus",
    runner: "xpod:consensus-worker",
    authBinding: {
      kind: "service",
      status: "active",
      id: "service-binding",
    },
    xpod: {
      taskService: {
        async createTask(input, receivedContext) {
          createdTasks.push({ input, context: receivedContext })
          return {
            task: {
              uri: "https://consensus.xpod.dev/private/tasks/task-1.ttl",
            },
          }
        },
      },
    },
  })

  const result = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
    priority: "high",
  })

  assert.equal(result.ok, true)
  assert.equal(createdTasks.length, 1)
  assert.equal(createdTasks[0].context, context)
  assert.equal(createdTasks[0].input.title, "consensus.schema.collect-source")
  assert.equal(createdTasks[0].input.workspace, "https://consensus.xpod.dev/workspaces/schema-consensus")
  assert.equal(createdTasks[0].input.runner, "xpod:consensus-worker")
  assert.equal(createdTasks[0].input.triggerKind, "once")
  assert.deepEqual(createdTasks[0].input.authBinding, {
    kind: "service",
    status: "active",
    id: "service-binding",
  })
  assert.deepEqual(JSON.parse(createdTasks[0].input.prompt), {
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
    target: "https://consensus.xpod.dev/public/",
  })
  assert.deepEqual(createdTasks[0].input.metadata.consensusTask, {
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
    target: "https://consensus.xpod.dev/public/",
    priority: "high",
    idempotencyKey: "consensus.schema.collect-source:https://consensus.xpod.dev/public/:https://consensus.xpod.dev/public/schema-sources/solid.ttl",
  })
})

test("materializes Consensus tasks through the real xpod 0.3 TaskService export", async () => {
  const { TaskService, TaskTriggerKind } = await import("@undefineds.co/xpod/api/tasks")
  const store = createMinimalXpodStore()
  const backendInputs = []
  const taskService = new TaskService({
    store,
    executionBackend: {
      async *start(input) {
        backendInputs.push(input)
        yield { type: "text", text: "collected" }
      },
    },
  })
  const context = {
    userId: "consensus-service",
    auth: {
      type: "solid",
      webId: "https://consensus.xpod.dev/profile#service",
      clientId: "consensus-client",
      clientSecret: "not-persisted-in-task",
    },
  }

  const adapter = createConsensusXpodTaskAdapter({
    xpod: taskService,
    context,
    workspace: "file://consensus/workspaces/schema-consensus",
    runner: "pi:pi",
    authBinding: {
      id: "consensus-service-binding",
      webId: "https://consensus.xpod.dev/profile#service",
      clientId: "consensus-client",
      status: "active",
    },
  })

  const result = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.submitted.task.triggerKind, TaskTriggerKind.ONCE)
  assert.equal(result.submitted.task.status, "completed")
  assert.equal(result.submitted.run.status, "completed")
  assert.equal(result.submitted.task.metadata.consensusTask.type, "consensus.schema.collect-source")
  assert.equal(backendInputs.length, 1)
  assert.equal(backendInputs[0].authBindingId, "consensus-service-binding")
  assert.equal(JSON.stringify(result.submitted.task).includes("not-persisted-in-task"), false)
})

test("materializes resolved product responses through the real xpod 0.3 TaskService export", async () => {
  const { TaskService, TaskTriggerKind } = await import("@undefineds.co/xpod/api/tasks")
  const store = createMinimalXpodStore()
  const backendInputs = []
  const taskService = new TaskService({
    store,
    executionBackend: {
      async *start(input) {
        backendInputs.push(input)
        yield { type: "text", text: "induced" }
      },
    },
  })
  const app = createConsensusApp({
    xpod: taskService,
    xpodTaskContext: {
      userId: "consensus-service",
      auth: {
        type: "solid",
        webId: "https://consensus.xpod.dev/profile#service",
        clientId: "consensus-client",
        clientSecret: "not-persisted-in-product-task",
      },
    },
    xpodTaskAuthBinding: {
      id: "consensus-service-binding",
      webId: "https://consensus.xpod.dev/profile#service",
      clientId: "consensus-client",
      status: "active",
    },
  })

  const conversation = await post(app, "/v1/conversations", {
    metadata: {
      anonymousId: "anon-real-xpod-app",
    },
  })
  await post(app, "/v1/responses", {
    conversation: conversation.id,
    input: "我要保存这个 Cloudflare token",
  })
  const response = await post(app, "/v1/responses", {
    conversation: conversation.id,
    input: JSON.stringify({ token_type: "tunnel-token" }),
  })

  assert.equal(response.metadata.xpodTask.ok, true)
  assert.equal(response.metadata.xpodTask.type, "consensus.sample.induce-modeling")
  assert.equal(response.metadata.xpodTask.status, "completed")
  assert.equal(backendInputs.length, 1)
  assert.equal(backendInputs[0].authBindingId, "consensus-service-binding")

  const tasks = await store.listTasks()
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].triggerKind, TaskTriggerKind.ONCE)
  assert.equal(tasks[0].status, "completed")
  assert.equal(tasks[0].metadata.consensusTask.type, "consensus.sample.induce-modeling")
  assert.equal(tasks[0].metadata.consensusTask.input.conversationUri, conversation.uri)
  assert.match(tasks[0].metadata.consensusTask.input.responseUri, /^https:\/\/consensus\.xpod\.dev\/private\/responses\//)
  assert.equal(JSON.stringify(tasks[0]).includes("not-persisted-in-product-task"), false)
  assert.equal(JSON.stringify(tasks[0]).includes("Cloudflare token"), false)
})

test("rejects task submissions without the xpod 0.3 submit capability", async () => {
  const adapter = createConsensusXpodTaskAdapter()
  const result = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
    },
  })

  assert.equal(result.ok, false)
  assert.equal(result.error.code, "xpod_task_submit_unavailable")
})

test("rejects unknown task types and unanchored task payloads", async () => {
  const adapter = createConsensusXpodTaskAdapter({
    xpod: {
      tasks: {
        async submit() {
          throw new Error("should not be called")
        },
      },
    },
  })

  const unknown = await adapter.submit({
    type: "consensus.unknown",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/input.ttl",
    },
  })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, "unknown_task_type")

  const unanchored = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })
  assert.equal(unanchored.ok, false)
  assert.equal(unanchored.error.code, "task_resource_required")
})

test("keeps task contracts URI-based and grouped by collection versus induction", () => {
  const contracts = createXpodTaskContracts({
    publicPodBase: "https://consensus.example/public",
    privatePodBase: "https://consensus.example/private",
  })

  assert.equal(contracts.every((contract) => contract.uri.startsWith("https://consensus.example/public/xpod-task-contracts/")), true)
  assert.equal(contracts.every((contract) => contract.target === "https://consensus.example/public/"), true)
  assert.equal(contracts.filter((contract) => contract.family === "collection").length, 3)
  assert.equal(contracts.filter((contract) => contract.family === "induction").length, 5)
})

function createMinimalXpodStore() {
  const threads = new Map()
  const items = new Map()
  const tasks = new Map()
  const runs = new Map()
  const runSteps = new Map()

  return {
    generateThreadId() {
      return `task/default/index.ttl#thread_${Math.random().toString(36).slice(2)}`
    },
    generateItemId(itemType, thread) {
      const now = new Date()
      const yyyy = String(now.getUTCFullYear())
      const MM = String(now.getUTCMonth() + 1).padStart(2, "0")
      const dd = String(now.getUTCDate()).padStart(2, "0")
      const surfaceId = thread.metadata?.surface_id ?? thread.metadata?.chat_id ?? "default"
      return `task/${surfaceId}/${yyyy}/${MM}/${dd}/messages.ttl#${itemType}_${Math.random().toString(36).slice(2)}`
    },
    async saveThread(thread) {
      threads.set(thread.id, { ...thread })
    },
    async loadThread(threadRef) {
      const threadId = typeof threadRef === "string" ? threadRef : threadRef.thread_id
      const thread = threads.get(threadId)
      if (!thread) throw new Error(`Thread not found: ${threadId}`)
      return { ...thread }
    },
    async addThreadItem(threadRef, item) {
      const threadId = typeof threadRef === "string" ? threadRef : threadRef.thread_id
      const threadItems = items.get(threadId) ?? []
      threadItems.push({ ...item })
      items.set(threadId, threadItems)
    },
    async saveItem(threadRef, item) {
      const threadId = typeof threadRef === "string" ? threadRef : threadRef.thread_id
      const threadItems = items.get(threadId) ?? []
      const index = threadItems.findIndex((existing) => existing.id === item.id)
      if (index >= 0) threadItems[index] = { ...item }
      else threadItems.push({ ...item })
      items.set(threadId, threadItems)
    },
    async loadThreadItems(threadRef) {
      const threadId = typeof threadRef === "string" ? threadRef : threadRef.thread_id
      return {
        data: [...(items.get(threadId) ?? [])],
        has_more: false,
      }
    },
    async saveTask(task) {
      tasks.set(task.id, { ...task })
    },
    async loadTask(taskId) {
      const task = tasks.get(taskId)
      if (!task) throw new Error(`Task not found: ${taskId}`)
      return { ...task }
    },
    async listTasks() {
      return [...tasks.values()].map((task) => ({ ...task }))
    },
    async saveRun(run) {
      runs.set(run.id, { ...run })
    },
    async loadRun(runId) {
      const run = runs.get(runId)
      if (!run) throw new Error(`Run not found: ${runId}`)
      return { ...run }
    },
    async listRuns() {
      return [...runs.values()].map((run) => ({ ...run }))
    },
    async appendRunStep(step) {
      const steps = runSteps.get(step.runId) ?? []
      steps.push({ ...step })
      runSteps.set(step.runId, steps)
    },
    async loadRunSteps(runId) {
      return [...(runSteps.get(runId) ?? [])]
    },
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

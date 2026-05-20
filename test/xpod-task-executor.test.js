import assert from "node:assert/strict"
import test from "node:test"
import { createConsensusPodStore } from "../src/consensus-pod-store.js"
import { createConsensusTaskHandlers } from "../src/xpod-task-handlers.js"
import { createConsensusXpodTaskAdapter } from "../src/xpod-task-adapter.js"
import { createConsensusXpodTaskExecutor, extractConsensusTask } from "../src/xpod-task-executor.js"

test("extracts Consensus task payloads from xpod task metadata and prompt", () => {
  const metadataExtracted = extractConsensusTask({
    task: {
      metadata: {
        consensusTask: {
          type: "consensus.schema.collect-source",
          input: {
            resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
          },
        },
      },
    },
  })
  assert.equal(metadataExtracted.ok, true)
  assert.equal(metadataExtracted.task.type, "consensus.schema.collect-source")

  const promptExtracted = extractConsensusTask({
    task: {
      prompt: JSON.stringify({
        type: "consensus.schema.extract-terms",
        input: {
          sourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
        },
      }),
    },
  })
  assert.equal(promptExtracted.ok, true)
  assert.equal(promptExtracted.task.type, "consensus.schema.extract-terms")
})

test("executes xpod TaskService-created Consensus tasks through handlers", async () => {
  const consensusPod = createConsensusPodStore()
  const handlers = createConsensusTaskHandlers({ consensusPod })
  const executor = createConsensusXpodTaskExecutor({ handlers })
  const createdTasks = []
  const adapter = createConsensusXpodTaskAdapter({
    xpod: {
      taskService: {
        async createTask(input) {
          createdTasks.push(input)
          return {
            task: {
              id: "task-1",
              ...input,
            },
          }
        },
      },
    },
  })

  const submitted = await adapter.submit({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
      sourceUrl: "https://www.w3.org/ns/solid/terms",
    },
  })
  assert.equal(submitted.ok, true)

  const executed = await executor.execute({
    task: createdTasks[0],
  })
  assert.equal(executed.ok, true)
  assert.equal(executed.status, "completed")
  assert.equal(executed.task.type, "consensus.schema.collect-source")
  assert.equal(executed.outputUris.includes("https://consensus.xpod.dev/public/schema-sources/solid.ttl"), true)
  assert.equal(consensusPod.read("https://consensus.xpod.dev/public/schema-sources/solid.ttl").ok, true)
  assert.equal(executed.runStep.type, "tool_result")
  assert.deepEqual(executed.runStep.metadata.consensusTask.input, {
    resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
    sourceUrl: "https://www.w3.org/ns/solid/terms",
  })
})

test("rejects xpod task execution without Consensus payload or handlers", async () => {
  const missingPayload = await createConsensusXpodTaskExecutor({
    handlers: createConsensusTaskHandlers({ consensusPod: createConsensusPodStore() }),
  }).execute({
    task: {
      prompt: "not json",
    },
  })
  assert.equal(missingPayload.ok, false)
  assert.equal(missingPayload.error.code, "consensus_task_required")

  const missingHandlers = await createConsensusXpodTaskExecutor().execute({
    type: "consensus.schema.collect-source",
    input: {
      resourceUri: "https://consensus.xpod.dev/public/schema-sources/solid.ttl",
    },
  })
  assert.equal(missingHandlers.ok, false)
  assert.equal(missingHandlers.error.code, "consensus_handlers_required")
})

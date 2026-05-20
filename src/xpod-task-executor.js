export function createConsensusXpodTaskExecutor({
  handlers,
} = {}) {
  async function execute(input = {}) {
    if (!handlers?.handle) {
      return invalid("consensus_handlers_required", "Consensus xpod task execution requires handlers.")
    }

    const task = extractConsensusTask(input)
    if (!task.ok) return task

    const result = await handlers.handle(task.task)
    if (!result.ok) return result

    return {
      ok: true,
      status: result.status ?? "completed",
      task: task.task,
      outputUris: result.outputUris ?? [],
      result,
      runStep: {
        type: "tool_result",
        status: result.status ?? "completed",
        metadata: {
          consensusTask: task.task,
          outputUris: result.outputUris ?? [],
        },
      },
    }
  }

  return {
    execute,
  }
}

export function extractConsensusTask(input = {}) {
  const direct = input.type ? input : undefined
  const metadataTask = input.metadata?.consensusTask
    ?? input.task?.metadata?.consensusTask
    ?? input.run?.metadata?.consensusTask
  const promptTask = parsePromptTask(input.prompt ?? input.task?.prompt ?? input.run?.prompt)
  const task = direct ?? metadataTask ?? promptTask

  if (!task?.type) {
    return invalid("consensus_task_required", "xpod task input does not contain a Consensus task payload.")
  }

  return {
    ok: true,
    task: {
      type: task.type,
      input: task.input ?? {},
      target: task.target,
      priority: task.priority,
      idempotencyKey: task.idempotencyKey,
    },
  }
}

function parsePromptTask(prompt) {
  if (typeof prompt !== "string") return undefined
  const trimmed = prompt.trim()
  if (!trimmed.startsWith("{")) return undefined

  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

import { createXpodTaskContracts, defaultPublicPodBase, normalizePodBase } from "./xpod-task-contracts.js"

export function createConsensusXpodTaskAdapter({
  xpod,
  contracts = createXpodTaskContracts(),
  target = defaultPublicPodBase,
  context,
  workspace = "file://consensus/workspaces/consensus",
  runner = "xpod:consensus",
  authBinding = {
    kind: "service",
    status: "active",
    id: "consensus-service",
    webId: "https://consensus.xpod.dev/profile#service",
    clientId: "consensus-service-client",
  },
} = {}) {
  const contractByType = new Map(contracts.map((contract) => [contract.taskType, contract]))
  const normalizedTarget = normalizePodBase(target)

  async function submit(input = {}) {
    const contract = contractByType.get(input.type)
    if (!contract) {
      return invalid("unknown_task_type", `Unknown Consensus task type: ${input.type}`)
    }

    const taskInput = input.input ?? {}
    if (!taskInput.resourceUri && !taskInput.conversationUri && !taskInput.proposalUri && !taskInput.decisionUri) {
      return invalid("task_resource_required", "Consensus tasks must be anchored to a resource URI.")
    }

    const payload = {
      type: contract.taskType,
      input: taskInput,
      target: input.target ? normalizePodBase(input.target) : normalizedTarget,
      priority: input.priority ?? "normal",
      idempotencyKey: input.idempotencyKey ?? createIdempotencyKey(contract, taskInput),
      metadata: {
        ...(input.metadata ?? {}),
        contractUri: contract.uri,
        family: contract.family,
        runner: contract.runner,
      },
    }

    const submitter = resolveSubmitter(xpod)
    if (!submitter) {
      return invalid("xpod_task_submit_unavailable", "xpod 0.3 task submit API is not available.")
    }

    const submitted = await submitter({
      payload,
      contract,
      context,
      workspace,
      runner,
      authBinding,
    })

    return {
      ok: true,
      contract,
      submitted,
      payload,
    }
  }

  return {
    contracts,
    submit,
  }
}

function resolveSubmitter(xpod) {
  if (xpod?.tasks?.submit) {
    return ({ payload }) => xpod.tasks.submit(payload)
  }

  const taskService = xpod?.taskService ?? (isTaskServiceInstance(xpod) ? xpod : undefined)
  if (taskService?.createTask) {
    return ({ payload, contract, context, workspace, runner, authBinding }) => taskService.createTask({
      title: contract.taskType,
      prompt: JSON.stringify({
        type: contract.taskType,
        input: payload.input,
        target: payload.target,
      }),
      workspace,
      runner,
      triggerKind: "once",
      authBinding,
      metadata: {
        ...payload.metadata,
        consensusTask: {
          type: contract.taskType,
          input: payload.input,
          target: payload.target,
          priority: payload.priority,
          idempotencyKey: payload.idempotencyKey,
        },
      },
    }, context)
  }

  return null
}

function isTaskServiceInstance(value) {
  return Boolean(value) && typeof value === "object" && typeof value.createTask === "function"
}

function createIdempotencyKey(contract, input) {
  const anchor = input.resourceUri ?? input.conversationUri ?? input.proposalUri ?? input.decisionUri
  return `${contract.taskType}:${contract.target}:${anchor}`
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

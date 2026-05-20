import { randomUUID } from "node:crypto"
import { createDescriptorRegistry } from "../descriptors.js"

export function createPodStorageTool({ registry = createDescriptorRegistry(), store = new Map() } = {}) {
  const plans = new Map()

  return {
    validate({ schemaUri, operation, match = {}, set = {} }) {
      const descriptor = registry.describe(schemaUri)
      if (!descriptor) return invalid("descriptor_not_found", `Descriptor not found: ${schemaUri}`)
      if (operation !== "upsert") return invalid("unsupported_operation", `Unsupported operation: ${operation}`)

      const missingKeys = descriptor.uniqueBy.filter((field) => !match[field])
      if (missingKeys.length > 0) {
        return invalid("missing_match_fields", `Missing match fields: ${missingKeys.join(", ")}`)
      }

      const invalidSetFields = Object.keys(set).filter((field) => !descriptor.writableFields.includes(field))
      if (invalidSetFields.length > 0) {
        return invalid("invalid_set_fields", `Fields are not writable: ${invalidSetFields.join(", ")}`)
      }

      const planId = `plan_${randomUUID()}`
      const resourceId = buildResourceId(descriptor, match)
      const plan = {
        id: planId,
        schemaUri: descriptor.uri,
        operation,
        resourceUri: buildResourceUri(descriptor, resourceId),
        match,
        set,
        summary: `Upsert ${descriptor.resourceKind} for ${descriptor.uniqueBy.map((field) => match[field]).join("/")}`,
      }
      plans.set(planId, plan)
      return { ok: true, plan }
    },

    commit({ planId }) {
      const plan = plans.get(planId)
      if (!plan) return invalid("plan_not_found", `Plan not found: ${planId}`)

      const existing = store.get(plan.resourceUri) ?? {}
      const resource = {
        ...existing,
        ...plan.match,
        ...plan.set,
        schemaUri: plan.schemaUri,
        resourceUri: plan.resourceUri,
        updatedAt: new Date().toISOString(),
      }
      store.set(plan.resourceUri, resource)
      return { ok: true, resource }
    },

    read({ resourceUri }) {
      const resource = store.get(resourceUri)
      if (!resource) return invalid("resource_not_found", `Resource not found: ${resourceUri}`)
      return { ok: true, resource }
    },

    store,
    plans,
  }
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

function buildResourceId(descriptor, match) {
  const raw = descriptor.uniqueBy.map((field) => String(match[field])).join("-")
  return raw.replace(/[^a-zA-Z0-9_.-]+/g, "-")
}

function buildResourceUri(descriptor, resourceId) {
  return `${descriptor.storage.base}${descriptor.storage.subjectTemplate.replace("{id}", resourceId)}`
}

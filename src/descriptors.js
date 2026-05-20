export const descriptorSources = {
  OFFICIAL: "official",
  VERIFIED_COMMUNITY: "verified-community",
  DEVELOPER: "developer",
  USER: "user",
}

export const credentialSchemaUri = "https://vocab.xpod.dev/credential#Credential"
export const credentialNamespace = "https://vocab.xpod.dev/credential#"
const term = (name) => `${credentialNamespace}${name}`

export const credentialDescriptor = {
  uri: credentialSchemaUri,
  version: "1.0.0",
  source: descriptorSources.OFFICIAL,
  trustLevel: "high",
  namespace: credentialNamespace,
  class: credentialSchemaUri,
  resourceKind: "credential",
  description: "Generic credential material required by runtimes, tools, MCP servers, and providers.",
  storage: {
    base: "/settings/credentials.ttl",
    subjectTemplate: "#{id}",
  },
  fields: {
    id: {
      type: "string",
      predicate: term("id"),
      required: true,
      description: "Local credential id.",
    },
    service: {
      type: "string",
      predicate: term("service"),
      required: true,
      description: "Credential service grouping, for example ai or infra.",
    },
    providerId: {
      type: "string",
      predicate: term("provider"),
      required: true,
      description: "Provider identifier such as openai or cloudflare.",
    },
    secretType: {
      type: "string",
      predicate: term("secretType"),
      required: true,
      description: "Provider-specific secret type such as api-key or tunnel-token.",
    },
    label: {
      type: "string",
      predicate: term("label"),
      description: "User-facing credential label.",
    },
    apiKey: {
      type: "string",
      predicate: term("apiKey"),
      secret: true,
      description: "Secret token or API key material.",
    },
    status: {
      type: "string",
      predicate: term("status"),
      description: "Credential health status.",
    },
  },
  uniqueBy: ["service", "providerId", "secretType"],
  writableFields: ["label", "apiKey", "status"],
  mergePolicy: "upsert",
  examples: [
    {
      input: "保存 Cloudflare tunnel token",
      intent: {
        service: "infra",
        providerId: "cloudflare",
        secretType: "tunnel-token",
      },
    },
    {
      input: "保存 OpenAI API key",
      intent: {
        service: "ai",
        providerId: "openai",
        secretType: "api-key",
      },
    },
  ],
}

export const officialDescriptors = [credentialDescriptor]

export function createDescriptorRegistry(descriptors = officialDescriptors) {
  const byUri = new Map(descriptors.map((descriptor) => [descriptor.uri, descriptor]))

  return {
    list(filter = {}) {
      return descriptors.filter((descriptor) => {
        if (filter.source && descriptor.source !== filter.source) return false
        if (filter.resourceKind && descriptor.resourceKind !== filter.resourceKind) return false
        return true
      })
    },

    describe(uri) {
      return byUri.get(uri) ?? null
    },

    search({ query = "", source, resourceKind, limit = 10 } = {}) {
      const terms = normalizeSearchTerms(query)
      if (terms.length === 0) return []

      return this.list({ source, resourceKind })
        .map((descriptor) => scoreDescriptorSearch(descriptor, terms))
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || a.uri.localeCompare(b.uri))
        .slice(0, Math.max(1, limit))
    },

    match({ intent = "", context = {} } = {}) {
      const text = `${intent} ${JSON.stringify(context)}`.toLowerCase()
      const candidates = []

      if (text.includes("credential") || text.includes("token") || text.includes("api key") || text.includes("apikey") || text.includes("密钥")) {
        candidates.push({
          descriptor: credentialDescriptor,
          confidence: 0.82,
          reason: "Intent mentions credential-like secret material.",
        })
      }

      return candidates
    },
  }
}

function normalizeSearchTerms(query) {
  return query
    .toLowerCase()
    .split(/[\s,;:/#._-]+/u)
    .map((term) => term.trim())
    .filter(Boolean)
}

function scoreDescriptorSearch(descriptor, terms) {
  const matchedFields = new Set()
  let score = 0

  const match = (field, value, weight) => {
    if (!value) return
    const normalized = String(value).toLowerCase()
    for (const term of terms) {
      if (!normalized.includes(term)) continue
      matchedFields.add(field)
      score += weight
    }
  }

  match("uri", descriptor.uri, 10)
  match("class", descriptor.class, 10)
  match("namespace", descriptor.namespace, 4)
  match("resourceKind", descriptor.resourceKind, 8)
  match("description", descriptor.description, 4)
  match("storage", `${descriptor.storage.base}${descriptor.storage.subjectTemplate}`, 3)

  for (const [fieldName, field] of Object.entries(descriptor.fields)) {
    match(`field:${fieldName}`, fieldName, 6)
    match(`predicate:${fieldName}`, field.predicate, 6)
    match(`description:${fieldName}`, field.description, 3)
  }

  for (const example of descriptor.examples) {
    match("example", example.input, 3)
    for (const [fieldName, value] of Object.entries(example.intent)) {
      match(`example:${fieldName}`, value, 3)
    }
  }

  if (score <= 0) return null
  return {
    uri: descriptor.uri,
    resourceKind: descriptor.resourceKind,
    class: descriptor.class,
    namespace: descriptor.namespace,
    source: descriptor.source,
    trustLevel: descriptor.trustLevel,
    description: descriptor.description,
    score,
    matchedFields: [...matchedFields].sort(),
  }
}

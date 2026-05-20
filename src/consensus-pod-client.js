export function createConsensusPodClient({
  fetch: fetchImpl = globalThis.fetch,
  headers = {},
} = {}) {
  if (!fetchImpl) {
    throw new Error("Consensus Pod client requires fetch.")
  }

  async function writeResource(resource) {
    if (!isRecord(resource) || !nonEmptyString(resource.uri)) {
      return invalid("resource_uri_required", "Consensus Pod resources must include a URI.")
    }

    const response = await fetchImpl(resource.uri, {
      method: "PUT",
      headers: {
        "content-type": "application/ld+json; charset=utf-8",
        ...headers,
      },
      body: JSON.stringify(toJsonLd(resource), null, 2),
    })

    if (!response.ok) {
      return invalid("pod_write_failed", `Consensus Pod write failed: ${response.status}`)
    }

    return { ok: true, uri: resource.uri }
  }

  async function readResource(uri) {
    if (!nonEmptyString(uri)) {
      return invalid("resource_uri_required", "Consensus Pod reads require a URI.")
    }

    const response = await fetchImpl(uri, {
      method: "GET",
      headers: {
        accept: "application/ld+json, application/json",
        ...headers,
      },
    })

    if (!response.ok) {
      return invalid("pod_read_failed", `Consensus Pod read failed: ${response.status}`)
    }

    const payload = await response.json()
    return { ok: true, resource: fromJsonLd(payload) }
  }

  return {
    writeResource,
    readResource,
  }
}

export function toJsonLd(resource) {
  return {
    "@context": {
      consensus: "https://vocab.xpod.dev/consensus#",
      schemaUri: { "@id": "consensus:schemaUri", "@type": "@id" },
      proposalUri: { "@id": "consensus:proposalUri", "@type": "@id" },
      decisionUri: { "@id": "consensus:decisionUri", "@type": "@id" },
      sourceUri: { "@id": "consensus:sourceUri", "@type": "@id" },
      sourceMessage: { "@id": "consensus:sourceMessage", "@type": "@id" },
      sourceThread: { "@id": "consensus:sourceThread", "@type": "@id" },
      conversation: { "@id": "consensus:conversation", "@type": "@id" },
      evidence: { "@id": "consensus:evidence", "@type": "@id" },
      votes: { "@id": "consensus:votes", "@type": "@id" },
      items: { "@id": "consensus:items", "@type": "@id" },
    },
    "@id": resource.uri,
    "@type": resource.type,
    ...stripInternalUriFields(resource),
  }
}

export function fromJsonLd(payload) {
  if (!isRecord(payload)) return payload

  const { "@context": _context, "@id": id, "@type": type, ...rest } = payload
  return {
    uri: id,
    type,
    ...rest,
  }
}

function stripInternalUriFields(resource) {
  const { uri: _uri, type: _type, ...rest } = resource
  return rest
}

function invalid(code, message) {
  return {
    ok: false,
    error: { code, message },
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0
}

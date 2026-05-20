import { createDescriptorRegistry } from "../descriptors.js"

export function createPodSchemaTool({ registry = createDescriptorRegistry() } = {}) {
  return {
    list(args = {}) {
      return registry.list(args)
    },

    describe({ uri, schemaUri }) {
      const targetUri = uri ?? schemaUri
      const descriptor = registry.describe(targetUri)
      if (!descriptor) {
        return {
          ok: false,
          error: {
            code: "descriptor_not_found",
            message: `Descriptor not found: ${targetUri}`,
          },
        }
      }

      return { ok: true, descriptor }
    },

    search(args = {}) {
      return {
        ok: true,
        candidates: registry.search(args),
      }
    },

    match(args = {}) {
      return {
        ok: true,
        candidates: registry.match(args).map((match) => ({
          schemaUri: match.descriptor.uri,
          confidence: match.confidence,
          reason: match.reason,
        })),
      }
    },
  }
}

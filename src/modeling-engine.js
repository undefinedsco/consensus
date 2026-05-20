import { createHash } from "node:crypto"
import { createDescriptorRegistry, credentialSchemaUri } from "./descriptors.js"

const CLOUDFLARE_API_TOKEN = "api-token"
const CLOUDFLARE_TUNNEL_TOKEN = "tunnel-token"

export function createModelingEngine({ registry = createDescriptorRegistry() } = {}) {
  return {
    resolve({ conversation, input, metadata = {} }) {
      const userText = extractInputText(input)
      const conversationText = extractConversationText(conversation)
      const intentText = [conversationText, userText].filter(Boolean).join("\n")
      const normalized = intentText.toLowerCase()
      const latestAnswer = extractLatestJson(userText)
      const context = { ...metadata, ...(conversation?.metadata ?? {}) }

      if (isCloudflareSecretIntent(normalized, context)) {
        const answerTokenType = latestAnswer?.token_type ?? latestAnswer?.secretType ?? context.secretType
        const knownRequirement = context.knownRequirements ?? ""

        if (answerTokenType === CLOUDFLARE_TUNNEL_TOKEN || knownRequirement.includes("cloudflare.tunnel-token") || normalized.includes("tunnel")) {
          return resolvedCredential({
            providerId: "cloudflare",
            secretType: CLOUDFLARE_TUNNEL_TOKEN,
            label: "Cloudflare Tunnel Token",
            confidence: 0.96,
          })
        }

        if (answerTokenType === CLOUDFLARE_API_TOKEN || normalized.includes("api token")) {
          return resolvedCredential({
            providerId: "cloudflare",
            secretType: CLOUDFLARE_API_TOKEN,
            label: "Cloudflare API Token",
            confidence: 0.94,
          })
        }

        return {
          status: "needs_clarification",
          questions: [
            {
              id: "token_type",
              question: "这是 Cloudflare API Token 还是 Tunnel Token？",
              options: [CLOUDFLARE_TUNNEL_TOKEN, CLOUDFLARE_API_TOKEN],
            },
          ],
        }
      }

      const localMatches = registry.match({ intent: intentText || userText, context })
      if (localMatches.length > 0) {
        return {
          status: "candidate_schemas",
          candidates: localMatches.map((match) => ({
            schemaUri: match.descriptor.uri,
            confidence: match.confidence,
            difference: match.reason,
            evidence: [match.reason],
          })),
        }
      }

      return {
        status: "needs_model_proposal",
        proposalSeed: {
          title: "Unmodeled storage intent",
          samples: [
            {
              competencyQuestion: "Which shared Solid schema should store this intent?",
              fieldSemantics: {},
              exampleShape: {},
              sourceHash: hashSampleText(intentText || userText),
              provenance: "Responses modeling discussion seed; raw input omitted from public sample.",
            },
          ],
          reason: "No local descriptor or built-in Consensus rule matched the intent.",
        },
      }
    },
  }
}

function resolvedCredential({ providerId, secretType, label, confidence }) {
  return {
    status: "resolved",
    schemaUri: credentialSchemaUri,
    fieldMapping: {
      service: "infra",
      providerId,
      secretType,
      label,
      status: "active",
    },
    confidence,
    evidence: [
      "Built-in credential descriptor matched Cloudflare secret storage intent.",
    ],
  }
}

function isCloudflareSecretIntent(normalized, context) {
  const requirement = `${context.knownRequirements ?? ""}`.toLowerCase()
  return (
    normalized.includes("cloudflare") ||
    requirement.includes("cloudflare.") ||
    `${context.activeRuntime ?? ""}`.toLowerCase().includes("cloudflared")
  )
}

export function extractInputText(input) {
  if (typeof input === "string") return input
  if (!Array.isArray(input)) return ""

  return input
    .flatMap((message) => {
      if (typeof message === "string") return [message]
      if (!Array.isArray(message?.content)) return []
      return message.content
        .filter((part) => part?.type === "input_text" || part?.type === "text")
        .map((part) => part.text ?? "")
    })
    .join("\n")
}

function extractConversationText(conversation) {
  if (!Array.isArray(conversation?.items)) return ""

  return conversation.items
    .map((item) => extractInputText(item.input))
    .filter(Boolean)
    .join("\n")
}

function extractLatestJson(text) {
  const trimmed = text.trim()
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null

  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

function hashSampleText(text) {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`
}

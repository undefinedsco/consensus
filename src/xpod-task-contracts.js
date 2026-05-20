import { consensusTypes } from "./consensus-types.js"

export const defaultPublicPodBase = "https://consensus.xpod.dev/public/"
export const defaultPrivatePodBase = "https://consensus.xpod.dev/private/"

export function normalizePodBase(base) {
  return base.endsWith("/") ? base : `${base}/`
}

export function createXpodTaskContracts({
  publicPodBase = defaultPublicPodBase,
  privatePodBase = defaultPrivatePodBase,
} = {}) {
  const publicBase = normalizePodBase(publicPodBase)
  const privateBase = normalizePodBase(privatePodBase)
  const taskBase = `${publicBase}xpod-task-contracts/`
  const contract = (type, family, description, inputShape, outputResources) => ({
    uri: `${taskBase}${type}.ttl`,
    type: consensusTypes.TaskContract,
    taskType: type,
    family,
    target: publicBase,
    runner: "xpod-0.3",
    status: "available",
    description,
    inputShape,
    outputResources,
    idempotency: {
      keyFields: ["taskType", "input.resourceUri", "target"],
      required: true,
    },
  })

  return [
    contract(
      "consensus.schema.collect-source",
      "collection",
      "Fetch a public schema or vocabulary source and store source metadata plus provenance.",
      {
        resourceUri: `${publicBase}schema-sources/{sourceSlug}.ttl`,
        sourceUrl: "https://schema.example/vocab.ttl",
        crawlPolicy: "public-schema-only",
      },
      ["SchemaSource", "SchemaEvidence"],
    ),
    contract(
      "consensus.schema.extract-terms",
      "collection",
      "Extract classes, predicates, labels, examples, and provenance from a collected schema source.",
      {
        resourceUri: `${publicBase}schema-sources/{sourceSlug}.ttl`,
        sourceUri: `${publicBase}schema-sources/{sourceSlug}.ttl`,
      },
      ["SchemaTerm", "SchemaEvidence"],
    ),
    contract(
      "consensus.evidence.collect-usage",
      "collection",
      "Collect public usage evidence for a schema URI without copying private user conversations.",
      {
        schemaUri: "https://vocab.example/ns#Thing",
        evidenceSourceUri: `${publicBase}schema-sources/{sourceSlug}.ttl`,
      },
      ["SchemaEvidence"],
    ),
    contract(
      "consensus.sample.induce-modeling",
      "induction",
      "Summarize a private Consensus product conversation into a sanitized ModelingSample.",
      {
        conversationUri: `${privateBase}conversations/{conversation}.ttl`,
        responseUri: `${privateBase}responses/{response}.ttl`,
        policy: "sanitize-before-publication",
      },
      ["ModelingSample"],
    ),
    contract(
      "consensus.proposal.generate-descriptor",
      "induction",
      "Generate a descriptor proposal from modeling samples and schema evidence.",
      {
        sampleUri: `${publicBase}modeling-samples/{sample}.ttl`,
        candidateSchemaUris: ["https://vocab.example/ns#Thing"],
      },
      ["DescriptorProposal"],
    ),
    contract(
      "consensus.jury.vote-descriptor",
      "induction",
      "Ask an agent/model jury to vote on a descriptor proposal and field mapping.",
      {
        proposalUri: `${publicBase}descriptor-proposals/{proposal}.ttl`,
        juryProfile: "balanced",
      },
      ["JuryVote"],
    ),
    contract(
      "consensus.decision.aggregate",
      "induction",
      "Aggregate jury votes into a verified-community, rejected, or superseded decision.",
      {
        proposalUri: `${publicBase}descriptor-proposals/{proposal}.ttl`,
        voteUris: [`${publicBase}jury-votes/{vote}.ttl`],
      },
      ["ConsensusDecision"],
    ),
    contract(
      "consensus.catalog.publish-verified",
      "induction",
      "Expose verified-community decisions in the searchable Consensus catalog.",
      {
        decisionUri: `${publicBase}consensus-decisions/{decision}.ttl`,
      },
      ["PromotionRecord"],
    ),
  ]
}

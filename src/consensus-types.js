const consensusNamespace = "https://vocab.xpod.dev/consensus#"

const typeUri = (name) => `${consensusNamespace}${name}`

export const consensusTypes = {
  Conversation: typeUri("Conversation"),
  Response: typeUri("Response"),
  TaskContract: typeUri("TaskContract"),
  TaskRun: typeUri("TaskRun"),
  SchemaSource: typeUri("SchemaSource"),
  SchemaTerm: typeUri("SchemaTerm"),
  ModelingSample: typeUri("ModelingSample"),
  SchemaEvidence: typeUri("SchemaEvidence"),
  DescriptorProposal: typeUri("DescriptorProposal"),
  JuryVote: typeUri("JuryVote"),
  ConsensusDecision: typeUri("ConsensusDecision"),
  PromotionRecord: typeUri("PromotionRecord"),
}

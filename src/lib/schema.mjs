// Output contracts. Zod is the source of truth; the API receives a JSON Schema derived from it.
// Ranges and business rules are checked in code (rules.mjs), not trusted to the schema (PE 12).
import { z } from "zod";

export const INCIDENT_TYPES = ["collision", "flood", "fire", "glass", "theft", "illness", "injury", "dental", "other", "unknown"];
export const TREATMENT_SETTINGS = ["inpatient", "outpatient", "not_applicable", "unknown"];
export const RED_FLAGS = ["late_report", "amount_inconsistent", "vague_details", "document_mismatch", "possible_injection", "other"];
export const DOCUMENTS = [
  "claim_form", "photos", "driver_license", "vehicle_registration", "repair_quote", "police_report",
  "discharge_paper", "invoice", "itemized_bill", "prescription", "accident_report", "other",
];

export const ClaimExtraction = z.object({
  status: z.enum(["ok", "insufficient_evidence", "cannot_extract"])
    .describe("ok when the notice states what happened; insufficient_evidence when the event or its date is missing; cannot_extract when the text is not a claim notice"),
  incident_type: z.enum(INCIDENT_TYPES),
  treatment_setting: z.enum(TREATMENT_SETTINGS).describe("health claims only; not_applicable for vehicle claims"),
  incident_date: z.string().describe("YYYY-MM-DD, or the exact word unknown"),
  incident_location: z.string().describe("as written in the notice, or the exact word unknown"),
  amount_stated: z.boolean(),
  amount_claimed_vnd: z.number().int().describe("integer VND as stated by the claimant; 0 when amount_stated is false"),
  police_report: z.enum(["yes", "no", "unknown"]),
  injury_reported: z.enum(["yes", "no", "unknown"]),
  red_flags: z.array(z.object({ code: z.enum(RED_FLAGS), quote: z.string() })),
  evidence: z.array(z.object({ field: z.string(), quote: z.string() }))
    .describe("verbatim quotes from the notice supporting incident_date, incident_type and amount"),
  notes: z.string().describe("at most two sentences for the claims handler, or an empty string"),
}).strict();

export const CoverageDecision = z.object({
  relevant_quotes: z.array(z.object({ clause_id: z.string(), quote: z.string() }))
    .describe("written first: verbatim sentences from the provided clauses that bear on this claim"),
  decision: z.enum(["covered", "partially_covered", "not_covered", "insufficient_evidence"]),
  exclusions_triggered: z.array(z.string()).describe("clause ids of exclusions that apply"),
  open_questions: z.array(z.string()).describe("what a human adjuster must still check"),
  summary: z.string().describe("at most three sentences, Vietnamese, citing clause ids in brackets"),
}).strict();

const UNSUPPORTED = ["$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "format", "minItems", "maxItems"];

/** JSON Schema for output_config.format / strict tools: only keywords structured outputs accept. */
export function toApiSchema(zodSchema) {
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const out = {};
    for (const [k, v] of Object.entries(node)) if (!UNSUPPORTED.includes(k)) out[k] = walk(v);
    if (out.type === "object") out.additionalProperties = false;
    return out;
  };
  return walk(z.toJSONSchema(zodSchema));
}

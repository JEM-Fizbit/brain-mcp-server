/** Guidance only. No additional queries, retained questions, or automatic intake. */
export const verificationGuide = [
  "--- Evidence checks ---",
  "Answer straightforward facts from clear authority. Route live state to its owning system.",
  "For thin or clipped hits read the controlling passage. For consequential decisions, amounts or conflicting accounts check original evidence, conditions, dates and later corrections or withdrawal. Cite the decisive references together.",
  "On a miss try minimal alternate terms and authorised sources as appropriate. Search terms may reach an embedding provider. Do not repeat sensitive questions.",
  "Distinguish retrieval failure, conflicting evidence, wrong destination and a gap in a checked source set. Say what remains unknown if access or coverage is incomplete. For recurring failures propose a fictional regression case with expected answer, abstention or route. Never store questions or automatically ingest.",
  "During authorised revisions only, mark consequential statements with a unique <!-- [claim:id] [uses:parent-id] --> on the same line (repeat uses for each prerequisite, omit uses for roots). Keep IDs stable and preserve markers when editing. Place comments before trailing spaces or the final table delimiter. Link the original and note version, passage, qualification, independent origin and whether fact, inference, dispute or decision (owner and scope). On change, compare versions, identify changed IDs and use brain_trace_claims. Check unlinked conclusions too. Never auto-rewrite.",
].join("\n");

export function searchAdvice(count: number, clipped: boolean, capped: boolean): string {
  if (!count) return "No hit does not establish absence. Check the destination, then try minimal alternate terms or authorised originals. Report uncertainty if unresolved.";
  if (clipped || capped) return "Evidence may be incomplete. Use brain_read_file for the full passage before quoting values. Check exceptions and later changes.";
  return "";
}

/**
 * The one fail-closed approval state machine.
 *
 * Four scripts (render-keyframes, approve, approve-animatic, animatic) used to
 * carry four private copies of this ladder; one drifted copy would silently
 * weaken the fail-closed semantics that the whole release chain stands on.
 * The states and their order are part of the contract:
 *
 *   rejected                  a human rejected it — never a release candidate
 *   pending                   no human decision yet
 *   approved-without-binding  an approval record missing its hash/digest pins
 *   missing-render            approved, but the rendered artifact is absent
 *   stale-approval            the artifact (or its contracts) changed after approval
 *   approved                  byte-identical artifact bound to the current contracts
 */
export function approvalStatus({
  record,
  renderedExists = true,
  actualSha256 = null,
  /** Digest pins the record must carry to count as bound (e.g. shotPlanSha256). */
  recordedBindings = {},
  /** Current digests the record's pins must still match to stay approved. */
  currentBindings = {},
}) {
  if (record?.rejected) return 'rejected';
  if (!record?.approved) return 'pending';
  const unbound = !record.approvedSha256
    || Object.values(recordedBindings).some((value) => value === undefined || value === null);
  if (unbound) return 'approved-without-binding';
  if (!renderedExists) return 'missing-render';
  const stale = record.approvedSha256 !== actualSha256
    || Object.keys(currentBindings).some((key) => currentBindings[key] !== recordedBindings[key]);
  return stale ? 'stale-approval' : 'approved';
}

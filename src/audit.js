import { recordPattern, addressPattern } from './network.js';

// Match Python json.dumps(sort_keys=True, separators=(',', ':'), ensure_ascii=True).
export function canonical(value) {
  if (value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('Expected a safe integer');
    return String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value).replace(/[\u007f-\uffff]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    // Contract record and decision keys are ASCII.
    if (keys.some(key => /[^\x00-\x7f]/.test(key))) throw new Error('Unsupported non-ASCII record key');
    return '{' + keys.sort().map(key => canonical(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  throw new Error('Unsupported record value');
}

export async function commitment(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function parseClaimIds(text) {
  const ids = [...new Set(text.trim().split(/[\s,]+/).filter(Boolean))];
  if (!ids.length || ids.length > 20 || ids.some(id => !recordPattern.test(id))) throw new Error('Enter 1–20 unique lowercase claim IDs (64 hex characters), separated by spaces, commas or newlines.');
  return ids;
}

export async function auditClaim(id, read) {
  const claim = JSON.parse(await read('claim', id) || 'null');
  if (!claim || claim.id !== id) throw new Error('Claim missing or returned ID mismatch');
  if (!recordPattern.test(claim.policy_id)) throw new Error('Invalid policy ID');
  const policy = JSON.parse(await read('policy', claim.policy_id) || 'null');
  if (!policy || policy.id !== claim.policy_id) throw new Error('Policy missing or returned ID mismatch');
  const checks = {
    claim_id: id === await commitment([claim.buyer, claim.policy_id, claim.receipt_sha256, claim.listing_sha256]),
    policy_id: policy.id === await commitment([policy.sponsor, policy.url, policy.sha256]),
  };
  if (!claim.decision || !Number.isInteger(claim.attempts) || claim.attempts < 0 || claim.attempts > 3) throw new Error('Invalid claim review state');
  if (claim.attempts > 0) {
    checks.decision_sha256 = claim.decision_sha256 === await commitment([id, claim.attempts, claim.decision]);
  } else if (claim.decision.status !== 'SUBMITTED' || claim.decision_sha256) {
    throw new Error('Invalid unreviewed claim');
  }
  return { id, status: claim.decision.status, integrity: Object.values(checks).every(Boolean) ? 'MATCH' : 'MISMATCH', checks, claim, policy };
}

export async function createAudit({ address, ids, read, now = () => new Date().toISOString() }) {
  if (!addressPattern.test(address)) throw new Error('Invalid contract address');
  // Validate also for callers other than the UI.
  ids = parseClaimIds(ids.join('\n'));
  const entries = [];
  // Sequential reads keep RPC load bounded; cache a shared policy per report.
  const policies = new Map();
  const cachedRead = (kind, id) => {
    if (kind !== 'policy') return read(kind, id);
    if (!policies.has(id)) policies.set(id, Promise.resolve().then(() => read(kind, id)));
    return policies.get(id);
  };
  const startedAt = now();
  for (const id of ids) {
    try { entries.push(await auditClaim(id, cachedRead)); }
    catch (error) { entries.push({ id, integrity: 'ERROR', error: error.message }); }
  }
  return {
    schema: 'rebateproof-audit/v1', chainId: 61999, contract: address,
    stateVariant: 'latest-final', startedAt, completedAt: now(),
    scope: 'Stored ID and decision commitments only. Reads may span blocks. Does not verify source bytes, issuer provenance, payout or eligibility independently.',
    summary: { total: entries.length, matched: entries.filter(e => e.integrity === 'MATCH').length, mismatched: entries.filter(e => e.integrity === 'MISMATCH').length, errors: entries.filter(e => e.integrity === 'ERROR').length },
    entries,
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, commitment, parseClaimIds, auditClaim, createAudit } from '../src/audit.js';

async function fixture() {
  const policy = { sponsor: '0x' + 'a'.repeat(40), url: 'https://example.com/policy.json', sha256: 'b'.repeat(64), rules: {} };
  policy.id = await commitment([policy.sponsor, policy.url, policy.sha256]);
  const claim = { buyer: '0x' + 'c'.repeat(40), policy_id: policy.id, receipt_sha256: 'd'.repeat(64), listing_sha256: 'e'.repeat(64), attempts: 1, decision: { status: 'ELIGIBLE', rebate_minor: 15000, clauses: { '1.model': true } } };
  claim.id = await commitment([claim.buyer, claim.policy_id, claim.receipt_sha256, claim.listing_sha256]);
  claim.decision_sha256 = await commitment([claim.id, claim.attempts, claim.decision]);
  return { policy, claim, read: async kind => JSON.stringify(kind === 'claim' ? claim : policy) };
}

test('canonical serialization matches Python unicode and sorted-key behavior', async () => {
  assert.equal(canonical({ z: 'café 😀\x7f', a: [true, null, 15000] }), '{"a":[true,null,15000],"z":"caf\\u00e9 \\ud83d\\ude00\\u007f"}');
  assert.throws(() => canonical({ amount: 1.5 }), /safe integer/);
  assert.throws(() => canonical({ amount: Number.MAX_SAFE_INTEGER + 1 }), /safe integer/);
  // Independently generated with Python hashlib.sha256(json.dumps(...).encode()).
  assert.equal(await commitment({ z: 'café 😀\x7f', a: [true, null, 15000] }), 'bcf99034f3b5aed8c68371b56e0d9ab270c39fe1b163399994aad969aea8e090');
});

test('claim input is bounded, deduplicated and validated', () => {
  const id = 'a'.repeat(64);
  assert.deepEqual(parseClaimIds(` ${id},\n${id} `), [id]);
  for (const input of ['', 'bad', 'A'.repeat(64), Array.from({ length: 21 }, (_, n) => n.toString(16).padStart(64, '0')).join('\n')]) assert.throws(() => parseClaimIds(input));
});

test('intact records match; tampered decisions, policy and claim commitments fail', async () => {
  const f = await fixture();
  assert.equal((await auditClaim(f.claim.id, f.read)).integrity, 'MATCH');
  f.claim.decision.rebate_minor = 999;
  let result = await auditClaim(f.claim.id, f.read);
  assert.equal(result.integrity, 'MISMATCH');
  assert.equal(result.checks.decision_sha256, false);
  f.claim.buyer = '0x' + 'f'.repeat(40);
  f.policy.url = 'https://example.com/changed.json';
  result = await auditClaim(f.claim.id, f.read);
  assert.equal(result.checks.claim_id, false);
  assert.equal(result.checks.policy_id, false);
});

test('unreviewed claims are explicit and do not invent decision verification', async () => {
  const f = await fixture();
  f.claim.attempts = 0; f.claim.decision = { status: 'SUBMITTED' }; delete f.claim.decision_sha256;
  const result = await auditClaim(f.claim.id, f.read);
  assert.equal(result.integrity, 'MATCH');
  assert.equal('decision_sha256' in result.checks, false);
  f.claim.decision.status = 'ELIGIBLE';
  await assert.rejects(auditClaim(f.claim.id, f.read), /unreviewed/);
});

test('missing, wrong-ID and malformed records never pass', async () => {
  const f = await fixture();
  await assert.rejects(auditClaim(f.claim.id, async () => ''), /missing/);
  await assert.rejects(auditClaim('0'.repeat(64), f.read), /mismatch/);
  await assert.rejects(auditClaim(f.claim.id, async () => '{'), SyntaxError);
  f.policy.id = '0'.repeat(64);
  await assert.rejects(auditClaim(f.claim.id, f.read), /mismatch/);
});

test('batch isolates failures, caches policies, retains raw records and metadata', async () => {
  const f = await fixture(); let reads = 0;
  const second = structuredClone(f.claim);
  second.receipt_sha256 = 'f'.repeat(64);
  second.id = await commitment([second.buyer, second.policy_id, second.receipt_sha256, second.listing_sha256]);
  second.decision_sha256 = await commitment([second.id, second.attempts, second.decision]);
  const report = await createAudit({ address: '0x' + 'a'.repeat(40), ids: [f.claim.id, '0'.repeat(64), second.id], now: () => '2026-11-30T00:00:00.000Z', read: async (kind, id) => {
    if (kind === 'policy') { reads++; return JSON.stringify(f.policy); }
    if (id === f.claim.id) return JSON.stringify(f.claim);
    if (id === second.id) return JSON.stringify(second);
    throw new Error('RPC unavailable');
  } });
  assert.deepEqual(report.summary, { total: 3, matched: 2, mismatched: 0, errors: 1 });
  assert.equal(reads, 1);
  assert.deepEqual(report.entries[0].claim, f.claim);
  assert.equal(report.entries[1].error, 'RPC unavailable');
  assert.equal(report.stateVariant, 'latest-final');
  assert.equal(report.completedAt, '2026-11-30T00:00:00.000Z');
  await assert.rejects(createAudit({ address: 'bad', ids: [f.claim.id], read: f.read }), /address/);
});

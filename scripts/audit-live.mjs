import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createClient } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';
import { createAudit } from '../src/audit.js';

const deployment = JSON.parse(await readFile(new URL('../public/deployment.json', import.meta.url)));
const client = createClient({ chain: studionet });
assert.equal(await client.getChainId(), deployment.chainId);
const report = await createAudit({
  address: deployment.address,
  ids: deployment.claims.map(claim => claim.id),
  read: (kind, id) => client.readContract({
    address: deployment.address, functionName: `get_${kind}`,
    args: [id], transactionHashVariant: 'latest-final',
  }),
});
console.log(JSON.stringify(report, null, 2));
assert.equal(report.summary.matched, deployment.claims.length, 'All demo commitments must match');
for (const expected of deployment.claims) {
  const entry = report.entries.find(entry => entry.id === expected.id);
  assert.equal(entry.status, expected.status);
  assert.equal(entry.claim.decision.rebate_minor, expected.rebateMinor);
}

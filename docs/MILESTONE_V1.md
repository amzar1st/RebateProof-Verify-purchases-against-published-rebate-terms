# RebateProof v1 — claim audit dashboard and verifiable reports

## Comparison baseline

Pre-update repository head: [`3591905ccee718cdd69296d6c7377aeea89c2b14`](https://github.com/amzar1st/RebateProof-Verify-purchases-against-published-rebate-terms/commit/3591905ccee718cdd69296d6c7377aeea89c2b14).
This pins the code present before this update; it does not establish which snapshot stewards reviewed when accepting the original Project.

| Area | Baseline | v1 change |
| --- | --- | --- |
| Chain inspection | Read one claim or policy and show its stored fields | Audit up to 20 unique claims with linked policies in one report |
| Integrity | Display stored decision hash in raw JSON | Recompute claim ID, policy ID and reviewed decision SHA-256 locally using Python-compatible canonical JSON |
| Failures | One-record read error | Per-claim errors and mismatches; successful entries remain available |
| Review evidence | Manual inspection | Download JSON with raw records, check results, contract, chain ID and read timestamps |
| Network reads | Per-record form | Sequential bounded reads and shared policy cache per report |
| Regression checks | Existing contract and network tests | Six new audit tests and GitHub Actions running tests, build and deployment preservation assertions |

## Preserved deployment

- Network: StudioNet, chain 61999.
- Contract: [`0x6FaD6B937A12baA48F1888433cfC9867D2cC85D5`](https://explorer-studio.genlayer.com/address/0x6FaD6B937A12baA48F1888433cfC9867D2cC85D5).
- Python source SHA-256: `d268bc9b3c2bef2303807dff34c4be6daab0ff61aba7a072ac9ca6767edbf9d1`.
- `contracts/rebate_proof.py`, `public/deployment.json`, fixture documents and existing network configuration are unchanged in this update.
- No new contract, chain writes or redeployment. This PR does not publish the updated hosted frontend.

## Validation

On 2026-11-30:

- `npm test`: 12 Python tests and 10 Node tests passed (six new audit tests).
- `npm run build`: passed; Vite reports the SDK-containing bundle exceeds its 500 kB advisory threshold.
- `node scripts/audit-live.mjs`: reads finalized demo claims and policies, checks chain ID and commitments, and asserts expected decisions and amounts. Both entries matched.
- [Recorded live audit JSON](evidence/v1-audit.json) contains exact start/end UTC timestamps, raw returned records and check results. This is a point-in-time capture, not a guarantee of future RPC availability.
- Deployed source byte equality and SHA-256 were checked against the unchanged local source using `scripts/verify-live.mjs`.
- Browser interaction was not tested in this execution environment. The pure audit module and production compilation were tested.

Reproduce the live capture:

```sh
npm ci --ignore-scripts
npm test
npm run build
node scripts/audit-live.mjs > audit-report.json
node scripts/verify-live.mjs
```

## Review flow

Run `npm run dev`, open **Claim audit report**, click **Load demo claims**, then **Audit claims**. Expect ELIGIBLE and INELIGIBLE rows with MATCH commitment results. Download the JSON and inspect the three booleans in each entry's `checks`. Enter a nonexistent 64-character claim ID alongside a valid ID: the valid result remains and the missing record produces an ERROR entry. Editing inputs disables export until a fresh report completes.

## Verification limits

MATCH checks consistency of stored commitments and their stored inputs, not independent correctness of eligibility or provenance. The audit does not fetch source document bytes, verify policy rules against the source hash, recalculate decisions or prove payments. An unreviewed SUBMITTED claim has no decision hash to check. Finalized reads may span blocks; exports are not atomic historical snapshots. Reports contain public on-chain buyer addresses and evidence URLs. No real-user traction or new payout integration is claimed.

## Suggested submission

Title: RebateProof v1 — Batch Claim Audits & Verifiable Reports

Changes & Improvements (under 1,000 characters):

Added a claim audit dashboard for the existing RebateProof deployment. Users can inspect up to 20 finalized claims with linked policies, recompute claim IDs, policy IDs and reviewed decision SHA-256 commitments, and download a timestamped JSON report containing raw records and per-check results. The workflow isolates missing records and RPC failures, caches shared policies, and clears stale reports when inputs change. Added six audit regression tests, a reproducible live audit script and CI checks. All 22 tests and the production build passed; live reads of both demo claims matched their stored commitments. The contract source, deployment configuration and address remain unchanged. This is a frontend and audit-tooling update; the PR does not publish the hosted dashboard. Baseline, validation and limits are documented for steward review.

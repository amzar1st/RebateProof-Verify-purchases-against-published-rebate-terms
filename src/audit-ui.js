import { createAudit, parseClaimIds } from './audit.js';

export function installAudit(client, deployment) {
  const form = document.getElementById('audit');
  const status = document.getElementById('audit-status');
  const results = document.getElementById('audit-results');
  const download = document.getElementById('audit-download');
  let report;
  let run = 0;
  const clear = () => { run++; report = undefined; download.disabled = true; results.replaceChildren(); status.textContent = ''; };
  form.addEventListener('input', clear);
  document.getElementById('audit-demo').addEventListener('click', () => {
    clear();
    form.elements.ids.value = (deployment.claims ?? []).map(c => c.id).join('\n');
  });
  form.elements.address.value = deployment.address ?? '';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clear();
    const current = run;
    const address = form.elements.address.value.trim();
    try {
      const ids = parseClaimIds(form.elements.ids.value);
      status.textContent = 'Reading finalized claims and checking commitments…';
      const next = await createAudit({ address, ids, read: (kind, id) => client.readContract({ address, functionName: `get_${kind}`, args: [id], transactionHashVariant: 'latest-final' }) });
      if (current !== run) return;
      report = next;
      const table = document.createElement('table');
      const header = table.createTHead().insertRow();
      for (const label of ['Claim ID', 'Decision', 'Commitments']) { const cell = document.createElement('th'); cell.textContent = label; header.append(cell); }
      const body = table.createTBody();
      for (const entry of report.entries) {
        const row = body.insertRow();
        for (const value of [entry.id, entry.status ?? 'Unavailable', entry.error ?? entry.integrity]) row.insertCell().textContent = value;
      }
      results.append(table);
      const s = report.summary;
      status.textContent = `${s.total} claims: ${s.matched} commitment matches, ${s.mismatched} mismatches, ${s.errors} read or validation errors. Checked ${report.completedAt}.`;
      download.disabled = false;
    } catch (error) { if (current === run) status.textContent = error.message; }
  });
  download.addEventListener('click', () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'rebateproof-audit.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

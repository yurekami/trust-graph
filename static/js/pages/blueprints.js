import { api, toast } from '../api.js';

export async function render(container) {
  container.innerHTML = `
    <div class="page-header">
      <h1>Blueprint Pipeline</h1>
    </div>

    <!-- Section 1: Submit Blueprint -->
    <article style="margin-bottom:2rem;">
      <header><strong>Submit Blueprint</strong></header>
      <div class="form-grid">
        <label>
          Title
          <input type="text" id="bp-title" placeholder="e.g. Fundamental Theorem of Calculus" />
        </label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;">
          <label>
            Author
            <input type="text" id="bp-author" placeholder="Author name" />
          </label>
          <label>
            Domain
            <input type="text" id="bp-domain" placeholder="e.g. analysis, algebra" />
          </label>
        </div>
        <label>
          Format
          <select id="bp-format">
            <option value="markdown" selected>Markdown</option>
            <option value="latex">LaTeX</option>
            <option value="lean">Lean</option>
          </select>
        </label>
        <label>
          Blueprint Content
          <textarea id="bp-text" rows="12" placeholder="## Fundamental Theorem of Calculus
The definite integral of a function can be computed using antiderivatives.

## Formal Statement
\`\`\`lean
theorem ftc (f : ℝ → ℝ) (a b : ℝ) (hf : Continuous f) :
  ∫ x in a..b, f x = F b - F a := by sorry
\`\`\`"></textarea>
        </label>
      </div>
      <div style="display:flex;gap:0.75rem;margin-top:1rem;">
        <button class="secondary" id="bp-preview-btn">Preview</button>
        <button id="bp-submit-btn">Submit Blueprint</button>
      </div>

      <div id="bp-preview" style="display:none;margin-top:1.5rem;">
        <hr />
        <strong style="font-size:0.85rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;">Parsed Structure</strong>
        <div id="bp-preview-content" style="margin-top:0.75rem;"></div>
      </div>

      <div id="bp-result" style="display:none;margin-top:1.5rem;"></div>
    </article>

    <!-- Section 2: Formalization Status -->
    <article id="bp-formalize-section" style="display:none;margin-bottom:2rem;">
      <header><strong>Formalization Status</strong></header>
      <div id="bp-sections-list"></div>
    </article>

    <!-- Section 3: Canonization Queue -->
    <article>
      <header>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>Canonization Queue</strong>
          <button class="secondary outline" id="bp-queue-refresh" style="font-size:0.8rem;padding:0.3rem 0.75rem;">Refresh</button>
        </div>
      </header>

      <div id="bp-queue-table" style="overflow-x:auto;margin-bottom:1.5rem;">
        <p style="color:var(--color-text-muted);">Loading queue...</p>
      </div>

      <hr />
      <strong style="font-size:0.85rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;">Submit to Queue</strong>
      <div class="form-grid" style="margin-top:0.75rem;">
        <label>
          Blueprint ID
          <input type="text" id="canon-bp-id" placeholder="Blueprint ID" />
        </label>
        <label>
          Formal Code
          <textarea id="canon-formal-code" rows="6" placeholder="theorem ..."></textarea>
        </label>
        <label>
          Target Library
          <input type="text" id="canon-target-lib" value="mathlib" />
        </label>
      </div>
      <button id="canon-submit-btn" style="margin-top:1rem;">Submit to Queue</button>
    </article>
  `;

  const titleEl   = container.querySelector('#bp-title');
  const authorEl  = container.querySelector('#bp-author');
  const domainEl  = container.querySelector('#bp-domain');
  const formatEl  = container.querySelector('#bp-format');
  const textEl    = container.querySelector('#bp-text');
  const previewBtn      = container.querySelector('#bp-preview-btn');
  const submitBtn       = container.querySelector('#bp-submit-btn');
  const previewDiv      = container.querySelector('#bp-preview');
  const previewContent  = container.querySelector('#bp-preview-content');
  const resultDiv       = container.querySelector('#bp-result');
  const formalizeSection = container.querySelector('#bp-formalize-section');
  const sectionsList    = container.querySelector('#bp-sections-list');

  // Section 1 – Preview
  previewBtn.addEventListener('click', () => {
    const text = textEl.value.trim();
    if (!text) { toast('Enter blueprint content first', 'warning'); return; }
    const sections = parseSections(text);
    previewContent.innerHTML = `
      <div style="margin-bottom:0.5rem;font-size:0.9rem;">
        <strong>Title:</strong> ${escHtml(titleEl.value || '(untitled)')}
      </div>
      <div style="margin-bottom:0.75rem;font-size:0.9rem;">
        <strong>Sections found:</strong> ${sections.length}
      </div>
      ${sections.map(s => `
        <div style="display:flex;align-items:center;gap:0.5rem;padding:0.5rem 0;border-top:1px solid var(--color-border);">
          <span class="status-badge proposed">draft</span>
          <span style="font-size:0.875rem;">${escHtml(s)}</span>
        </div>
      `).join('')}
    `;
    previewDiv.style.display = 'block';
  });

  // Section 1 – Submit
  submitBtn.addEventListener('click', async () => {
    const text = textEl.value.trim();
    if (!text) { toast('Blueprint content is required', 'warning'); return; }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
    try {
      const result = await api.submitBlueprint({
        text,
        format: formatEl.value,
        title:  titleEl.value.trim(),
        author: authorEl.value.trim(),
        domain: domainEl.value.trim(),
      });
      renderBlueprintResult(result, resultDiv, sectionsList, formalizeSection);
      toast('Blueprint submitted', 'success');
    } catch (err) {
      toast(`Submit failed: ${err.message}`, 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Blueprint';
    }
  });

  // Section 2 – Formalize (delegated)
  sectionsList.addEventListener('click', async (e) => {
    if (!e.target.matches('.formalize-btn')) return;
    const id = e.target.dataset.id;
    e.target.disabled = true;
    e.target.textContent = 'Formalizing...';
    try {
      const result = await api.formalizeBlueprint(id);
      renderFormalizeResult(result, e.target.closest('.section-card'));
      toast('Section formalized', 'success');
    } catch (err) {
      toast(`Formalization failed: ${err.message}`, 'error');
      e.target.disabled = false;
      e.target.textContent = 'Formalize';
    }
  });

  // Section 3 – Queue helpers
  async function loadQueue() {
    const tableDiv = container.querySelector('#bp-queue-table');
    tableDiv.innerHTML = '<p style="color:var(--color-text-muted);">Loading...</p>';
    try {
      const data  = await api.getCanonicalizationQueue();
      const queue = Array.isArray(data) ? data : (data.items ?? data.queue ?? []);
      if (queue.length === 0) {
        tableDiv.innerHTML = '<p style="color:var(--color-text-muted);">Queue is empty.</p>';
        return;
      }
      tableDiv.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Blueprint ID</th>
              <th>Status</th>
              <th>Target Library</th>
              <th>Reviewer</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            ${queue.map(item => `
              <tr>
                <td><code style="font-size:0.8rem;">${escHtml(String(item.blueprint_id ?? item.id ?? '—'))}</code></td>
                <td>${canonStatusBadge(item.status)}</td>
                <td>${escHtml(item.target_library ?? '—')}</td>
                <td>${escHtml(item.reviewer ?? '—')}</td>
                <td style="font-size:0.8rem;color:var(--color-text-muted);">${escHtml(item.review_notes ?? '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } catch (err) {
      tableDiv.innerHTML = `<p style="color:var(--color-refuted-text);">Failed to load queue: ${escHtml(err.message)}</p>`;
    }
  }

  container.querySelector('#bp-queue-refresh').addEventListener('click', loadQueue);

  container.querySelector('#canon-submit-btn').addEventListener('click', async () => {
    const bpId      = container.querySelector('#canon-bp-id').value.trim();
    const formalCode = container.querySelector('#canon-formal-code').value.trim();
    const targetLib  = container.querySelector('#canon-target-lib').value.trim() || 'mathlib';
    if (!bpId || !formalCode) { toast('Blueprint ID and formal code are required', 'warning'); return; }
    const btn = container.querySelector('#canon-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    try {
      await api.submitCanonicalization({ blueprint_id: bpId, formal_code: formalCode, target_library: targetLib });
      toast('Submitted to canonization queue', 'success');
      await loadQueue();
    } catch (err) {
      toast(`Submit failed: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit to Queue';
    }
  });

  await loadQueue();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderBlueprintResult(result, resultDiv, sectionsList, formalizeSection) {
  const sections = result.sections ?? [];
  resultDiv.style.display = 'block';
  resultDiv.innerHTML = `
    <hr />
    <strong style="font-size:0.85rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;">Submitted Blueprint</strong>
    <div style="margin-top:0.75rem;">
      <div style="margin-bottom:0.4rem;font-size:0.9rem;"><strong>ID:</strong> <code>${escHtml(String(result.id ?? '—'))}</code></div>
      <div style="margin-bottom:0.4rem;font-size:0.9rem;"><strong>Title:</strong> ${escHtml(result.title ?? '—')}</div>
      <div style="font-size:0.9rem;"><strong>Sections:</strong> ${sections.length}</div>
    </div>
  `;

  if (sections.length === 0) return;

  formalizeSection.style.display = 'block';
  sectionsList.innerHTML = sections.map(s => `
    <div class="section-card" style="background:var(--color-surface-3);border:1px solid var(--color-border);border-radius:var(--radius-sm);padding:1rem;margin-bottom:0.75rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:0.5rem;">
          ${sectionStatusBadge(s.status ?? 'draft')}
          <span style="font-weight:500;font-size:0.9rem;">${escHtml(s.heading ?? s.title ?? `Section ${s.id}`)}</span>
        </div>
        <button class="formalize-btn secondary outline" data-id="${escHtml(String(result.id))}" style="font-size:0.8rem;padding:0.3rem 0.75rem;">
          Formalize
        </button>
      </div>
      <div class="formal-output" style="display:none;margin-top:0.75rem;"></div>
    </div>
  `).join('');
}

function renderFormalizeResult(result, card) {
  const formalCode = result.formal_code ?? result.code ?? JSON.stringify(result, null, 2);
  const badgeEl = card.querySelector('.status-badge');
  if (badgeEl) {
    badgeEl.className = 'status-badge verified';
    badgeEl.textContent = 'formalized';
  }
  const formalOutput = card.querySelector('.formal-output');
  formalOutput.style.display = 'block';
  formalOutput.innerHTML = `<pre><code>${escHtml(formalCode)}</code></pre>`;
  const btn = card.querySelector('.formalize-btn');
  if (btn) btn.remove();
}

function sectionStatusBadge(status) {
  if (status === 'canonized') {
    return `<span class="status-badge" style="background:var(--color-verified-bg);color:#a78bfa;">canonized</span>`;
  }
  const cls = status === 'formalized' ? 'verified' : 'proposed';
  const label = status === 'formalized' ? 'formalized' : 'draft';
  return `<span class="status-badge ${cls}">${escHtml(label)}</span>`;
}

function canonStatusBadge(status) {
  const styles = {
    PENDING:    'background:#1f2937;color:#9ca3af;',
    IN_REVIEW:  'background:#0c2a3d;color:#67e8f9;',
    APPROVED:   'background:var(--color-verified-bg);color:var(--color-verified-text);',
    REJECTED:   'background:var(--color-refuted-bg);color:var(--color-refuted-text);',
    INTEGRATED: 'background:#1e1a3d;color:#c4b5fd;',
  };
  const style = styles[status] ?? styles.PENDING;
  return `<span style="display:inline-flex;align-items:center;padding:0.15rem 0.6rem;border-radius:999px;font-size:0.75rem;font-weight:600;${style}">${escHtml(status ?? 'PENDING')}</span>`;
}

function parseSections(text) {
  return text
    .split('\n')
    .filter(l => /^#{1,3}\s+/.test(l))
    .map(l => l.replace(/^#{1,3}\s+/, '').trim())
    .filter(Boolean);
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

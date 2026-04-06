import { api, toast } from '../api.js';

const EXAMPLES = [
  {
    label: 'Maximize a sum',
    verifier: `def check(result, stdout):
    # Return (passed: bool, score: float, details: str)
    if isinstance(result, (int, float)) and result > 0:
        return True, float(result), f"Value: {result}"
    return False, 0.0, "Invalid result"`,
    programs: `RESULT = 1 + 1
---
RESULT = 2 * 3
---
RESULT = sum(range(10))`,
  },
  {
    label: 'Find large prime',
    verifier: `def check(result, stdout):
    if not isinstance(result, int) or result < 2:
        return False, 0.0, "Not a valid integer"
    for i in range(2, int(result**0.5) + 1):
        if result % i == 0:
            return False, 0.0, f"{result} is not prime"
    return True, float(result), f"Prime: {result}"`,
    programs: `RESULT = 7
---
RESULT = 97
---
RESULT = 1009`,
  },
  {
    label: 'Optimal packing',
    verifier: `def check(result, stdout):
    # Score = total items packed without exceeding capacity 10
    if not isinstance(result, list):
        return False, 0.0, "Expected a list"
    total = sum(result)
    if total > 10:
        return False, 0.0, f"Over capacity: {total}"
    return True, float(total), f"Packed: {total}"`,
    programs: `RESULT = [1, 2, 3]
---
RESULT = [4, 4, 2]
---
RESULT = [3, 3, 3]`,
  },
];

export async function render(container) {
  container.innerHTML = `
    <div class="page-header">
      <h1>Construction Search</h1>
    </div>

    <div style="display:grid;grid-template-columns:1fr 280px;gap:1.5rem;align-items:start;">
      <div>
        <!-- Section 1: Configure Search -->
        <article style="margin-bottom:1.5rem;">
          <header><strong>Configure Search</strong></header>
          <div class="form-grid">
            <label>
              Verifier Function
              <textarea id="cs-verifier" rows="8" style="font-family:monospace;font-size:0.85rem;"
                placeholder="def check(result, stdout):&#10;    ..."></textarea>
            </label>
            <label>
              Initial Programs <span style="color:var(--color-text-muted);font-weight:400;font-size:0.8rem;">(separate blocks with ---)</span>
              <textarea id="cs-programs" rows="8" style="font-family:monospace;font-size:0.85rem;"
                placeholder="RESULT = 1 + 1&#10;---&#10;RESULT = 2 * 3"></textarea>
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1rem;">
              <label>
                Max Iterations
                <input type="number" id="cs-max-iter" value="5" min="1" max="100" />
              </label>
              <label>
                Population Size
                <input type="number" id="cs-pop-size" value="10" min="1" max="200" />
              </label>
              <label>
                Temperature <span id="cs-temp-val" style="color:var(--color-primary-light);">0.8</span>
                <input type="range" id="cs-temperature" min="0" max="1" step="0.05" value="0.8"
                       style="margin-top:0.4rem;" />
              </label>
            </div>
          </div>
          <button id="cs-run-btn" style="margin-top:1rem;">Run Search</button>
        </article>

        <!-- Section 2: Live Results -->
        <article id="cs-results-section" style="display:none;margin-bottom:1.5rem;">
          <header><strong>Live Results</strong></header>
          <div style="display:flex;align-items:center;gap:2rem;margin-bottom:1rem;flex-wrap:wrap;">
            <div style="text-align:center;">
              <div id="cs-best-score" style="font-size:2.5rem;font-weight:700;color:var(--color-primary-light);line-height:1;">—</div>
              <div style="font-size:0.75rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-top:0.2rem;">Best Score</div>
            </div>
            <div style="text-align:center;">
              <div id="cs-iterations" style="font-size:2rem;font-weight:700;color:var(--color-text);line-height:1;">—</div>
              <div style="font-size:0.75rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-top:0.2rem;">Iterations</div>
            </div>
            <div style="text-align:center;">
              <div id="cs-total-eval" style="font-size:2rem;font-weight:700;color:var(--color-text);line-height:1;">—</div>
              <div style="font-size:0.75rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-top:0.2rem;">Evaluated</div>
            </div>
          </div>
          <div style="margin-bottom:1rem;">
            <div style="font-size:0.8rem;color:var(--color-text-muted);margin-bottom:0.4rem;text-transform:uppercase;letter-spacing:0.05em;">Best Program</div>
            <pre id="cs-best-program" style="margin:0;"><code style="color:var(--color-text-muted);">—</code></pre>
          </div>
          <div id="cs-population-table" style="overflow-x:auto;"></div>
        </article>

        <!-- Section 3: Lineage Viewer -->
        <article id="cs-lineage-section" style="display:none;">
          <header>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>Lineage Viewer</strong>
              <button class="secondary outline" id="cs-lineage-close" style="font-size:0.8rem;padding:0.3rem 0.75rem;">Close</button>
            </div>
          </header>
          <div id="cs-lineage-content"></div>
        </article>
      </div>

      <!-- Section 4: Quick Examples -->
      <aside>
        <article>
          <header><strong>Quick Examples</strong></header>
          <div id="cs-examples-list"></div>
        </article>
      </aside>
    </div>

    <!-- Spinner overlay (shown during search) -->
    <div id="cs-spinner" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:500;display:none;align-items:center;justify-content:center;">
      <div style="background:var(--color-surface-2);border:1px solid var(--color-border);border-radius:var(--radius-lg);padding:2rem 3rem;text-align:center;">
        <div class="spinner" style="width:36px;height:36px;border:3px solid var(--color-border);border-top-color:var(--color-primary-light);border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto 1rem;"></div>
        <div style="color:var(--color-text-muted);">Running search...</div>
      </div>
    </div>
    <style>@keyframes spin { to { transform: rotate(360deg); } }</style>
  `;

  // Temperature label
  const tempSlider = container.querySelector('#cs-temperature');
  const tempVal    = container.querySelector('#cs-temp-val');
  tempSlider.addEventListener('input', () => { tempVal.textContent = tempSlider.value; });

  // Quick examples
  const examplesList = container.querySelector('#cs-examples-list');
  examplesList.innerHTML = EXAMPLES.map((ex, i) => `
    <button class="secondary outline example-btn" data-idx="${i}"
            style="width:100%;text-align:left;margin-bottom:0.5rem;font-size:0.875rem;">
      ${escHtml(ex.label)}
    </button>
  `).join('');
  examplesList.addEventListener('click', (e) => {
    if (!e.target.matches('.example-btn')) return;
    const ex = EXAMPLES[Number(e.target.dataset.idx)];
    container.querySelector('#cs-verifier').value  = ex.verifier;
    container.querySelector('#cs-programs').value  = ex.programs;
    toast(`Loaded: ${ex.label}`, 'info');
  });

  // Run search
  container.querySelector('#cs-run-btn').addEventListener('click', async () => {
    const verifier        = container.querySelector('#cs-verifier').value.trim();
    const programsRaw     = container.querySelector('#cs-programs').value.trim();
    const max_iterations  = Number(container.querySelector('#cs-max-iter').value) || 5;
    const population_size = Number(container.querySelector('#cs-pop-size').value) || 10;
    const temperature     = Number(container.querySelector('#cs-temperature').value);

    if (!verifier || !programsRaw) {
      toast('Verifier function and initial programs are required', 'warning');
      return;
    }

    const initial_programs = programsRaw.split(/\n---\n/).map(s => s.trim()).filter(Boolean);

    showSpinner(container, true);
    try {
      const result = await api.runSearch({
        verifier_function: verifier,
        initial_programs,
        max_iterations,
        population_size,
        temperature,
      });
      renderResults(container, result);
      toast('Search complete', 'success');
    } catch (err) {
      toast(`Search failed: ${err.message}`, 'error');
    } finally {
      showSpinner(container, false);
    }
  });

  // Lineage close
  container.querySelector('#cs-lineage-close').addEventListener('click', () => {
    container.querySelector('#cs-lineage-section').style.display = 'none';
  });
}

// ── Rendering helpers ─────────────────────────────────────────────────────────

function renderResults(container, result) {
  const section = container.querySelector('#cs-results-section');
  section.style.display = 'block';

  const bestScore   = result.best_score    ?? result.score    ?? '—';
  const iterations  = result.iterations    ?? result.generation ?? '—';
  const totalEval   = result.total_evaluated ?? result.total   ?? '—';
  const bestProgram = result.best_program  ?? result.program  ?? '';

  container.querySelector('#cs-best-score').textContent  = typeof bestScore === 'number' ? bestScore.toFixed(4) : bestScore;
  container.querySelector('#cs-iterations').textContent  = iterations;
  container.querySelector('#cs-total-eval').textContent  = totalEval;
  container.querySelector('#cs-best-program').innerHTML  =
    `<code>${escHtml(bestProgram || '(none)')}</code>`;

  // Population table
  const population = result.population ?? result.candidates ?? [];
  const tableDiv   = container.querySelector('#cs-population-table');
  if (population.length === 0) {
    tableDiv.innerHTML = '';
    return;
  }
  tableDiv.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Score</th>
          <th>Generation</th>
          <th>Program</th>
          <th>Parent</th>
        </tr>
      </thead>
      <tbody>
        ${population.map((c, i) => `
          <tr>
            <td>${i + 1}</td>
            <td style="font-weight:600;color:var(--color-primary-light);">${typeof c.score === 'number' ? c.score.toFixed(4) : escHtml(String(c.score ?? '—'))}</td>
            <td>${escHtml(String(c.generation ?? '—'))}</td>
            <td>
              <code style="font-size:0.78rem;cursor:pointer;" class="lineage-trigger" data-id="${escHtml(String(c.id ?? i))}"
                    title="Click to view lineage">
                ${escHtml(truncate(c.program ?? c.code ?? '', 60))}
              </code>
            </td>
            <td style="font-size:0.8rem;color:var(--color-text-muted);">${escHtml(String(c.parent_id ?? '—'))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  tableDiv.addEventListener('click', async (e) => {
    const trigger = e.target.closest('.lineage-trigger');
    if (!trigger) return;
    const id = trigger.dataset.id;
    await loadLineage(container, id);
  });
}

async function loadLineage(container, id) {
  const section  = container.querySelector('#cs-lineage-section');
  const content  = container.querySelector('#cs-lineage-content');
  section.style.display = 'block';
  content.innerHTML = '<p style="color:var(--color-text-muted);">Loading lineage...</p>';
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const data     = await api.getLineage(id);
    const ancestry = data.ancestry ?? data.lineage ?? data.ancestors ?? (Array.isArray(data) ? data : []);
    if (ancestry.length === 0) {
      content.innerHTML = '<p style="color:var(--color-text-muted);">No lineage data available.</p>';
      return;
    }
    content.innerHTML = `
      <div style="position:relative;padding-left:2rem;">
        ${ancestry.map((ancestor, i) => `
          <div style="position:relative;margin-bottom:1rem;">
            <!-- vertical line -->
            ${i < ancestry.length - 1
              ? `<div style="position:absolute;left:-1.25rem;top:1.5rem;bottom:-1rem;width:2px;background:var(--color-border);"></div>`
              : ''}
            <!-- dot -->
            <div style="position:absolute;left:-1.6rem;top:0.9rem;width:10px;height:10px;border-radius:50%;background:var(--color-primary-light);border:2px solid var(--color-surface);"></div>
            <div style="background:var(--color-surface-2);border:1px solid var(--color-border);border-radius:var(--radius-sm);padding:0.75rem;">
              <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.5rem;flex-wrap:wrap;">
                <span style="font-size:0.75rem;color:var(--color-text-muted);">Gen ${escHtml(String(ancestor.generation ?? i))}</span>
                <span style="font-weight:600;color:var(--color-primary-light);">
                  Score: ${typeof ancestor.score === 'number' ? ancestor.score.toFixed(4) : escHtml(String(ancestor.score ?? '—'))}
                </span>
                ${ancestor.id ? `<code style="font-size:0.75rem;color:var(--color-text-muted);">id: ${escHtml(String(ancestor.id))}</code>` : ''}
              </div>
              <pre style="margin:0;"><code style="font-size:0.8rem;">${escHtml(ancestor.program ?? ancestor.code ?? '(no program)')}</code></pre>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } catch (err) {
    content.innerHTML = `<p style="color:var(--color-refuted-text);">Failed to load lineage: ${escHtml(err.message)}</p>`;
  }
}

function showSpinner(container, show) {
  const spinner = container.querySelector('#cs-spinner');
  spinner.style.display = show ? 'flex' : 'none';
  const runBtn = container.querySelector('#cs-run-btn');
  runBtn.disabled = show;
  runBtn.textContent = show ? 'Running...' : 'Run Search';
}

function truncate(str, max) {
  if (str.length <= max) return str;
  return str.slice(0, max) + '…';
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

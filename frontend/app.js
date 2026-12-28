const { esc, lvl, statusClass, num, date, store, toast, parseCsv, riskAction } = RG;
const TOKEN = 'rg_token';
const $ = id => document.getElementById(id);
let currentUser = null;
let meta = { platforms: ['Instagram'], threshold: 75, maxBatch: 500 };
let history = [], historySort = 'newest', batchRows = [];

const api = RG.makeApi(TOKEN, () => { toast('Session expired — please sign in again', 'error'); signOut(); });

// ---------- Feature derivation (mirrors backend/features.js for the live preview) ----------
const digitRatio = s => { const t = String(s || '').trim(); return t ? Math.round(([...t].filter(c => c >= '0' && c <= '9').length / [...t].length) * 100) / 100 : 0; };
function readForm() {
  const f = Object.fromEntries(new FormData($('profileForm')));
  const username = f.username.trim(), full = f.full_name.trim();
  return {
    raw: { platform: f.platform, username, full_name: full, bio: f.bio, profile_pic: +f.profile_pic, external_url: +f.external_url, private: +f.private, posts: +f.posts, followers: +f.followers, follows: +f.follows },
    features: {
      profile_pic: +f.profile_pic, nums_length_username: digitRatio(username), fullname_words: full ? full.split(/\s+/).length : 0,
      nums_length_fullname: digitRatio(full), name_eq_username: +(!!full && full.toLowerCase() === username.toLowerCase()),
      description_length: f.bio.trim().length, external_url: +f.external_url, private: +f.private, posts: +f.posts, followers: +f.followers, follows: +f.follows
    }
  };
}
function renderPreview() {
  const x = readForm().features;
  const items = [
    ['Profile picture', x.profile_pic ? 'Yes' : 'No', !x.profile_pic],
    ['Username digits', Math.round(x.nums_length_username * 100) + '%', x.nums_length_username > 0.3],
    ['Name words', x.fullname_words, x.fullname_words === 0],
    ['Name digits', Math.round(x.nums_length_fullname * 100) + '%', x.nums_length_fullname > 0.3],
    ['Name = username', x.name_eq_username ? 'Yes' : 'No', !!x.name_eq_username],
    ['Bio length', x.description_length, x.description_length === 0],
    ['External URL', x.external_url ? 'Yes' : 'No', false],
    ['Private', x.private ? 'Yes' : 'No', false],
    ['Posts', num(x.posts), x.posts === 0],
    ['Followers', num(x.followers), false],
    ['Following', num(x.follows), x.follows >= 100 && x.follows > 5 * Math.max(x.followers, 1)]
  ];
  $('featurePreview').innerHTML = items.map(([k, v, w]) => `<div class="feature${w ? ' warn' : ''}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
}

const EXAMPLES = {
  fake: { platform: 'Instagram', username: 'free_followers_88231', full_name: '', bio: '', posts: 1, followers: 12, follows: 3400, profile_pic: 0, external_url: 1, private: 0 },
  real: { platform: 'Instagram', username: 'jane.doe.studio', full_name: 'Jane Doe', bio: 'Photographer & small business owner. Hyderabad.', posts: 214, followers: 3400, follows: 420, profile_pic: 1, external_url: 1, private: 0 }
};
function fillExample(kind) {
  const f = $('profileForm');
  for (const [k, v] of Object.entries(EXAMPLES[kind])) f.elements[k].value = v;
  renderPreview();
}

// ---------- Result ----------
function renderResult(o, username) {
  const c = lvl(o.risk_level);
  const [title, detail] = riskAction(o.risk_level);
  $('result').className = '';
  $('result').innerHTML = `
    <div class="verdict">
      <div class="gauge ${c}" style="--s:${Math.max(0, Math.min(100, o.risk_score))}"><div><div><strong>${esc(o.risk_score)}</strong><small>of 100</small></div></div></div>
      <div>
        <span class="badge ${c}">${esc(o.risk_level)} risk</span>
        <h3>${esc(o.prediction)}</h3>
        <p class="muted small">@${esc(username)} · ${esc(o.platform)} · Profile #${esc(o.profile_id)}</p>
      </div>
    </div>
    <div class="callout ${c}"><div><b>${esc(title)}</b>${esc(detail)}</div></div>
    ${o.automated_report ? `<div class="callout"><div><b>Report #${esc(o.automated_report.id)} created</b>Queued as Pending for admin review.</div></div>` : ''}
    <div class="section-label">Evidence · ${o.explanation.length} signal${o.explanation.length === 1 ? '' : 's'}</div>
    <div class="evidence">${o.explanation.map(e => `<div class="ev ${esc(e.severity || 'none')}"><div><b>${esc(e.factor)}</b><p>${esc(e.detail)}</p></div></div>`).join('')}</div>`;
}

$('profileForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('analyzeBtn');
  const { raw } = readForm();
  btn.disabled = true; btn.textContent = 'Analyzing…';
  $('result').className = 'result-empty';
  $('result').innerHTML = '<div class="spinner"></div><div>Scoring 11 features…</div>';
  try {
    const o = await api('/api/analyze', { method: 'POST', body: raw });
    renderResult(o, raw.username);
    toast(`${o.risk_level} risk · ${o.risk_score}/100`);
  } catch (err) {
    $('result').className = 'result-empty';
    $('result').innerHTML = `<div><b style="color:var(--critical)">Analysis failed</b><br>${esc(err.message)}</div>`;
    toast(err.message, 'error');
  } finally { btn.disabled = false; btn.textContent = 'Analyze profile'; }
});

// ---------- Batch ----------
function loadCsvText(text, name) {
  batchRows = parseCsv(text);
  const tooMany = batchRows.length > meta.maxBatch;
  $('batchInfo').textContent = batchRows.length
    ? `${name}: ${batchRows.length} profiles loaded${tooMany ? ` — only the first ${meta.maxBatch} will be scanned` : ''}.`
    : `${name}: no rows found.`;
  if (tooMany) batchRows = batchRows.slice(0, meta.maxBatch);
  $('runBatch').disabled = !batchRows.length;
}
$('csvFile').addEventListener('change', async e => { const f = e.target.files[0]; if (f) loadCsvText(await f.text(), f.name); });
const dz = $('dropzone');
['dragenter', 'dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('drag'); }));
['dragleave', 'drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('drag'); }));
dz.addEventListener('drop', async e => { const f = e.dataTransfer.files[0]; if (f) loadCsvText(await f.text(), f.name); });
$('loadSample').addEventListener('click', async () => {
  const r = await fetch('/samples/sample_multi_platform_profiles.csv');
  if (!r.ok) return toast('Sample file not found', 'error');
  loadCsvText(await r.text(), 'Sample (8 platforms)');
});

$('runBatch').addEventListener('click', async () => {
  const btn = $('runBatch');
  btn.disabled = true; btn.textContent = 'Scanning…';
  $('batchResult').innerHTML = '<div class="card result-empty" style="min-height:160px"><div class="spinner"></div><div>Scoring profiles…</div></div>';
  try {
    const o = await api('/api/analyze/batch', { method: 'POST', body: { profiles: batchRows } });
    renderBatch(o);
    toast(`Scanned ${o.analysed} profiles`);
  } catch (err) {
    $('batchResult').innerHTML = `<div class="card"><b style="color:var(--critical)">Batch failed</b><p class="muted">${esc(err.message)}</p></div>`;
    toast(err.message, 'error');
  } finally { btn.disabled = false; btn.textContent = 'Run batch scan'; }
});

function renderBatch(o) {
  const s = o.summary, labelled = o.results.filter(r => r.expected);
  const correct = labelled.filter(r => (r.risk_score >= 50) === (r.expected === 'fake')).length;
  const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '—';
  const platRows = s.platforms.map(p => {
    const lab = o.results.filter(r => r.platform === p.platform && r.expected);
    const ok = lab.filter(r => (r.risk_score >= 50) === (r.expected === 'fake')).length;
    return `<tr><td><b>${esc(p.platform)}</b></td><td>${num(p.total)}</td><td>${num(p.fake)}</td><td>${num(p.highRisk)}</td><td class="mono">${p.avgScore}</td><td class="mono">${pct(ok, lab.length)}</td></tr>`;
  }).join('');
  $('batchResult').innerHTML = `
    <div class="stats" style="margin-top:16px">
      <div class="stat"><span>Profiles scanned</span><strong>${num(o.analysed)}</strong><small>Batch ${esc(o.batch_id)}</small></div>
      <div class="stat"><span>Flagged fake (≥50)</span><strong>${num(s.flaggedFake)}</strong><small>${pct(s.flaggedFake, o.analysed)} of batch</small></div>
      <div class="stat accent"><span>High risk (≥${meta.threshold})</span><strong>${num(s.highRisk)}</strong><small>Auto-reported to admins</small></div>
      <div class="stat"><span>Accuracy vs labels</span><strong>${labelled.length ? pct(correct, labelled.length) : '—'}</strong><small>${labelled.length ? `${labelled.length} labelled rows` : 'No “expected” column'}</small></div>
    </div>
    ${o.rejected ? `<div class="callout high"><div><b>${o.rejected} row(s) rejected</b>${o.errors.slice(0, 3).map(e => `Row ${e.row}: ${esc(e.error)}`).join(' · ')}</div></div>` : ''}
    <div class="card"><div class="card-head"><h3>By platform</h3></div>
      <div class="table-wrap"><table><thead><tr><th>Platform</th><th>Profiles</th><th>Flagged</th><th>High risk</th><th>Avg score</th><th>Accuracy</th></tr></thead><tbody>${platRows}</tbody></table></div></div>
    <div class="card"><div class="card-head"><h3>Results · highest risk first</h3><span class="chip">${num(o.results.length)}</span></div>
      <div class="table-wrap"><table><thead><tr><th>Profile</th><th>Platform</th><th>Score</th><th>Level</th><th>Top signal</th><th>Expected</th></tr></thead><tbody>
      ${o.results.map(r => `<tr class="row-${lvl(r.risk_level)}"><td><b>@${esc(r.username)}</b></td><td>${esc(r.platform)}</td><td class="score ${lvl(r.risk_level)}">${esc(r.risk_score)}</td><td><span class="badge ${lvl(r.risk_level)}">${esc(r.risk_level)}</span></td><td class="small">${esc(r.top_factor || '')}</td><td class="small">${r.expected ? esc(r.expected) + ((r.risk_score >= 50) === (r.expected === 'fake') ? ' ✓' : ' ✗') : '—'}</td></tr>`).join('')}
      </tbody></table></div></div>`;
}

// ---------- History ----------
async function loadHistory() {
  try {
    const [s, p] = await Promise.all([api('/api/stats'), api('/api/profiles')]);
    history = p;
    $('stats').innerHTML = `
      <div class="stat"><span>Profiles analysed</span><strong>${num(s.totalProfiles)}</strong></div>
      <div class="stat"><span>Flagged fake</span><strong>${num(s.flaggedFake)}</strong></div>
      <div class="stat accent"><span>High risk (≥${s.threshold})</span><strong>${num(s.highRisk)}</strong></div>
      <div class="stat"><span>Pending reports</span><strong>${num(s.pending)}</strong></div>`;
    renderHistory();
  } catch (e) { toast(e.message, 'error'); }
}
function renderHistory() {
  const q = $('historySearch').value.trim().toLowerCase(), plat = $('historyPlatform').value;
  let rows = history.filter(p => (!q || p.username.toLowerCase().includes(q)) && (!plat || p.platform === plat));
  if (historySort === 'risk') rows = rows.slice().sort((a, b) => b.risk_score - a.risk_score);
  $('historyBody').innerHTML = rows.length ? rows.map(p => `
    <tr class="row-${lvl(p.risk_level)}"><td><b>@${esc(p.username)}</b><div class="sub">${esc(p.full_name || '')}</div></td><td>${esc(p.platform)}</td>
    <td class="score ${lvl(p.risk_level)}">${esc(p.risk_score)}</td><td><span class="badge ${lvl(p.risk_level)}">${esc(p.risk_level)}</span></td>
    <td>${esc(p.prediction)}</td><td class="small muted">${date(p.created_at)}<div class="sub">by ${esc(p.created_by_username || '—')}</div></td></tr>`).join('')
    : `<tr><td colspan="6" class="empty">No profiles yet — analyse one or run a batch scan.</td></tr>`;
}
$('historySearch').addEventListener('input', renderHistory);
$('historyPlatform').addEventListener('change', renderHistory);
$('historySort').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  historySort = b.dataset.sort;
  $('historySort').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
  renderHistory();
});
$('refreshHistory').addEventListener('click', loadHistory);

// ---------- Reports ----------
async function loadReports() {
  try {
    const r = await api('/api/reports');
    $('reportsCount').textContent = `${r.length} total`;
    $('reportsBody').innerHTML = r.length ? r.map(x => `
      <tr><td class="mono">#${x.id}</td><td><b>@${esc(x.username)}</b><div class="sub">${esc(x.platform || '—')}</div></td>
      <td>${x.risk_score != null ? `<span class="score ${lvl(x.risk_level)}">${esc(x.risk_score)}</span> ` : ''}<span class="badge ${lvl(x.risk_level)}">${esc(x.risk_level || 'Unknown')}</span></td>
      <td class="truncate" title="${esc(x.reason)}">${esc(x.reason)}</td><td><span class="badge plain ${statusClass(x.status)}">${esc(x.status)}</span></td>
      <td class="small muted">${date(x.created_at)}</td></tr>`).join('')
      : `<tr><td colspan="6" class="empty">No reports yet.</td></tr>`;
  } catch (e) { toast(e.message, 'error'); }
}
$('reportForm').addEventListener('submit', async e => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  try { const o = await api('/api/reports', { method: 'POST', body }); toast(o.message); e.target.reset(); loadReports(); }
  catch (err) { toast(err.message, 'error'); }
});

// ---------- Navigation ----------
function showPane(name) {
  if (!document.getElementById('pane-' + name)) name = 'analyze';
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.pane === name));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + name));
  store.set('rg_pane', name);
  if (name === 'history') loadHistory();
  if (name === 'reports') loadReports();
}
$('tabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (t) showPane(t.dataset.pane); });
document.querySelectorAll('[data-example]').forEach(b => b.addEventListener('click', () => fillExample(b.dataset.example)));

// ---------- Auth ----------
function setAuthMode(mode) {
  const login = mode === 'login';
  $('loginForm').classList.toggle('hidden', !login);
  $('registerForm').classList.toggle('hidden', login);
  $('authTitle').textContent = login ? 'Sign in' : 'Create account';
  $('authSwitch').innerHTML = login ? 'New here? <button type="button" data-mode="register">Create an analyst account</button>' : 'Already registered? <button type="button" data-mode="login">Sign in</button>';
}
$('authSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setAuthMode(b.dataset.mode); });

function render() {
  const signedIn = !!currentUser;
  $('authScreen').classList.toggle('hidden', signedIn);
  $('app').classList.toggle('hidden', !signedIn);
  $('tabs').classList.toggle('hidden', !signedIn);
  $('userBox').innerHTML = signedIn ? `
    ${currentUser.role === 'admin' ? '<a class="btn btn-secondary btn-sm" href="/admin">Admin portal</a>' : ''}
    <span class="avatar">${esc(currentUser.username[0].toUpperCase())}</span>
    <span class="user-meta"><b>${esc(currentUser.username)}</b><span>${esc(currentUser.role)}</span></span>
    <button class="btn btn-ghost btn-sm" id="signOut">Sign out</button>` : '<a class="btn btn-ghost btn-sm" href="/admin">Admin portal</a>';
  if (signedIn) { $('signOut').onclick = () => { signOut(); toast('Signed out'); }; showPane(store.get('rg_pane') || 'analyze'); }
}
function signOut() { store.del(TOKEN); currentUser = null; render(); }

async function authSubmit(e, url, body, msgEl) {
  e.preventDefault();
  msgEl.textContent = ''; msgEl.className = 'msg';
  try {
    const j = await api(url, { method: 'POST', body });
    store.set(TOKEN, j.token); currentUser = j.user;
    e.target.reset(); render(); toast('Welcome, ' + j.user.username);
  } catch (err) { msgEl.textContent = err.message; msgEl.className = 'msg error'; }
}
$('loginForm').addEventListener('submit', e => { const f = new FormData(e.target); authSubmit(e, '/api/auth/login', { usernameOrEmail: f.get('identifier').trim(), password: f.get('password') }, $('loginMsg')); });
$('registerForm').addEventListener('submit', e => { const f = new FormData(e.target); authSubmit(e, '/api/auth/register', { username: f.get('username').trim(), email: f.get('email').trim(), password: f.get('password'), role: 'analyst' }, $('registerMsg')); });

// ---------- Init ----------
(async function init() {
  try { meta = { ...meta, ...(await api('/api/meta')) }; } catch { }
  const opts = meta.platforms.map(p => `<option>${esc(p)}</option>`).join('');
  $('platformSelect').innerHTML = opts; $('reportPlatform').innerHTML = opts;
  $('historyPlatform').innerHTML = '<option value="">All platforms</option>' + opts;
  $('profileForm').addEventListener('input', renderPreview);
  fillExample('fake');
  setAuthMode('login');
  if (store.get(TOKEN)) { try { currentUser = (await api('/api/auth/me')).user; } catch { store.del(TOKEN); } }
  render();
})();

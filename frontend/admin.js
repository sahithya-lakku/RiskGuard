const { esc, lvl, statusClass, num, date, store, toast } = RG;
const TOKEN = 'rg_admin_token';
const $ = id => document.getElementById(id);
const api = RG.makeApi(TOKEN, () => { toast('Session expired — please sign in again', 'error'); signOut(); });
const LEVELS = ['Critical', 'High', 'Medium', 'Low'];
const FEATURE_LABELS = {
  profile_pic: 'Profile picture', nums_length_username: 'Username digit ratio', fullname_words: 'Full-name words',
  nums_length_fullname: 'Full-name digit ratio', name_eq_username: 'Name equals username', description_length: 'Bio length',
  external_url: 'External URL', private: 'Private account', posts: 'Posts', followers: 'Followers', follows: 'Following'
};
let me = null, meta = { platforms: [], statuses: [] };
const queue = { offset: 0, limit: 25, total: 0, items: [] };
let reports = [];

function confirmAction({ title, text, accept = 'Confirm', danger = true }) {
  return new Promise(resolve => {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmAccept').textContent = accept;
    $('confirmAccept').className = danger ? 'btn btn-danger' : 'btn btn-primary';
    $('confirmIcon').textContent = danger ? '!' : '?';
    $('confirmBg').classList.remove('hidden');
    const finish = value => {
      $('confirmBg').classList.add('hidden');
      $('confirmAccept').onclick = null;
      $('confirmCancel').onclick = null;
      resolve(value);
    };
    $('confirmAccept').onclick = () => finish(true);
    $('confirmCancel').onclick = () => finish(false);
  });
}

// ---------- Auth ----------
$('adminLogin').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target), msg = $('adminMsg');
  msg.textContent = ''; msg.className = 'msg';
  try {
    const j = await api('/api/auth/admin/login', { method: 'POST', body: { usernameOrEmail: f.get('identifier').trim(), password: f.get('password') } });
    store.set(TOKEN, j.token); me = j.user; e.target.reset(); start();
  } catch (err) { msg.textContent = err.message; msg.className = 'msg error'; }
});
function signOut() { store.del(TOKEN); me = null; $('shell').classList.add('hidden'); $('loginScreen').classList.remove('hidden'); }

// ---------- Navigation ----------
function show(view) {
  if (!$('view-' + view)) view = 'overview';
  closeDrawer();
  document.querySelectorAll('.side-link[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.id === 'view-' + view));
  store.set('rg_admin_view', view);
  ({ overview: loadOverview, queue: loadQueue, reports: loadReports, users: loadUsers, model: loadModel })[view]();
  window.scrollTo({ top: 0 });
}
document.querySelector('.sidebar').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) show(b.dataset.view); });
document.addEventListener('click', e => {
  const g = e.target.closest('[data-goto]'); if (g) show(g.dataset.goto);
  if (e.target.closest('[data-refresh]')) show(store.get('rg_admin_view') || 'overview');
});

// ---------- Overview ----------
async function loadOverview() {
  try {
    const s = await api('/api/admin/overview');
    setCounts(s);
    const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
    $('kpis').innerHTML = `
      <div class="stat"><span>Profiles analysed</span><strong>${num(s.totalProfiles)}</strong><small>${s.platforms.length} platform(s)</small></div>
      <div class="stat"><span>Flagged fake</span><strong>${num(s.flaggedFake)}</strong><small>${pct(s.flaggedFake, s.totalProfiles)}% of all profiles</small></div>
      <div class="stat accent"><span>High risk (≥${s.threshold})</span><strong>${num(s.highRisk)}</strong><small>Needs admin attention</small></div>
      <div class="stat"><span>Pending reports</span><strong>${num(s.pending)}</strong><small>${num(s.reports)} reports total</small></div>
      <div class="stat"><span>Users</span><strong>${num(s.users)}</strong><small>Admins + analysts</small></div>`;
    const total = Object.values(s.byLevel).reduce((a, b) => a + b, 0);
    $('levelBar').innerHTML = total ? LEVELS.map(l => `<span style="width:${100 * s.byLevel[l] / total}%;background:var(--${lvl(l)})" title="${l}: ${s.byLevel[l]}"></span>`).join('') : '';
    $('levelLegend').innerHTML = LEVELS.map(l => `<span><i style="background:var(--${lvl(l)})"></i>${l} · <b>${num(s.byLevel[l])}</b></span>`).join('');
    const maxStatus = Math.max(1, ...Object.values(s.byStatus));
    $('statusBars').innerHTML = Object.entries(s.byStatus).map(([k, v]) => `
      <div class="bar-row"><span>${esc(k)}</span><div class="bar-track"><div class="bar-fill" style="width:${100 * v / maxStatus}%"></div></div><span class="num">${num(v)}</span></div>`).join('');
    $('topRisk').innerHTML = s.topRisk.length ? s.topRisk.map(p => `
      <tr class="clickable row-${lvl(p.risk_level)}" data-profile="${p.id}"><td><b>@${esc(p.username)}</b><div class="sub">${esc(p.platform)}</div></td>
      <td class="score ${lvl(p.risk_level)}">${esc(p.risk_score)}</td><td><span class="badge ${lvl(p.risk_level)}">${esc(p.risk_level)}</span></td></tr>`).join('')
      : '<tr><td class="empty">No profiles analysed yet.</td></tr>';
    $('platformTable').innerHTML = s.platforms.length ? s.platforms.map(p => `
      <tr><td><b>${esc(p.platform)}</b></td><td>${num(p.total)}</td>
      <td><div class="bar-row" style="grid-template-columns:1fr 70px;padding:0"><div class="bar-track"><div class="bar-fill" style="width:${pct(p.fake, p.total)}%;background:var(--high)"></div></div><span class="num">${num(p.fake)} · ${pct(p.fake, p.total)}%</span></div></td>
      <td>${num(p.highRisk)}</td><td class="mono">${p.avgScore}</td></tr>`).join('')
      : '<tr><td colspan="5" class="empty">No data yet.</td></tr>';
  } catch (e) { toast(e.message, 'error'); }
}
function setCounts(s) {
  const q = $('queueCount'), p = $('pendingCount');
  q.textContent = s.highRisk; q.classList.toggle('hidden', !s.highRisk);
  p.textContent = s.pending; p.classList.toggle('hidden', !s.pending);
}

// ---------- Risk queue ----------
async function loadQueue() {
  const params = new URLSearchParams({ sort: $('qSort').value, limit: queue.limit, offset: queue.offset });
  if ($('qLevel').value) params.set('level', $('qLevel').value);
  if ($('qPlatform').value) params.set('platform', $('qPlatform').value);
  if ($('qSearch').value.trim()) params.set('q', $('qSearch').value.trim());
  try {
    const r = await api('/api/admin/profiles?' + params);
    Object.assign(queue, { total: r.total, items: r.items });
    $('queueBody').innerHTML = r.items.length ? r.items.map(p => `
      <tr class="clickable row-${lvl(p.risk_level)}" data-profile="${p.id}">
        <td><b>@${esc(p.username)}</b><div class="sub">${esc(p.full_name || '—')}</div></td><td>${esc(p.platform)}</td>
        <td class="score ${lvl(p.risk_level)}">${esc(p.risk_score)}</td><td><span class="badge ${lvl(p.risk_level)}">${esc(p.risk_level)}</span></td>
        <td class="small">${esc(p.explanation?.[0]?.factor || '')}</td><td class="small">${esc(p.created_by_username || '—')}</td><td class="small muted">${date(p.created_at)}</td>
      </tr>`).join('') : '<tr><td colspan="7" class="empty">No profiles match these filters.</td></tr>';
    const end = Math.min(queue.offset + queue.limit, r.total);
    $('qInfo').textContent = r.total ? `Showing ${queue.offset + 1}–${end} of ${num(r.total)}` : '';
    $('qPrev').disabled = queue.offset === 0;
    $('qNext').disabled = end >= r.total;
  } catch (e) { toast(e.message, 'error'); }
}
let searchTimer;
$('qSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { queue.offset = 0; loadQueue(); }, 250); });
['qLevel', 'qPlatform', 'qSort'].forEach(id => $(id).addEventListener('change', () => { queue.offset = 0; loadQueue(); }));
$('qPrev').onclick = () => { queue.offset = Math.max(0, queue.offset - queue.limit); loadQueue(); };
$('qNext').onclick = () => { queue.offset += queue.limit; loadQueue(); };

// ---------- Profile drawer ----------
document.addEventListener('click', async e => {
  const row = e.target.closest('[data-profile]');
  if (!row) return;
  const id = Number(row.dataset.profile);
  let p = queue.items.find(x => x.id === id);
  if (!p) {
    try { p = (await api('/api/admin/profiles?limit=500&sort=risk')).items.find(x => x.id === id); } catch { }
  }
  if (p) openProfile(p);
});
function openProfile(p) {
  const c = lvl(p.risk_level);
  const caseStatus = p.case_status || 'Open';
  const accountStatus = p.account_status || 'Active';
  const accountAction = accountStatus === 'Active'
    ? `<button class="btn btn-secondary btn-sm" data-moderate-profile="${p.id}" data-action="block">Block account</button><button class="btn btn-secondary btn-sm" data-moderate-profile="${p.id}" data-action="suspend">Suspend account</button>`
    : `<button class="btn btn-primary btn-sm" data-moderate-profile="${p.id}" data-action="restore">Restore account</button>`;
  const fmt = (k, v) => k.startsWith('nums_length') ? Math.round(v * 100) + '%' : ['profile_pic', 'name_eq_username', 'external_url', 'private'].includes(k) ? (v ? 'Yes' : 'No') : num(v);
  openDrawer(`
    <div class="card-head"><div><span class="badge ${c}">${esc(p.risk_level)} risk</span><h2 style="margin-top:8px">@${esc(p.username)}</h2><p>${esc(p.full_name || 'No display name')} · ${esc(p.platform)}</p></div><button class="btn btn-ghost" data-close>✕</button></div>
    <div class="verdict"><div class="gauge ${c}" style="--s:${p.risk_score}"><div><div><strong>${esc(p.risk_score)}</strong><small>of 100</small></div></div></div>
      <div><h3>${esc(p.prediction)}</h3><p class="muted small">Profile #${p.id} · analysed ${date(p.created_at)} by ${esc(p.created_by_username || '—')}${p.batch_id ? ` · batch ${esc(p.batch_id)}` : ''}</p></div></div>
    <div class="section-label">Evidence</div>
    <div class="evidence">${(p.explanation || []).map(x => `<div class="ev ${esc(x.severity || 'none')}"><div><b>${esc(x.factor)}</b><p>${esc(x.detail)}</p></div></div>`).join('')}</div>
    <div class="section-label">Model input (11 features)</div>
    <div class="kv">${Object.entries(FEATURE_LABELS).map(([k, l]) => `<span>${l}</span><b>${esc(fmt(k, p[k]))}</b>`).join('')}</div>
    <div class="section-label">Moderation status</div>
    <div class="kv"><span>Case</span><b>${esc(caseStatus)}</b><span>Account</span><b>${esc(accountStatus)}</b></div>
    <label style="margin-top:14px">Admin note <textarea id="moderationNote" rows="3" maxlength="500" placeholder="Optional reason or audit note"></textarea></label>
    <div class="btn-row" style="margin-top:20px;flex-wrap:wrap;justify-content:flex-end">
      <button class="btn btn-primary btn-sm" data-moderate-profile="${p.id}" data-action="confirm_fake">Confirm fake</button>
      <button class="btn btn-secondary btn-sm" data-moderate-profile="${p.id}" data-action="dismiss">Dismiss case</button>
      ${accountAction}
      <button class="btn btn-danger btn-sm" data-delete-profile="${p.id}">Delete profile</button>
    </div>`);
}
function openDrawer(html) { $('drawer').innerHTML = html; $('drawer').classList.remove('hidden'); $('drawerBg').classList.remove('hidden'); }
function closeDrawer() { $('drawer').classList.add('hidden'); $('drawerBg').classList.add('hidden'); }
$('drawerBg').onclick = closeDrawer;
$('confirmBg').addEventListener('click', e => { if (e.target === $('confirmBg')) $('confirmCancel').click(); });
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  if (!$('confirmBg').classList.contains('hidden')) $('confirmCancel').click();
  else closeDrawer();
});
$('drawer').addEventListener('click', async e => {
  if (e.target.closest('[data-close]')) return closeDrawer();
  const moderate = e.target.closest('[data-moderate-profile]');
  if (moderate) {
    const action = moderate.dataset.action;
    const configs = {
      confirm_fake: { title: 'Confirm fake profile?', text: 'This marks the case as confirmed fake and updates linked reports. The stored profile is not deleted.', accept: 'Confirm fake', danger: true },
      dismiss: { title: 'Dismiss this case?', text: 'The case and linked reports will be marked as dismissed. No account action will be taken.', accept: 'Dismiss case', danger: false },
      block: { title: 'Block this account?', text: 'The account status will be blocked and linked reports marked as action taken.', accept: 'Block account', danger: true },
      suspend: { title: 'Suspend this account?', text: 'The account status will be suspended and linked reports marked as action taken.', accept: 'Suspend account', danger: true },
      restore: { title: 'Restore this account?', text: 'The account status will become active and the case reopened for review.', accept: 'Restore account', danger: false }
    };
    if (!await confirmAction(configs[action])) return;
    try {
      const note = $('moderationNote')?.value || '';
      const r = await api('/api/admin/profiles/' + moderate.dataset.moderateProfile + '/moderate', { method: 'PATCH', body: { action, note } });
      toast(r.message);
      closeDrawer();
      show(store.get('rg_admin_view') || 'queue');
    } catch (err) { toast(err.message, 'error'); }
    return;
  }
  const del = e.target.closest('[data-delete-profile]');
  if (del && await confirmAction({ title: 'Delete profile analysis?', text: 'This permanently removes the stored profile analysis. Reports that reference it are kept.', accept: 'Delete profile', danger: true })) {
    try { const r = await api('/api/admin/profiles/' + del.dataset.deleteProfile, { method: 'DELETE' }); toast(r.message); closeDrawer(); show(store.get('rg_admin_view') || 'queue'); }
    catch (err) { toast(err.message, 'error'); }
  }
});

// ---------- Reports ----------
async function loadReports() {
  try {
    const status = $('rStatus').value;
    reports = await api('/api/admin/reports' + (status ? '?status=' + encodeURIComponent(status) : ''));
    const open = reports.filter(r => !['Dismissed', 'Action Taken'].includes(r.status)).length;
    $('rInfo').textContent = `${reports.length} report(s) · ${open} open`;
    $('reportsBody').innerHTML = reports.length ? reports.map(r => `
      <tr class="row-${lvl(r.risk_level)}">
        <td class="mono">#${r.id}</td>
        <td><b>@${esc(r.username)}</b><div class="sub">${esc(r.platform || '—')}</div></td>
        <td>${r.risk_score != null ? `<span class="score ${lvl(r.risk_level)}">${esc(r.risk_score)}</span> ` : ''}<span class="badge ${lvl(r.risk_level)}">${esc(r.risk_level || 'Unknown')}</span></td>
        <td class="truncate" title="${esc(r.reason)}">${esc(r.reason)}${r.admin_note ? `<div class="sub">Note: ${esc(r.admin_note)}</div>` : ''}</td>
        <td><span class="chip">${esc(r.source || 'manual')}</span></td>
        <td class="small muted">${date(r.created_at)}<div class="sub">${esc(r.created_by_username || '')}</div></td>
        <td><select class="inline" data-report="${r.id}">${meta.statuses.map(s => `<option ${s === r.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
      </tr>`).join('') : '<tr><td colspan="7" class="empty">No reports.</td></tr>';
  } catch (e) { toast(e.message, 'error'); }
}
$('rStatus').addEventListener('change', loadReports);
$('reportsBody').addEventListener('change', async e => {
  const sel = e.target.closest('[data-report]'); if (!sel) return;
  try {
    await api('/api/admin/reports/' + sel.dataset.report, { method: 'PATCH', body: { status: sel.value } });
    toast(`Report #${sel.dataset.report} → ${sel.value}`);
    loadReports(); api('/api/admin/overview').then(setCounts).catch(() => { });
  } catch (err) { toast(err.message, 'error'); loadReports(); }
});

// ---------- Users ----------
async function loadUsers() {
  try {
    const users = await api('/api/admin/users');
    $('usersBody').innerHTML = users.map(u => `
      <tr><td><b>${esc(u.username)}</b>${u.id === me.id ? ' <span class="chip">you</span>' : ''}<div class="sub">${esc(u.email)}</div></td>
      <td><select class="inline" data-user-role="${u.id}" ${u.id === me.id ? 'disabled' : ''}>${['admin', 'analyst', 'user'].map(r => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
      <td>${num(u.analyses)}</td><td class="small muted">${date(u.created_at)}</td>
      <td style="text-align:right">${u.id === me.id ? '' : `<button class="btn btn-ghost btn-sm" data-user-delete="${u.id}" data-name="${esc(u.username)}">Remove</button>`}</td></tr>`).join('');
  } catch (e) { toast(e.message, 'error'); }
}
$('usersBody').addEventListener('change', async e => {
  const sel = e.target.closest('[data-user-role]'); if (!sel) return;
  try { await api('/api/admin/users/' + sel.dataset.userRole, { method: 'PATCH', body: { role: sel.value } }); toast('Role updated'); }
  catch (err) { toast(err.message, 'error'); }
  loadUsers();
});
$('usersBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-user-delete]'); if (!b) return;
  if (!await confirmAction({ title: `Remove ${b.dataset.name}?`, text: 'This removes the user account. Their past analyses and reports are kept.', accept: 'Remove user', danger: true })) return;
  try { await api('/api/admin/users/' + b.dataset.userDelete, { method: 'DELETE' }); toast('User removed'); loadUsers(); }
  catch (err) { toast(err.message, 'error'); }
});
$('newUser').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/admin/users', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('User created'); e.target.reset(); loadUsers(); }
  catch (err) { toast(err.message, 'error'); }
});

// ---------- Model ----------
async function loadModel() {
  const el = $('modelInfo');
  el.innerHTML = '<div class="card result-empty" style="min-height:140px"><div class="spinner"></div></div>';
  try {
    const m = await api('/api/model-info');
    const pct = v => v == null ? '—' : (v * 100).toFixed(1) + '%';
    const metricCard = (title, s) => s ? `
      <div class="card"><div class="card-head"><div><h3>${title}</h3><p>${num(s.rows)} profiles</p></div></div>
        <div class="kv"><span>Accuracy</span><b>${pct(s.accuracy)}</b><span>Precision</span><b>${pct(s.precision)}</b><span>Recall</span><b>${pct(s.recall)}</b><span>F1 score</span><b>${pct(s.f1)}</b><span>ROC-AUC</span><b>${s.roc_auc}</b>
        <span>Confusion (TN / FP / FN / TP)</span><b>${s.confusion_matrix.tn} / ${s.confusion_matrix.fp} / ${s.confusion_matrix.fn} / ${s.confusion_matrix.tp}</b></div></div>` : '';
    const maxImp = Math.max(...m.feature_importance.map(f => f.importance));
    el.innerHTML = `
      <div class="card"><div class="card-head"><div><h3>Training data</h3><p>${esc(m.dataset)}</p></div></div>
        <div class="kv"><span>Algorithm</span><b style="font-family:var(--font)">${esc(m.algorithm)}</b><span>Rows (after de-duplication)</span><b>${num(m.rows_raw)} (${num(m.rows_after_dedup)})</b>
        <span>Class balance genuine / fake</span><b>${num(m.class_balance['0'])} / ${num(m.class_balance['1'])}</b><span>5-fold CV F1</span><b>${pct(m.cv_f1_mean)} ± ${pct(m.cv_f1_std)}</b><span>Trained</span><b>${date(m.trained_at)}</b></div></div>
      <div class="grid-2-even" style="margin-top:16px">${metricCard('Test split (20%)', m.test_split)}${metricCard('External holdout (real profiles)', m.external_holdout)}</div>
      <div class="card"><div class="card-head"><div><h3>Feature importance</h3><p>The 11 input features, ranked</p></div></div>
        ${m.feature_importance.map(f => `<div class="bar-row" style="grid-template-columns:170px 1fr 60px"><span>${esc(f.feature)}</span><div class="bar-track"><div class="bar-fill" style="width:${100 * f.importance / maxImp}%"></div></div><span class="num">${(f.importance * 100).toFixed(1)}%</span></div>`).join('')}</div>`;
  } catch (e) { el.innerHTML = `<div class="card"><b style="color:var(--critical)">Model info unavailable</b><p class="muted">${esc(e.message)}</p></div>`; }
}

// ---------- Start ----------
function start() {
  if (me.role !== 'admin') { signOut(); $('adminMsg').textContent = 'This portal is for administrators only'; $('adminMsg').className = 'msg error'; return; }
  $('loginScreen').classList.add('hidden');
  $('shell').classList.remove('hidden');
  $('adminUser').innerHTML = `<span class="avatar">${esc(me.username[0].toUpperCase())}</span><span class="user-meta"><b>${esc(me.username)}</b><span>admin</span></span><button class="btn btn-ghost btn-sm" id="adminSignOut">Sign out</button>`;
  $('adminSignOut').onclick = () => { signOut(); toast('Signed out'); };
  show(store.get('rg_admin_view') || 'overview');
  api('/api/admin/overview').then(setCounts).catch(() => { });
}
(async function init() {
  try { meta = await api('/api/meta'); } catch { }
  $('qPlatform').innerHTML = '<option value="">All platforms</option>' + (meta.platforms || []).map(p => `<option>${esc(p)}</option>`).join('');
  $('rStatus').innerHTML = '<option value="">All statuses</option>' + (meta.statuses || []).map(s => `<option>${esc(s)}</option>`).join('');
  if (store.get(TOKEN)) { try { me = (await api('/api/auth/me')).user; start(); } catch { store.del(TOKEN); } }
})();

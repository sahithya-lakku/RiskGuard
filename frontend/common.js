// Shared helpers for the analyst app (index.html) and admin portal (admin.html).
const RG = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
  const lvl = l => String(l || 'unknown').toLowerCase();
  const statusClass = s => 'status-' + String(s || '').toLowerCase().replace(/\s+/g, '-');
  const num = n => Number(n ?? 0).toLocaleString();
  const date = d => d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { } },
    del(k) { try { localStorage.removeItem(k); } catch { } }
  };

  function makeApi(tokenKey, onUnauthorized) {
    return async function api(url, opts = {}) {
      const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
      const t = store.get(tokenKey);
      if (t) headers.Authorization = 'Bearer ' + t;
      const body = opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body;
      let r;
      try { r = await fetch(url, { ...opts, headers, body }); }
      catch { throw new Error('Cannot reach the server. Is the backend running?'); }
      let j = null;
      try { j = await r.json(); } catch { }
      if (r.status === 401 && t && onUnauthorized) onUnauthorized();
      if (!r.ok) throw new Error(j?.error || `Request failed (${r.status})`);
      return j;
    };
  }

  let toastTimer;
  function toast(msg, type = '') {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.className = 'toast' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  // Minimal RFC-4180 CSV parser -> array of objects keyed by header.
  const DATASET_COLUMNS = {
    'profile pic': 'profile_pic', 'nums/length username': 'nums_length_username', 'fullname words': 'fullname_words',
    'nums/length fullname': 'nums_length_fullname', 'name==username': 'name_eq_username', 'description length': 'description_length',
    'external url': 'external_url', '#posts': 'posts', '#followers': 'followers', '#follows': 'follows', 'following': 'follows'
  };
  function parseCsv(text) {
    const rows = []; let row = [], field = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some(v => v !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field); if (row.some(v => v !== '')) rows.push(row);
    if (rows.length < 2) return [];
    const keys = rows[0].map(h => { const k = h.trim(); return DATASET_COLUMNS[k.toLowerCase()] || k.toLowerCase(); });
    return rows.slice(1).map(r => {
      const o = Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()]));
      if (o.expected === undefined && o.fake !== undefined) o.expected = o.fake === '1' ? 'fake' : o.fake === '0' ? 'genuine' : '';
      return o;
    });
  }

  function riskAction(level) {
    return {
      Critical: ['Immediate review recommended', 'Score is at or above the auto-report threshold; a report has been queued for an admin.'],
      High: ['Prioritise analyst review', 'Several strong fake-account signals. Investigate before taking action.'],
      Medium: ['Monitor this profile', 'Mixed signals. Reassess if behaviour changes.'],
      Low: ['No action needed', 'The profile looks consistent with a genuine account.']
    }[level] || ['Review', ''];
  }

  return { esc, lvl, statusClass, num, date, store, makeApi, toast, parseCsv, riskAction };
})();

const $ = s => document.querySelector(s), view = $('#view');
const api = async (url, opts = {}) => {
  if (opts.body && !(opts.body instanceof FormData)) { opts.body = JSON.stringify(opts.body); opts.headers = { 'Content-Type': 'application/json' }; }
  const r = await fetch(url, opts); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed'); return j;
};
const fail = e => { $('#err').textContent = e.message; setTimeout(() => $('#err').textContent = '', 5000); };
const h = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let me = null, timer = null;

async function boot() {
  try { me = await api('/api/me'); } catch { me = null; }
  $('#who').textContent = me ? me.name + ' (' + me.email + ')' : ''; $('#out').hidden = !me;
  const m = /^#doc\/(\d+)/.exec(location.hash);
  if (!me) return loginView();
  m ? editorView(m[1]) : listView();
}
$('#out').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.hash = ''; boot(); };
window.onhashchange = boot;

async function loginView() {
  const users = await api('/api/users');
  view.innerHTML = `<div class="card" style="padding:20px"><h3 style="margin-top:0">Sign in</h3>
    <p class="mut">Demo login: pick a seeded user. Share a document from one user, then switch to another to see it.</p>
    <div class="row">${users.map(u => `<button data-e="${u.email}">${h(u.name)} · ${u.email}</button>`).join('')}</div></div>`;
  view.querySelectorAll('button').forEach(b => b.onclick = async () => { try { await api('/api/login', { method: 'POST', body: { email: b.dataset.e } }); boot(); } catch (e) { fail(e); } });
}

async function listView() {
  const { owned, shared } = await api('/api/docs');
  const rows = (arr, sh) => arr.length ? arr.map(d => `<div class="item" data-id="${d.id}"><div><b>${h(d.title)}</b><div class="mut">${sh ? 'Shared by ' + h(d.owner_name) + ' · ' : ''}Updated ${new Date(d.updated_at).toLocaleString()}</div></div>
    <span class="badge ${sh ? 'sh' : ''}">${sh ? (d.role === 'viewer' ? 'Shared · view' : 'Shared · edit') : 'Owned'}</span></div>`).join('') : '<div class="item mut">Nothing here yet</div>';
  view.innerHTML = `<div class="row"><button class="p" id="new">+ New document</button>
    <label class="row"><span class="mut">Import (.txt, .md, .docx; max 2 MB):</span><input type="file" id="up" accept=".txt,.md,.docx"></label></div>
    <h2>My documents</h2><div class="card">${rows(owned, false)}</div>
    <h2>Shared with me</h2><div class="card">${rows(shared, true)}</div>`;
  view.querySelectorAll('.item[data-id]').forEach(i => i.onclick = () => location.hash = '#doc/' + i.dataset.id);
  $('#new').onclick = async () => { try { const { id } = await api('/api/docs', { method: 'POST', body: {} }); location.hash = '#doc/' + id; } catch (e) { fail(e); } };
  $('#up').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f);
    try { const { id } = await api('/api/upload', { method: 'POST', body: fd }); location.hash = '#doc/' + id; } catch (er) { fail(er); e.target.value = ''; }
  };
}

async function editorView(id) {
  let d; try { d = await api('/api/docs/' + id); } catch (e) { fail(e); location.hash = ''; return; }
  const ro = d.role === 'viewer';
  view.innerHTML = `<div class="row" style="margin-bottom:10px"><button id="back">← Back</button>
    <input id="title" value="${h(d.title)}" ${ro ? 'disabled' : ''} maxlength="200">
    <span class="badge ${d.role === 'owner' ? '' : 'sh'}">${d.role === 'owner' ? 'Owner' : 'Shared by ' + h(d.owner_name) + (ro ? ' · view only' : ' · can edit')}</span>
    <span id="st" class="mut">Saved</span>${d.role === 'owner' ? '<button id="del">Delete</button>' : ''}</div>
    <div class="card">${ro ? '' : `<div class="tb">
      <button data-c="bold"><b>B</b></button><button data-c="italic"><i>I</i></button><button data-c="underline"><u>U</u></button>
      <select id="blk"><option value="p">Paragraph</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option></select>
      <button data-c="insertUnorderedList">• List</button><button data-c="insertOrderedList">1. List</button></div>`}
    <div id="ed" contenteditable="${!ro}">${d.content}</div></div>
    <div id="sh"></div>`;
  $('#back').onclick = async () => { await flush(); location.hash = ''; };
  if (ro) return renderShare(d);
  const save = async () => { clearTimeout(timer); $('#st').textContent = 'Saving…';
    try { await api('/api/docs/' + id, { method: 'PUT', body: { title: $('#title').value, content: $('#ed').innerHTML } }); $('#st').textContent = 'Saved'; }
    catch (e) { $('#st').textContent = 'Not saved'; fail(e); } };
  window.flush = async () => { if (timer) await save(); };
  const queue = () => { $('#st').textContent = 'Unsaved…'; clearTimeout(timer); timer = setTimeout(save, 800); };
  $('#ed').oninput = queue; $('#title').oninput = queue;
  document.querySelectorAll('[data-c]').forEach(b => b.onmousedown = e => { e.preventDefault(); document.execCommand(b.dataset.c); queue(); });
  $('#blk').onchange = e => { $('#ed').focus(); document.execCommand('formatBlock', false, e.target.value); queue(); };
  if ($('#del')) $('#del').onclick = async () => { if (confirm('Delete this document for everyone?')) { await api('/api/docs/' + id, { method: 'DELETE' }); location.hash = ''; } };
  renderShare(d);
}
window.flush = async () => {};

function renderShare(d) {
  const box = $('#sh'); if (d.role !== 'owner') { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card share"><b>Share</b>
    <div class="row" style="margin:8px 0"><input id="em" placeholder="email e.g. bob@example.com" style="flex:1">
    <select id="rl"><option value="editor">Can edit</option><option value="viewer">Can view</option></select><button class="p" id="go">Share</button></div>
    ${d.shares.length ? d.shares.map(s => `<div class="row mut"><span style="flex:1">${h(s.name)} (${s.email}) · ${s.role}</span><button data-r="${s.email}">Remove</button></div>`).join('') : '<div class="mut">Not shared with anyone</div>'}</div>`;
  const refresh = async () => renderShare(await api('/api/docs/' + d.id));
  $('#go').onclick = async () => { try { await api(`/api/docs/${d.id}/share`, { method: 'POST', body: { email: $('#em').value, role: $('#rl').value } }); refresh(); } catch (e) { fail(e); } };
  box.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => { await api(`/api/docs/${d.id}/share/${b.dataset.r}`, { method: 'DELETE' }); refresh(); });
}
boot();

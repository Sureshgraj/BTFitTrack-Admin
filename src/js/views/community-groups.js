// Community > Groups: create / edit / delete groups, manage membership.
import { badge, ago, esc, person, toast, avatar, icon } from '../ui.js';
import { api } from '../api.js';
import { empty, failed } from './states.js';
import { dt } from './audit.js';
import { dialog } from './clients.js';
import { head, back, who, snip, dday, loadingCard, setupHint } from './community-kit.js';

export default function (el, id) { return id ? detail(el, id) : list(el); }
const fields = (g) => `<label class="field"><span>Group name</span><input id="gn" maxlength="60" value="${esc(g?.name || '')}" placeholder="e.g. Morning Runners" autocomplete="off"></label>
  <label class="field" style="margin-top:10px"><span>Description (optional)</span><textarea id="gd" maxlength="500" placeholder="What is this group about?">${esc(g?.description || '')}</textarea></label>`;
const save = (g, done) => dialog({ title: g ? 'Edit group' : 'New group', help: g ? 'Changes are recorded in the moderation history.' : 'Create a group that clients can be added to.', extra: fields(g), noNote: true, confirm: g ? 'Save changes' : 'Create group', path: `/api/community/groups/${g ? encodeURIComponent(g.id) : 'new'}`,
  build: (m, err) => { const name = m.querySelector('#gn').value.trim(); if (name.length < 2) { err.textContent = 'Give the group a name (2 to 60 characters).'; return false; } return { name, description: m.querySelector('#gd').value.trim() }; }, done, ok: g ? 'Group updated' : 'Group created' });

async function list(el) {
  el.innerHTML = head('groups', 'Groups', 'Interest groups for clients. Create groups and manage who belongs to them.', '<button class="btn primary" id="gnew">New group</button>') + `<div class="card" id="gb">${loadingCard()}</div>`;
  const load = async () => {
    let d; try { d = await api('/api/community/groups'); } catch (e) { el.querySelector('#gb').innerHTML = failed('error'); return; }
    const box = el.querySelector('#gb'); if (!box) return;
    if (d.rows == null) return (box.innerHTML = failed(d.error === 'missing' ? 'setup' : d.error));
    if (!d.rows.length) return (box.innerHTML = empty('No groups yet', 'Create the first group with “New group”.'));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Group</th><th>Members</th><th>Posts</th><th>Created</th><th></th></tr></thead><tbody>${d.rows.map(g => `<tr><td style="white-space:normal;max-width:380px"><a href="#community/groups/${esc(g.id)}" style="display:inline"><b>${esc(g.name)}</b></a>${g.description ? `<br><small class="muted">${esc(snip(g.description, 110))}</small>` : ''}</td>
      <td>${g.member_count}</td><td>${g.post_count}</td><td>${dday(g.created_at)}</td><td class="act"><a class="btn sm" href="#community/groups/${esc(g.id)}">Manage</a></td></tr>`).join('')}</tbody></table></div>`;
  };
  el.querySelector('#gnew').onclick = () => save(null, load); load();
}

async function detail(el, id) {
  el.innerHTML = head('groups', 'Group', back('groups', 'All groups')) + loadingCard();
  let d; try { d = await api(`/api/community/groups/${encodeURIComponent(id)}`); } catch (e) { el.innerHTML = head('groups', 'Group', back('groups', 'All groups')) + setupHint(e); return; }
  const g = d.group, mem = d.members;
  el.innerHTML = head('groups', esc(g.name), back('groups', 'All groups'), '<button class="btn" id="gedit">Edit</button><button class="btn danger" id="gdel">Delete group</button>') + `
    <div class="grid g2"><section class="card"><div class="card-head"><h2>About</h2></div><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 12px">${g.description ? esc(g.description) : '<span class="muted">No description.</span>'}</p>
        <dl class="dl"><dt>Created</dt><dd>${esc(dt(g.created_at))}</dd><dt>Members</dt><dd>${g.member_count}</dd><dt>Posts</dt><dd>${g.post_count}</dd></dl></section>
      <section class="card"><div class="card-head"><h2>Add a member</h2></div><label class="search" style="max-width:none">${icon('search')}<input id="gs" placeholder="Search name or email" aria-label="Search clients to add" maxlength="50" autocomplete="off"></label>
        <p class="muted" style="font-size:12px;margin:8px 0">Only active clients with community access can be added.</p><div id="gc"></div></section></div>
    <section class="card" style="margin-top:16px"><div class="card-head"><h2>Members</h2><span class="muted r">${mem.rows?.length || 0}</span></div>${members(mem)}</section>`;
  const done = () => detail(el, id);
  el.querySelector('#gedit').onclick = () => save(g, done);
  el.querySelector('#gdel').onclick = () => dialog({ title: `Delete group: ${g.name}`, help: `Deletes the group and removes its ${g.member_count} membership${g.member_count === 1 ? '' : 's'}. Posts shared in the group are kept and become ungrouped. The deletion is recorded in the moderation history.`, noteLabel: 'Reason (required)', needNote: true, confirm: 'Delete group', danger: true, path: `/api/community/groups/${encodeURIComponent(id)}/delete`, build: () => ({}), done: () => { location.hash = '#community/groups'; }, ok: 'Group deleted' });
  const act = async (user_id, action) => { try { await api(`/api/community/groups/${encodeURIComponent(id)}/members`, { method: 'POST', body: JSON.stringify({ user_id, action }) }); toast(action === 'add' ? 'Member added' : 'Member removed'); done(); } catch (e) { toast(e.message); } };
  el.onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { const [a, u] = b.dataset.m.split(':'); act(u, a); } };
  const box = el.querySelector('#gc'), input = el.querySelector('#gs'); let timer, seq = 0;
  const find = async () => { const my = ++seq; box.innerHTML = '<p class="muted">Searching…</p>'; let r; try { r = await api(`/api/community/groups/${encodeURIComponent(id)}/candidates?q=${encodeURIComponent(input.value.trim())}`); } catch { if (my === seq) box.innerHTML = failed('error'); return; }
    if (my !== seq) return; box.innerHTML = r.rows?.length ? `<div class="list">${r.rows.map(c => `<div class="row">${avatar(who(c.full_name, c.email))}<div style="min-width:0"><b style="font-weight:500">${esc(who(c.full_name, c.email))}</b><br><small class="muted">${esc(c.email || '')}</small></div><button class="btn sm primary r" data-m="add:${esc(c.id)}">Add</button></div>`).join('')}</div>` : empty('No eligible clients found', input.value.trim() ? 'Try a different search, or they may already be in the group.' : 'Everyone eligible is already a member.'); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(find, 300); }); find();
}
const members = (m) => m.rows == null ? failed(m.error) : !m.rows.length ? empty('No members yet', 'Use “Add a member” to add clients to this group.') : `<div class="list">${m.rows.map(x => `<div class="row"><a href="#community/members/${esc(x.user_id)}" style="display:flex;flex:1;min-width:0">${person(who(x.member?.full_name, x.member?.email), x.member?.email || '')}</a><small class="muted">joined ${dday(x.joined_at)}</small><button class="btn sm danger" data-m="remove:${esc(x.user_id)}">Remove</button></div>`).join('')}</div>`;

// Public login page. Talks only to our own server (/api/login); no Supabase keys in the browser.
const app = document.getElementById('app');
app.innerHTML = `<div class="login"><section class="hero"><div class="brand" style="padding:0"><span class="logo"><svg class="i" viewBox="0 0 24 24" style="stroke:#fff"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg></span><div>FitTrack<small>Admin</small></div></div>
  <div><h1>Run the whole FitTrack community from one place.</h1><p>Verify trainers, look after clients, moderate the community and respond to reports.</p></div>
  <p style="font-size:13px">Access is limited to accounts on the admin allow-list.</p></section>
  <section class="panel"><form id="f" novalidate><h2>Admin sign in</h2><p class="muted">Use your FitTrack admin account.</p><div style="height:18px"></div>
    <label class="field"><span>Email</span><input id="em" type="email" autocomplete="username" required></label>
    <label class="field"><span>Password</span><input id="pw" type="password" autocomplete="current-password" required></label>
    <div class="err" id="err" role="alert"></div><button class="btn primary" id="go" style="width:100%;height:46px">Sign in</button></form></section></div>`;
const $ = (s) => document.querySelector(s);
$('#em').focus();
$('#f').addEventListener('submit', async (e) => {
  e.preventDefault(); const err = $('#err'), go = $('#go'); err.textContent = '';
  if (!$('#em').value.trim() || !$('#pw').value) { err.textContent = 'Enter your email and password.'; return; }
  go.disabled = true; go.textContent = 'Signing in…';
  try {
    const r = await fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('#em').value, password: $('#pw').value }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { location.replace('/'); return; }
    err.textContent = j.error || 'Sign in failed.';
  } catch { err.textContent = 'Could not reach the server. Check your connection.'; }
  go.disabled = false; go.textContent = 'Sign in'; $('#pw').value = ''; $('#pw').focus();
});

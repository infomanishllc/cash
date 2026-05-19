// ─── Immediately hide login if session exists (runs before DOMContentLoaded) ───
(function() {
    try {
        const raw = localStorage.getItem('cashAppSession');
        if (raw) {
            const u = JSON.parse(raw);
            if (u && u.username && u.role !== 'admin') {
                const style = document.createElement('style');
                style.textContent = '#loginScreen { display: none !important; }';
                document.head.appendChild(style);
            }
        }
    } catch(e) {}
})();

// ─── Supabase Config ─────────────────────────────────────────────────────────
const SB_URL = 'https://uidgcscjqrlyykkapvql.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpZGdjc2NqcXJseXlra2FwdnFsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxMTMxMzYsImV4cCI6MjA5NDY4OTEzNn0.PUxuPk_4dWuQ-7ZOhL-IBzXC08biVbO9-yov67udEn4';

const headers = {
    'Content-Type': 'application/json',
    'apikey': SB_KEY,
    'Authorization': 'Bearer ' + SB_KEY
};

async function dbSelect(table, filters) {
    let url = SB_URL + '/rest/v1/' + table + '?select=*';
    if (filters) url += '&' + filters;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
}

async function dbInsert(table, row) {
    const res = await fetch(SB_URL + '/rest/v1/' + table, {
        method: 'POST',
        headers: { ...headers, 'Prefer': 'return=representation' },
        body: JSON.stringify(row)
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
}

async function dbUpdate(table, id, row) {
    const res = await fetch(SB_URL + '/rest/v1/' + table + '?id=eq.' + id, {
        method: 'PATCH',
        headers: { ...headers, 'Prefer': 'return=representation' },
        body: JSON.stringify(row)
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
}

async function dbDelete(table, filter) {
    const res = await fetch(SB_URL + '/rest/v1/' + table + '?' + filter, {
        method: 'DELETE',
        headers
    });
    if (!res.ok) throw new Error(await res.text());
}

// ─── Session Guard ────────────────────────────────────────────────────────────
// Polls Supabase every 20s — if token changed (another device logged in) or
// account expired, force logout immediately.
function startSessionGuard(session) {
    if (!session || !session.session_token || session.role === 'admin') return;
    var guardInterval = setInterval(async function () {
        try {
            const rows = await dbSelect('cash_users', 'id=eq.' + session.id);
            if (!rows || rows.length === 0) {
                clearInterval(guardInterval);
                forceLogout('kicked');
                return;
            }
            const user = rows[0];
            if (user.session_token !== session.session_token) {
                clearInterval(guardInterval);
                forceLogout('kicked');
                return;
            }
            if (user.expires_at && new Date(user.expires_at) < new Date()) {
                clearInterval(guardInterval);
                forceLogout('expired');
            }
        } catch (e) {}
    }, 20000);
}

function forceLogout(reason) {
    localStorage.removeItem('cashAppSession');
    window.location.replace('pay.html?' + reason + '=1');
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
    const loginScreen  = document.getElementById('loginScreen');
    const loginForm    = document.getElementById('loginForm');
    const loginButton  = document.getElementById('loginButton');
    const loginError   = document.getElementById('loginError');
    const adminPanel   = document.getElementById('adminPanel');

    // ── existing session ──────────────────────────────────────────────────────
    try {
        const raw = localStorage.getItem('cashAppSession');
        if (raw) {
            const u = JSON.parse(raw);
            if (u && u.username) {
                if (u.role === 'admin') {
                    showAdminPanel();
                    return;
                } else {
                    if (loginScreen) loginScreen.classList.add('hidden');
                    startSessionGuard(u);
                    return;
                }
            }
        }
    } catch (e) { localStorage.removeItem('cashAppSession'); }

    // ── show login screen ─────────────────────────────────────────────────────
    if (loginScreen) {
        loginScreen.style.display = 'flex';
        loginScreen.classList.remove('hidden');
    }

    // ── login submit ──────────────────────────────────────────────────────────
    if (loginForm) {
        loginForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const username = (document.getElementById('loginUsername').value || '').trim().toLowerCase();
            const password = (document.getElementById('loginPassword').value || '').trim();

            if (!username || !password) { showErr('Username and password are required'); return; }

            setBtn(true); clearErr();

            try {
                const rows = await dbSelect('cash_users', 'username=eq.' + encodeURIComponent(username));

                if (!rows || rows.length === 0) { showErr('Invalid username or password'); return; }
                const user = rows[0];

                if (user.password !== password) { showErr('Invalid username or password'); return; }

                if (user.role !== 'admin' && user.expires_at && new Date(user.expires_at) < new Date()) {
                    showErr('Account is deactivated. Contact admin.'); return;
                }

                // New session token — kicks any other logged-in device
                const sessionToken = Math.random().toString(36).slice(2) + Date.now().toString(36);
                if (user.role !== 'admin') {
                    await dbUpdate('cash_users', user.id, { session_token: sessionToken });
                    try {
                        var bc = new BroadcastChannel('cashapp_session');
                        bc.postMessage({ type: 'kicked', username: user.username });
                        bc.close();
                    } catch(e) {}
                }

                localStorage.setItem('cashAppSession', JSON.stringify({
                    id: user.id, username: user.username,
                    role: user.role, expires_at: user.expires_at,
                    session_token: sessionToken
                }));

                if (!localStorage.getItem('cashAppBalance')) {
                    localStorage.setItem('cashAppBalance', '500000');
                }

                if (user.role === 'admin') {
                    if (loginScreen) loginScreen.classList.add('hidden');
                    showAdminPanel();
                } else {
                    window.location.replace('home.html');
                }

            } catch (err) {
                showErr('Error: ' + err.message);
            } finally {
                setBtn(false);
            }
        });
    }

    // ── admin panel ───────────────────────────────────────────────────────────
    function showAdminPanel() {
        if (loginScreen) loginScreen.classList.add('hidden');
        if (adminPanel) {
            adminPanel.classList.add('active');
            document.body.style.overflow = 'hidden';
        }
        loadUsers();
        // Live clock
        var clockEl = document.getElementById('admClock');
        if (clockEl) {
            function tickClock() {
                var now = new Date();
                clockEl.textContent = now.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}) + ' — ' + now.toLocaleDateString([], {weekday:'short',month:'short',day:'numeric'});
            }
            tickClock();
            setInterval(tickClock, 1000);
        }
        // Sidebar nav tabs
        document.querySelectorAll('.adm-nav-item[data-tab]').forEach(function(btn) {
            btn.addEventListener('click', function() {
                document.querySelectorAll('.adm-nav-item').forEach(function(b){ b.classList.remove('active'); });
                btn.classList.add('active');
                var tab = btn.dataset.tab;
                var titles = { overview: ['Overview','System health at a glance'], create: ['New Customer','Create a new access pass'], sessions: ['Live Sessions','All customers and their access status'] };
                var t = titles[tab] || titles.overview;
                var el = document.getElementById('admTabTitle'); if (el) el.textContent = t[0];
                var es = document.getElementById('admTabSub');   if (es) es.textContent = t[1];
                var cc = document.getElementById('admCardCreate');   if (cc) cc.style.display = (tab === 'sessions') ? 'none' : '';
                var cs = document.getElementById('admCardSessions'); if (cs) cs.style.display = (tab === 'create')   ? 'none' : '';
            });
        });
    }

    const closeAdminBtn = document.getElementById('closeAdminBtn');
    if (closeAdminBtn) {
        closeAdminBtn.addEventListener('click', function () {
            localStorage.removeItem('cashAppSession');
            if (adminPanel) adminPanel.classList.remove('active');
            document.body.style.overflow = '';
            if (loginScreen) {
                loginScreen.style.display = 'flex';
                loginScreen.classList.remove('hidden');
            }
        });
    }

    // ── load & render users ───────────────────────────────────────────────────
    async function loadUsers() {
        try {
            const users = await dbSelect('cash_users', 'role=neq.admin&order=created_at.desc');
            renderUsers(users || []);
        } catch (err) { console.error('Load users:', err); }
    }

    function renderUsers(users) {
        const list = document.getElementById('usersList');
        if (!list) return;
        list.innerHTML = '';
        const now = Date.now();
        let active = 0, waiting = 0, expiring = 0;

        users.forEach(function (u) {
            const exp     = u.expires_at ? new Date(u.expires_at).getTime() : null;
            const expired = exp && exp < now;
            const soon    = exp && !expired && (exp - now) <= 6 * 3600000;
            if (!expired) active++; else waiting++;
            if (soon) expiring++;

            const row = document.createElement('div');
            row.className = 'user-row';
            row.dataset.userId   = u.id;
            row.dataset.username = u.username;
            row.dataset.expiresAt = u.expires_at || '';
            const initial = (u.username || '?').charAt(0).toUpperCase();
            row.innerHTML = `
              <div class="user-row-left">
                <div class="user-avatar">${initial}</div>
                <div class="user-info">
                  <div class="user-name">${u.username}</div>
                  <div class="user-meta">${fmtTime(exp ? exp - now : null)} remaining &nbsp;&middot;&nbsp; ${expired ? 'Expired' : 'Active'}</div>
                  <div class="user-tags">
                    <span class="user-tag ${expired ? 'pending' : 'active'}">${expired ? 'Expired' : 'Active'}</span>
                    ${soon ? '<span class="user-tag expiring">Expiring soon</span>' : ''}
                  </div>
                </div>
              </div>
              <div class="user-actions">
                <button class="add-day"     data-action="add-day"><i class="fa-solid fa-plus"></i> Days</button>
                <button class="remove-day"  data-action="remove-day"><i class="fa-solid fa-minus"></i> Days</button>
                <button class="edit-pass"   data-action="edit-pass"><i class="fa-solid fa-key"></i> Pass</button>
                <button class="delete-user" data-action="delete-user"><i class="fa-solid fa-trash"></i></button>
              </div>`;
            list.appendChild(row);
        });

        setText('totalUsersStat',    users.length);
        setText('activeUsersStat',   active);
        setText('waitingUsersStat',  waiting);
        setText('expiringUsersStat', expiring);
        const empty = document.getElementById('adminEmptyState');
        if (empty) empty.style.display = users.length === 0 ? 'block' : 'none';
    }

    // ── user actions ──────────────────────────────────────────────────────────
    const usersList = document.getElementById('usersList');
    if (usersList) {
        usersList.addEventListener('click', async function (e) {
            const btn = e.target.closest('[data-action]');
            if (!btn) return;
            const row       = btn.closest('.user-row');
            const id        = row && row.dataset.userId;
            const username  = row && row.dataset.username;
            const expiresAt = row && row.dataset.expiresAt;
            if (!id) return;

            if (btn.dataset.action === 'add-day') {
                const d = parseInt(prompt('Days to add:'), 10);
                if (d > 0) { await adjustDays(id, expiresAt, d); loadUsers(); }
            } else if (btn.dataset.action === 'remove-day') {
                const d = parseInt(prompt('Days to remove:'), 10);
                if (d > 0) { await adjustDays(id, expiresAt, -d); loadUsers(); }
            } else if (btn.dataset.action === 'edit-pass') {
                const p = prompt('New password (min 4 chars):');
                if (p && p.length >= 4) {
                    await dbUpdate('cash_users', id, { password: p });
                    alert('Password updated!');
                }
            } else if (btn.dataset.action === 'delete-user') {
                if (confirm('Delete "' + username + '"?')) {
                    await dbDelete('cash_users', 'id=eq.' + id);
                    loadUsers();
                }
            }
        });
    }

    async function adjustDays(id, currentExpiry, days) {
        const base = currentExpiry ? new Date(currentExpiry) : new Date();
        base.setDate(base.getDate() + days);
        await dbUpdate('cash_users', id, { expires_at: base.toISOString() });
    }

    // ── create user ───────────────────────────────────────────────────────────
    const createUserForm = document.getElementById('createUserForm');
    if (createUserForm) {
        createUserForm.addEventListener('submit', async function (e) {
            e.preventDefault();
            const username = (document.getElementById('newUsername').value || '').trim().toLowerCase();
            const password = (document.getElementById('newPassword').value || '').trim();
            const mins     = parseInt(document.getElementById('userDuration').value, 10);
            const btn      = createUserForm.querySelector('button[type="submit"]');

            if (!username || !password) { alert('Fill all fields'); return; }
            if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

            try {
                const exp = new Date(Date.now() + mins * 60000);
                await dbInsert('cash_users', {
                    username, password, role: 'customer',
                    expires_at: exp.toISOString(),
                    created_at: new Date().toISOString()
                });
                alert('User "' + username + '" created!');
                createUserForm.reset();
                loadUsers();
            } catch (err) {
                alert('Error: ' + err.message);
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = 'Save customer'; }
            }
        });
    }

    // ── refresh / delete expired ──────────────────────────────────────────────
    const refreshBtn = document.getElementById('refreshCustomersBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', loadUsers);

    const delExpBtn = document.getElementById('deleteExpiredBtn');
    if (delExpBtn) {
        delExpBtn.addEventListener('click', async function () {
            if (!confirm('Delete all expired users?')) return;
            await dbDelete('cash_users', 'expires_at=lt.' + new Date().toISOString());
            loadUsers();
        });
    }

    // ── search ────────────────────────────────────────────────────────────────
    const searchInput = document.getElementById('adminSearchInput');
    if (searchInput) {
        searchInput.addEventListener('input', function () {
            const q = this.value.toLowerCase();
            document.querySelectorAll('.user-row').forEach(function (r) {
                r.style.display = (r.dataset.username || '').includes(q) ? '' : 'none';
            });
        });
    }

    // ── logout (profile.html) ─────────────────────────────────────────────────
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function (e) {
            e.preventDefault();
            localStorage.removeItem('cashAppSession');
            window.location.replace('pay.html');
        });
    }

    // ── password toggle ───────────────────────────────────────────────────────
    document.querySelectorAll('.password-toggle').forEach(function (b) {
        b.addEventListener('click', function (e) {
            e.preventDefault();
            const inp = document.getElementById(b.getAttribute('data-target'));
            if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
        });
    });

    // ── mode selector ─────────────────────────────────────────────────────────
    const modeBtns  = document.querySelectorAll('.mode-seg-btn');
    const savedMode = localStorage.getItem('cashAppPayMode') || '2';
    modeBtns.forEach(function (b) {
        b.classList.toggle('active', b.dataset.mode === savedMode);
        b.addEventListener('click', function () {
            modeBtns.forEach(function (x) { x.classList.remove('active'); });
            b.classList.add('active');
            localStorage.setItem('cashAppPayMode', b.dataset.mode);
        });
    });

    // ── settings ──────────────────────────────────────────────────────────────
    const settingsBtn   = document.getElementById('loginSettingsBtn');
    const settingsModal = document.getElementById('settingsModal');
    const settingsClose = document.getElementById('settingsCloseBtn');
    const settingsSave  = document.getElementById('settingsSaveBtn');

    if (settingsBtn && settingsModal) {
        settingsBtn.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            const bi = document.getElementById('customBalanceInput');
            const bal = localStorage.getItem('cashAppBalance');
            if (bi && bal) bi.value = parseFloat(bal).toFixed(2);
            const sm = localStorage.getItem('cashAppRecipientSearchMode') || 'cash';
            document.querySelectorAll('input[name="searchMode"]').forEach(function (r) { r.checked = r.value === sm; });
            const dm = document.getElementById('darkModeToggle');
            if (dm) dm.checked = localStorage.getItem('cashAppDarkMode') === 'true';
            const sn = document.getElementById('successNoteInput');
            if (sn) sn.value = localStorage.getItem('cashAppSuccessNote') || '';
            settingsModal.style.display = 'flex';
            settingsModal.classList.add('show');
        });
    }
    if (settingsClose) {
        settingsClose.addEventListener('click', function () {
            settingsModal.style.display = '';
            settingsModal.classList.remove('show');
        });
    }
    if (settingsSave) {
        settingsSave.addEventListener('click', function () {
            const bi = document.getElementById('customBalanceInput');
            if (bi) { const v = parseFloat(bi.value); if (!isNaN(v) && v >= 0) localStorage.setItem('cashAppBalance', String(v)); }
            const sr = document.querySelector('input[name="searchMode"]:checked');
            if (sr) localStorage.setItem('cashAppRecipientSearchMode', sr.value);
            const dm = document.getElementById('darkModeToggle');
            if (dm) localStorage.setItem('cashAppDarkMode', dm.checked ? 'true' : 'false');
            const sn = document.getElementById('successNoteInput');
            if (sn) localStorage.setItem('cashAppSuccessNote', sn.value.trim());
            settingsModal.style.display = '';
            settingsModal.classList.remove('show');
            alert('Settings saved!');
        });
    }

    // ── helpers ───────────────────────────────────────────────────────────────
    function showErr(msg) {
        if (!loginError) return;
        loginError.textContent = msg;
        loginError.style.display = 'block';
        loginError.classList.remove('hidden');
    }
    function clearErr() {
        if (!loginError) return;
        loginError.style.display = '';
        loginError.classList.add('hidden');
    }
    function setBtn(disabled) {
        if (!loginButton) return;
        loginButton.disabled = disabled;
        loginButton.textContent = disabled ? 'Logging in...' : 'Log in';
    }
    function setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
    function fmtTime(ms) {
        if (!ms || ms <= 0) return 'Expired';
        const d = Math.floor(ms / 86400000);
        const h = Math.floor((ms % 86400000) / 3600000);
        const m = Math.floor((ms % 3600000) / 60000);
        if (d > 0) return d + 'd ' + h + 'h';
        if (h > 0) return h + 'h ' + m + 'm';
        return m + 'm';
    }
});

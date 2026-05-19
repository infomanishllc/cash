// guard.js - auth guard + single-device enforcement
(function () {
    var path = window.location.pathname;
    if (path === '/pay.html' || path === '/' || path.endsWith('/pay.html')) return;

    var SB_URL = 'https://uidgcscjqrlyykkapvql.supabase.co';
    var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpZGdjc2NqcXJseXlra2FwdnFsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxMTMxMzYsImV4cCI6MjA5NDY4OTEzNn0.PUxuPk_4dWuQ-7ZOhL-IBzXC08biVbO9-yov67udEn4';

    // ── Immediately hide page until auth confirmed ────────────────────────────
    var style = document.createElement('style');
    style.id = '__guard_hide__';
    style.textContent = 'body{visibility:hidden!important;pointer-events:none!important}';
    document.head.appendChild(style);

    function reveal() { var s = document.getElementById('__guard_hide__'); if (s) s.remove(); }

    function kick(reason) {
        localStorage.removeItem('cashAppSession');
        var dest = 'pay.html';
        if (reason === 'device') dest = 'pay.html?kicked=1';
        if (reason === 'expired') dest = 'pay.html?expired=1';
        window.location.replace(dest);
    }

    // ── Local session check ───────────────────────────────────────────────────
    var session;
    try {
        var raw = localStorage.getItem('cashAppSession');
        if (!raw) { kick(); return; }
        session = JSON.parse(raw);
        if (!session || !session.username || !session.id || !session.session_token) { kick(); return; }
        if (session.role === 'admin') { kick(); return; }
        if (session.expires_at && new Date(session.expires_at) < new Date()) { kick('expired'); return; }
    } catch (e) { kick(); return; }

    // ── Supabase token verification ───────────────────────────────────────────
    var checking = false;
    function verifyToken(onDone) {
        if (checking) return;
        checking = true;
        fetch(
            SB_URL + '/rest/v1/cash_users?select=session_token,expires_at&id=eq.' + session.id,
            { headers: { 'apikey': SB_KEY, 'Authorization': 'Bearer ' + SB_KEY } }
        ).then(function(res) {
            if (!res.ok) { checking = false; if (onDone) onDone(false); return; }
            return res.json();
        }).then(function(rows) {
            if (!rows) return;
            if (rows.length === 0) { kick('device'); return; }
            if (rows[0].session_token !== session.session_token) { kick('device'); return; }
            if (rows[0].expires_at && new Date(rows[0].expires_at) < new Date()) { kick('expired'); return; }
            checking = false;
            if (onDone) onDone(true);
        }).catch(function() { checking = false; if (onDone) onDone(false); });
    }

    // Verify with Supabase FIRST — only reveal page after token confirmed
    // Falls back to reveal after 2s if network is slow (avoids blank screen)
    var revealTimer = setTimeout(reveal, 2000);
    verifyToken(function() {
        clearTimeout(revealTimer);
        reveal();
    });

    // Poll every 3 seconds — device 2 login kicks device 1 within 3s
    setInterval(verifyToken, 3000);

    document.addEventListener('visibilitychange', function() {
        if (document.visibilityState === 'visible') verifyToken();
    });
    window.addEventListener('focus', verifyToken);
    window.addEventListener('pageshow', verifyToken); // catches back/forward cache
})();

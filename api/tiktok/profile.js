export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json');

    const username = (req.query.username || '').replace(/^[@$]+/, '').trim().toLowerCase();
    if (!username) return res.status(400).json({ success: false, error: 'Missing username' });

    let nickname = null, avatar = null;

    try {
        const r = await fetch(`https://www.tiktok.com/@${username}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
            },
            redirect: 'follow',
        });

        const html = await r.text();

        // __UNIVERSAL_DATA_FOR_REHYDRATION__
        const ud = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
        if (ud) {
            try {
                const d = JSON.parse(ud[1]);
                const u = d?.['__DEFAULT_SCOPE__']?.['webapp.user-detail']?.userInfo?.user;
                if (u) { nickname = u.nickname || null; avatar = u.avatarLarger || u.avatarMedium || null; }
            } catch (_) {}
        }
        if (!nickname) { const m = html.match(/"nickname"\s*:\s*"([^"]+)"/); if (m) nickname = m[1]; }
        if (!avatar)   { const m = html.match(/"avatarLarger"\s*:\s*"([^"]+)"/); if (m) avatar = m[1].replace(/\\u002F/g, '/'); }
        if (!nickname) { const m = html.match(/property="og:title"[^>]*content="([^"]+)"/i) || html.match(/content="([^"]+)"[^>]*property="og:title"/i); if (m) nickname = m[1].replace(/\(@[^)]+\)/,'').trim(); }
        if (!avatar)   { const m = html.match(/property="og:image"[^>]*content="(https:\/\/[^"]+)"/i); if (m) avatar = m[1]; }
    } catch (_) {}

    if (!nickname && !avatar) {
        return res.status(404).json({ success: false, error: 'Profile not found' });
    }

    return res.json({
        success: true,
        data: { username, nickname: nickname || ('@' + username), avatar: avatar || '' }
    });
}

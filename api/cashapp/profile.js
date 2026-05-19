export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json');

    const cashtag = (req.query.cashtag || '').replace(/^\$+/, '').trim().toLowerCase();
    if (!cashtag) return res.status(400).json({ success: false, error: 'Missing cashtag' });

    let fullName = null, avatar = null;

    try {
        const r = await fetch(`https://cash.app/$${cashtag}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
            },
            redirect: 'follow',
        });

        const html = await r.text();

        // __NEXT_DATA__
        const nd = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (nd) {
            try {
                const d = JSON.parse(nd[1]);
                const p = d?.props?.pageProps?.profile || d?.props?.pageProps?.data?.profile;
                if (p) {
                    fullName = p.display_name || p.displayName || p.name || null;
                    avatar = p.avatar?.image_url || p.avatarUrl || null;
                }
            } catch (_) {}
        }
        if (!fullName) { const m = html.match(/"display_name"\s*:\s*"([^"]{2,60})"/); if (m) fullName = m[1]; }
        if (!avatar)   { const m = html.match(/"image_url"\s*:\s*"(https:\/\/[^"]+)"/); if (m) avatar = m[1]; }
        if (!fullName) { const m = html.match(/property="og:title"[^>]*content="Pay\s+([^"(]+)/i) || html.match(/content="Pay\s+([^"(]+)"[^>]*property="og:title"/i); if (m) fullName = m[1].trim(); }
        if (!avatar)   { const m = html.match(/property="og:image"[^>]*content="(https:\/\/[^"]+)"/i) || html.match(/content="(https:\/\/[^"]+)"[^>]*property="og:image"/i); if (m) avatar = m[1].trim(); }
    } catch (_) {}

    // Always return success with whatever we found (or just the cashtag)
    return res.json({
        success: true,
        data: {
            username: cashtag,
            fullName: fullName || ('$' + cashtag),
            displayTag: '$' + cashtag,
            avatar: avatar || ''
        }
    });
}

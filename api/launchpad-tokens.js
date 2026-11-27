// Crumble Launchpad — /api/launchpad-tokens
// Vercel serverless function. Token feed, fetched SERVER-SIDE from the
// Montra public API (the visitor's phone blocks client-side fetches to it).
//
// GET ?sort=trending|new|mcap|volume|holders|progress|graduated|old
//     &limit=30 (max 100) &page=1 &q=search text (optional)
//
// Each token is enriched with a 24h sparkline + 24h % change computed
// from its 1h candles (the list endpoint leaves change24hPct null).

const API_URL = "https://api.montramarkets.xyz";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=60");
  res.end(JSON.stringify(obj));
}

async function fetchJson(url, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || 8000);
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error("Montra API HTTP " + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function pick(t) {
  return {
    address: t.address,
    name: t.name,
    symbol: t.symbol,
    imageUrl: t.imageUrl || null,
    creator: t.creator,
    poolId: t.poolId || null,
    price: t.price || null,
    priceUsd: t.priceUsd ?? null,
    marketCap: t.marketCap || null,
    marketCapUsd: t.marketCapUsd ?? null,
    volume24hUsd: t.volume24hUsd ?? null,
    holders: t.holders ?? 0,
    swaps: t.swaps ?? 0,
    launchedAt: t.launchedAt || null,
    graduation: t.graduation || null,
    trend: t.trend ?? null,
    quoteUsd: (t.quote && t.quote.usd) || null,
    spark: null,
    change24hPct: null,
    changeHours: null,
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Use GET." });
  }

  const sorts = ["trending", "new", "mcap", "volume", "holders", "progress", "graduated", "old"];
  const sort = sorts.includes(String(req.query.sort || "")) ? req.query.sort : "trending";
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || "").trim().toLowerCase();

  let data;
  try {
    // When searching, pull a wide net and filter here (the list endpoint
    // has no search parameter).
    const fetchLimit = q ? 100 : limit;
    const fetchPage = q ? 1 : page;
    data = await fetchJson(
      `${API_URL}/api/tokens?sort=${sort}&limit=${fetchLimit}&page=${fetchPage}`
    );
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not reach the Montra API: " + e.message,
    });
  }

  let tokens = (data.tokens || []).map(pick);
  if (q) {
    tokens = tokens.filter(
      (t) =>
        (t.name && t.name.toLowerCase().includes(q)) ||
        (t.symbol && t.symbol.toLowerCase().includes(q)) ||
        (t.address && t.address.toLowerCase() === q)
    );
  }

  // Enrich the first 30 tokens with sparkline + 24h change from 1h candles.
  const enrich = tokens.slice(0, 30);
  await Promise.all(
    enrich.map(async (t) => {
      try {
        const c = await fetchJson(
          `${API_URL}/api/tokens/${t.address}/candles?interval=1h&limit=25`,
          6000
        );
        const candles = c.candles || [];
        if (candles.length >= 2) {
          const closes = candles.map((x) => Number(x.close)).filter((n) => isFinite(n) && n > 0);
          if (closes.length >= 2) {
            t.spark = closes;
            // Hours the candles actually cover (young tokens have fewer
            // than 24 hourly candles — the change is since launch then).
            t.changeHours = candles.length;
            const first = Number(candles[0].open);
            const last = closes[closes.length - 1];
            if (first > 0) t.change24hPct = ((last - first) / first) * 100;
          }
        }
      } catch (e) {
        // Leave spark/change null; the row still renders.
      }
    })
  );

  return sendJson(res, 200, {
    ok: true,
    sort,
    tokens,
    total: data.total ?? tokens.length,
    page: data.page ?? page,
    pages: data.pages ?? 1,
    fetchedAt: new Date().toISOString(),
  });
};

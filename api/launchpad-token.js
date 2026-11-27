// Crumble Launchpad — /api/launchpad-token
// Vercel serverless function. One token's full detail + price candles,
// fetched SERVER-SIDE from the Montra public API.
//
// GET ?address=0x...&interval=5m|15m|1h|1d

const API_URL = "https://api.montramarkets.xyz";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=10, stale-while-revalidate=60");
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

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Use GET." });
  }
  const address = String(req.query.address || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return sendJson(res, 400, { ok: false, error: "A valid token address is required." });
  }
  const intervals = ["5m", "15m", "1h", "1d"];
  const interval = intervals.includes(String(req.query.interval || "")) ? req.query.interval : "5m";

  let detail, candles;
  try {
    [detail, candles] = await Promise.all([
      fetchJson(`${API_URL}/api/tokens/${address}`),
      fetchJson(`${API_URL}/api/tokens/${address}/candles?interval=${interval}&limit=120`).catch(() => ({ candles: [] })),
    ]);
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not reach the Montra API: " + e.message,
    });
  }
  if (!detail || !detail.address) {
    return sendJson(res, 404, { ok: false, error: "Token not found on Montra." });
  }

  const supplyTokens = detail.supply ? Number(BigInt(detail.supply) / 10n ** 18n) : null;
  const burnedTokens = detail.burned ? Number(BigInt(detail.burned) / 10n ** 18n) : 0;

  return sendJson(res, 200, {
    ok: true,
    token: {
      address: detail.address,
      name: detail.name,
      symbol: detail.symbol,
      imageUrl: detail.imageUrl || null,
      creator: detail.creator,
      poolId: detail.poolId || null,
      description: detail.description || (detail.metadata && detail.metadata.description) || "",
      website: (detail.metadata && detail.metadata.website) || null,
      twitter: (detail.metadata && detail.metadata.twitter) || null,
      telegram: (detail.metadata && detail.metadata.telegram) || null,
      launchTx: detail.launchTx || null,
      launchBlock: detail.launchBlock || null,
      price: detail.price || null,
      priceUsd: detail.priceUsd ?? null,
      marketCap: detail.marketCap || null,
      marketCapUsd: detail.marketCapUsd ?? null,
      volume24hUsd: detail.volume24hUsd ?? null,
      holders: detail.holders ?? 0,
      swaps: detail.swaps ?? 0,
      launchedAt: detail.launchedAt || null,
      lastTradeAt: detail.lastTradeAt || null,
      supply: detail.supply || null,
      supplyTokens,
      burned: detail.burned || "0",
      burnedTokens,
      totalFeePips: detail.totalFeePips ?? null,
      graduation: detail.graduation || null,
      lpLine: detail.lpLine || null,
      quoteUsd: (detail.quote && detail.quote.usd) || null,
      quoteSymbol: (detail.quote && detail.quote.symbol) || "HYPE",
      stats: detail.stats || null,
      live: detail.live || null,
      pool: detail.pool || null,
      config: detail.config || null,
    },
    interval,
    candles: (candles.candles || []).map((c) => ({
      t: c.t,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volumeQuote: c.volumeQuote || "0",
      trades: c.trades || 0,
      quoteUsd: c.quoteUsd || null,
    })),
    fetchedAt: new Date().toISOString(),
  });
};

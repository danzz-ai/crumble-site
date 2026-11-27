// Crumble Launchpad — /api/launchpad-stats
// Vercel serverless function. Montra-wide totals for the Analytics view,
// fetched SERVER-SIDE from the Montra public API. GET only.

const API_URL = "https://api.montramarkets.xyz";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
  res.end(JSON.stringify(obj));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Use GET." });
  }
  try {
    const r = await fetch(API_URL + "/api/stats", {
      headers: { Accept: "application/json" },
    });
    if (!r.ok) throw new Error("Montra API HTTP " + r.status);
    const s = await r.json();
    return sendJson(res, 200, {
      ok: true,
      tokensLaunched: s.tokensLaunched ?? null,
      launched24h: s.launched24h ?? null,
      holders: s.holders ?? null,
      volumeUsd: s.volumeUsd ?? null,
      volume24hUsd: s.volume24hUsd ?? null,
      feesUsd: s.feesUsd ?? null,
      fees24hUsd: s.fees24hUsd ?? null,
      swaps: s.swaps ?? null,
      swaps24h: s.swaps24h ?? null,
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not reach the Montra API: " + e.message,
    });
  }
};

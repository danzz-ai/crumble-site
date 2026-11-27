// Crumble Launchpad — /api/launchpad-holders
// Vercel serverless function. Holder list + pool/burn shares for the
// bubble map, fetched SERVER-SIDE from the Montra public API.
// The pool itself is not in the holder list: its share comes as
// inPoolPct, and the burned share from the token's burned / supply.
//
// GET ?address=0x...&limit=50 (max 100)

const API_URL = "https://api.montramarkets.xyz";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
  res.end(JSON.stringify(obj));
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error("Montra API HTTP " + r.status);
  return r.json();
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Use GET." });
  }
  const address = String(req.query.address || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return sendJson(res, 400, { ok: false, error: "A valid token address is required." });
  }
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

  let holders, detail;
  try {
    [holders, detail] = await Promise.all([
      fetchJson(`${API_URL}/api/tokens/${address}/holders?limit=${limit}`),
      fetchJson(`${API_URL}/api/tokens/${address}`).catch(() => null),
    ]);
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not reach the Montra API: " + e.message,
    });
  }

  const supply = detail && detail.supply ? BigInt(detail.supply) : 0n;
  const burned = detail && detail.burned ? BigInt(detail.burned) : 0n;
  const burnedPct = supply > 0n ? Number((burned * 10000n) / supply) / 100 : 0;

  return sendJson(res, 200, {
    ok: true,
    holders: (holders.holders || []).map((h) => ({
      address: h.address,
      balance: h.balance,
      pct: h.pct,
      isCreator: !!h.isCreator,
    })),
    count: holders.count ?? 0,
    top10Pct: holders.top10Pct ?? null,
    inPoolPct: holders.inPoolPct ?? null,
    creatorPct: holders.creatorPct ?? null,
    circulating: holders.circulating || null,
    burnedPct,
    creator: detail ? detail.creator : null,
    fetchedAt: new Date().toISOString(),
  });
};

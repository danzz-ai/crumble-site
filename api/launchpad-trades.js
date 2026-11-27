// Crumble Launchpad — /api/launchpad-trades
// Vercel serverless function. Latest buys/sells for one token, fetched
// SERVER-SIDE from the Montra public API.
//
// Why the API and not PoolManager Swap logs from the RPC: the Montra RPC
// answers eth_getLogs with an EMPTY list even over a block range where
// the API lists many swaps for the same pool (verified 27 Nov 2026:
// ~6,700 blocks of CRUMBLE's pool returned []), so the RPC has no usable
// historical logs. The API returns the same trades already decoded.
//
// GET ?address=0x...&limit=50 (max 100)

const API_URL = "https://api.montramarkets.xyz";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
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

  let data;
  try {
    const r = await fetch(`${API_URL}/api/tokens/${address}/trades?limit=${limit}`, {
      headers: { Accept: "application/json" },
    });
    if (!r.ok) throw new Error("Montra API HTTP " + r.status);
    data = await r.json();
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not reach the Montra API: " + e.message,
    });
  }

  return sendJson(res, 200, {
    ok: true,
    source: "montra-api",
    trades: (data.trades || []).map((t) => ({
      id: t.id,
      block: t.block,
      txHash: t.txHash,
      t: t.t,
      sender: t.sender,
      isBuy: !!t.isBuy,
      quoteAmount: t.quoteAmount || "0",
      tokenAmount: t.tokenAmount || "0",
      price: t.price || null,
    })),
    fetchedAt: new Date().toISOString(),
  });
};

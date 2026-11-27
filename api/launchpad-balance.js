// Crumble Launchpad — /api/launchpad-balance
// Vercel serverless function. A wallet's HYPE balance, read SERVER-SIDE
// from the Montra RPC (the visitor's phone blocks client-side RPC).
// GET ?address=0x...

const RPC_URL = "https://rpc.montramarkets.xyz";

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
    return sendJson(res, 400, { ok: false, error: "A valid address is required." });
  }
  try {
    const r = await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getBalance",
        params: [address, "latest"],
      }),
    });
    if (!r.ok) throw new Error("Montra RPC HTTP " + r.status);
    const j = await r.json();
    if (j.error) throw new Error(JSON.stringify(j.error));
    const wei = BigInt(j.result);
    return sendJson(res, 200, {
      ok: true,
      address,
      balanceWei: wei.toString(),
      balanceHype: (Number(wei) / 1e18).toString(),
    });
  } catch (e) {
    return sendJson(res, 502, {
      ok: false,
      error: "Could not read the balance from the Montra RPC: " + e.message,
    });
  }
};

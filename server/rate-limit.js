const crypto = require("node:crypto")
const db = require("./db")
let cleanupAt = 0

async function consume(key, limit, seconds) {
	const { rows: [row] } = await db.query(`INSERT INTO auth_rate_limits (key, attempts, expires_at)
		VALUES ($1, 1, now() + $2 * interval '1 second') ON CONFLICT (key) DO UPDATE SET
		attempts = CASE WHEN auth_rate_limits.expires_at <= now() THEN 1 ELSE auth_rate_limits.attempts + 1 END,
		expires_at = CASE WHEN auth_rate_limits.expires_at <= now() THEN EXCLUDED.expires_at ELSE auth_rate_limits.expires_at END
		RETURNING attempts, GREATEST(1, ceil(extract(epoch FROM expires_at - now()))) AS retry`, [key, seconds])
	if (Date.now() > cleanupAt) {
		cleanupAt = Date.now() + 60000
		await db.query("DELETE FROM auth_rate_limits WHERE expires_at <= now()")
	}
	return row.attempts > limit ? Number(row.retry) : 0
}
const accountKey = (route, username) => `${route}:account:${crypto.createHash("sha256").update(String(username || "").trim().toLowerCase()).digest("hex")}`
async function authLimit(req, res, next) {
	const route = req.path
	// За прокси адрес сокета общий. Заголовкам клиента не доверяем; основной лимит — по аккаунту.
	const retry = await consume(`${route}:ip:${req.socket.remoteAddress}`, route === "/login" ? 5000 : 30, 900)
		|| await consume(accountKey(route, req.body?.username), route === "/login" ? 10 : 20, 900)
	if (retry) return res.set("Retry-After", String(retry)).status(429).json({ error: "Слишком много попыток. Повторите позже." })
	next()
}
const clearLogin = (username) => db.query("DELETE FROM auth_rate_limits WHERE key = $1", [accountKey("/login", username)])
module.exports = { consume, authLimit, clearLogin }

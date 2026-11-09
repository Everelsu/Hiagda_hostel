// Пуш-уведомления на телефон/компьютер (Web Push): объявления коменданта и ответы по заявкам
// приходят, даже когда кабинет закрыт. Ключи VAPID создаются сами при первом запуске и лежат
// в базе (попадают в бэкап — после восстановления подписки продолжают работать).
const webpush = require("web-push")
const db = require("./db")
const crypto = require("node:crypto")

function validSubscription({ endpoint, keys } = {}) {
	try {
		const url = new URL(endpoint)
		const host = url.hostname
		const allowed = ["fcm.googleapis.com", "android.googleapis.com"].includes(host)
			|| ["push.services.mozilla.com", "push.apple.com", "notify.windows.com"].some((domain) => host === domain || host.endsWith(`.${domain}`))
		if (!allowed || url.protocol !== "https:" || url.port || url.username || url.password || url.hash || endpoint.length > 4096) return false
		if (![keys?.p256dh, keys?.auth].every((key) => typeof key === "string" && /^[A-Za-z0-9_-]+={0,2}$/.test(key))) return false
		const publicKey = Buffer.from(keys.p256dh, "base64url")
		if (publicKey.length !== 65 || publicKey[0] !== 4 || Buffer.from(keys.auth, "base64url").length !== 16) return false
		crypto.ECDH.convertKey(publicKey, "prime256v1")
		return true
	} catch { return false }
}

let ready = null
async function init() {
	let row = await db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get()
	if (!row) {
		const keys = webpush.generateVAPIDKeys()
		await db.prepare("INSERT INTO settings (key, value) VALUES ('vapid', ?) ON CONFLICT (key) DO NOTHING").run(JSON.stringify(keys))
		row = await db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get()
	}
	const { publicKey, privateKey } = JSON.parse(row.value)
	// Apple и Mozilla требуют контакт владельца; задаётся в .env
	webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", publicKey, privateKey)
	return publicKey
}
const publicKey = () => (ready ??= init().catch((e) => ((ready = null), Promise.reject(e))))

// payload: { title, body, url, tag }. Ошибки доставки не роняют запрос; мёртвые подписки удаляются.
async function send(userIds, payload) {
	const ids = [...new Set(userIds)].filter(Boolean)
	if (!ids.length) return
	const subs = await db.prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY(?)").all(ids)
	if (!subs.length) return
	await publicKey()
	const body = JSON.stringify(payload)
	await Promise.all(
		subs.map(async (s) => {
			const subscription = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }
			if (!validSubscription(subscription)) return db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(s.id)
			return webpush.sendNotification(subscription, body, { TTL: 86400 }).catch(async (e) => {
				if (e.statusCode === 404 || e.statusCode === 410) await db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(s.id)
				else console.warn("push:", e.statusCode || e.message)
			})
		},
		),
	)
}

// Не ждём доставку в обработчике запроса
const notify = (userIds, payload) => send(userIds, payload).catch((e) => console.warn("push:", e.message))

module.exports = { publicKey, notify, validSubscription }

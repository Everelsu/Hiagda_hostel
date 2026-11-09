const { WebSocketServer, WebSocket } = require("ws")
const { verifySession } = require("./auth")
const db = require("./db")

// Весь персонал, включая ремонтную службу: заявки и снятые с продажи номера её касаются
// напрямую, без неё ремонтник не получал ни одного живого уведомления.
const STAFF_ROLES = new Set(["admin", "editor", "observer", "maintenance"])

function createRealtimeServer(server) {
	const clients = new Set()
	const wss = new WebSocketServer({ noServer: true })

	server.on("upgrade", async (req, socket, head) => {
		const url = new URL(req.url, "http://localhost")
		if (url.pathname !== "/ws") return

		const token = url.searchParams.get("token")
		let user
		try {
			user = await verifySession(token)
		} catch {
			socket.destroy()
			return
		}

		wss.handleUpgrade(req, socket, head, (ws) => {
			ws.user = user
			ws.alive = true
			clients.add(ws)
			const expiry = setTimeout(() => ws.terminate(), Math.max(1, user.exp * 1000 - Date.now()))
			expiry.unref()
			ws.on("close", () => { clearTimeout(expiry); clients.delete(ws) })
			// Без слушателя 'error' обрыв соединения роняет весь процесс сервера.
			ws.on("error", () => {
				clients.delete(ws)
				ws.terminate()
			})
			ws.on("pong", () => (ws.alive = true))
			ws.send(JSON.stringify({ type: "ready" }))
		})
	})

	// Оборванные соединения (закрытая крышка ноутбука, обрыв связи) сами о себе не сообщают —
	// вычищаем их пингом, иначе список клиентов растёт до перезапуска сервера.
	const heartbeat = setInterval(() => {
		for (const client of clients) {
			if (!client.alive) {
				clients.delete(client)
				client.terminate()
				continue
			}
			client.alive = false
			client.ping()
		}
	}, 30000)
	heartbeat.unref?.()
	wss.on("close", () => clearInterval(heartbeat))

	async function broadcast(type, payload = {}, canReceive = () => true) {
		const message = JSON.stringify({ type, ...payload })
		// Повторная проверка закрывает и гонку «подключение одновременно со сбросом пароля».
		const targets = [...clients]
		if (!targets.length) return
		try {
			const users = await db.prepare("SELECT id, auth_version FROM users WHERE id = ANY(?)").all([...new Set(targets.map((c) => c.user.id))])
			const versions = new Map(users.map((u) => [u.id, u.auth_version]))
			for (const client of targets) {
				if (versions.get(client.user.id) !== (client.user.auth_version ?? 0) || client.user.exp * 1000 <= Date.now()) { client.terminate(); continue }
				if (client.readyState === WebSocket.OPEN && canReceive(client.user)) client.send(message)
			}
		} catch (e) { console.error("WebSocket: не удалось проверить доступ:", e.message) }
	}

	return {
		broadcast,
		disconnectUser(id) {
			for (const client of clients) if (client.user.id === id) client.terminate()
		},
		staff(type, payload) {
			broadcast(type, payload, (user) => STAFF_ROLES.has(user.role))
		},
	}
}

module.exports = { createRealtimeServer, STAFF_ROLES }

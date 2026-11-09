const { Worker, isMainThread, parentPort } = require("node:worker_threads")
const { availableParallelism } = require("node:os")

const validPassword = (p) => typeof p === "string" && p.length >= 6 && Buffer.byteLength(p, "utf8") <= 72
module.exports.validPassword = validPassword

if (!isMainThread) {
	const bcrypt = require("bcryptjs")
	parentPort.on("message", ({ operation, password, hash }) => {
		try { parentPort.postMessage({ result: operation === "hash" ? bcrypt.hashSync(password, 10) : bcrypt.compareSync(password, hash) }) }
		catch { parentPort.postMessage({ error: "Не удалось обработать пароль" }) }
	})
} else {
	// bcrypt вычисляет на CPU: отдельные потоки оставляют API и соединения с БД отзывчивыми.
	const slots = []
	const queue = []
	const limit = Math.max(1, Math.min(4, availableParallelism() - 1))
	function next(slot) {
		if (slot.job || !queue.length) return
		slot.job = queue.shift()
		slot.worker.ref()
		slot.worker.postMessage({ operation: slot.job.operation, password: slot.job.password, hash: slot.job.hash })
	}
	function createSlot() {
		const slot = { worker: new Worker(__filename), job: null }
		slots.push(slot)
		slot.worker.unref()
		slot.worker.on("message", ({ result, error }) => {
			const job = slot.job
			slot.job = null
			slot.worker.unref()
			if (error) job.reject(new Error(error))
			else job.resolve(result)
			next(slot)
		})
		slot.worker.on("error", () => {}) // exit обработает как ошибку, так и неожиданное завершение.
		slot.worker.on("exit", () => {
			slots.splice(slots.indexOf(slot), 1)
			slot.job?.reject(new Error("Не удалось проверить пароль"))
			if (queue.length) next(createSlot())
		})
		return slot
	}
	function submit(operation, password, hash) {
		if (queue.length >= 1024) return Promise.reject(Object.assign(new Error("Слишком много попыток входа. Повторите позже."), { status: 503 }))
		return new Promise((resolve, reject) => {
			queue.push({ operation, password, hash, resolve, reject })
			const idle = slots.find((slot) => !slot.job)
			if (idle) next(idle)
			else if (slots.length < limit) next(createSlot())
		})
	}
	module.exports.comparePassword = (password, hash) =>
		typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72 || typeof hash !== "string" ? Promise.resolve(false) : submit("compare", password, hash)
	module.exports.hashPassword = (password) => validPassword(password) ? submit("hash", password) : Promise.reject(Object.assign(new Error("Пароль: минимум 6 символов, максимум 72 байта UTF-8"), { status: 400 }))
}

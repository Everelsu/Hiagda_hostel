import { reactive } from "vue"

export const toasts = reactive([])
const timers = new Map()
let nextId = 0

function schedule(id, ms) {
	clearTimeout(timers.get(id))
	timers.set(
		id,
		setTimeout(() => {
			timers.delete(id)
			dismissToast(id)
		}, ms),
	)
}

export function dismissToast(id) {
	clearTimeout(timers.get(id))
	timers.delete(id)
	const i = toasts.findIndex((x) => x.id === id)
	if (i >= 0) toasts.splice(i, 1)
}

export function pauseToast(id) {
	const t = toasts.find((x) => x.id === id)
	if (!t || !timers.has(id)) return
	clearTimeout(timers.get(id))
	timers.delete(id)
	t._remaining = Math.max(800, t._endsAt - Date.now())
}

export function resumeToast(id) {
	const t = toasts.find((x) => x.id === id)
	if (!t || timers.has(id)) return
	const ms = t._remaining || 2000
	t._endsAt = Date.now() + ms
	schedule(id, ms)
}

function push(message, variant, action = null, ms = 3200) {
	// Дедупликация одинаковых подряд: не плодим стопку одинаковых плашек
	const existing = toasts.find((x) => x.message === message && x.variant === variant && !action && !x.action)
	if (existing) {
		existing._endsAt = Date.now() + ms
		existing._remaining = ms
		schedule(existing.id, ms)
		return existing.id
	}
	const t = { id: ++nextId, message, variant, action, _endsAt: Date.now() + ms, _remaining: ms }
	toasts.push(t)
	schedule(t.id, ms)
	return t.id
}

export function toast(message, variant = "info") {
	return push(message, variant)
}
toast.success = (m) => push(m, "success")
// Ошибки висят чуть дольше, чтобы успеть прочитать
toast.error = (m) => push(m, "error", null, 5000)
toast.info = (m) => push(m, "info")
// Тост с кнопкой (например «Отменить» после переноса брони) — висит дольше, чтобы успеть нажать
toast.action = (m, label, run, variant = "success") => push(m, variant, { label, run }, 7000)

import { reactive } from "vue"

export const toasts = reactive([])
const timers = new Map()
const MAX_VISIBLE = 3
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

export function clearToasts() {
	for (const id of [...timers.keys()]) {
		clearTimeout(timers.get(id))
		timers.delete(id)
	}
	toasts.splice(0, toasts.length)
}

export function pauseToast(id) {
	const t = toasts.find((x) => x.id === id)
	if (!t || !timers.has(id)) return
	clearTimeout(timers.get(id))
	timers.delete(id)
	t.paused = true
	t._remaining = Math.max(800, t._endsAt - Date.now())
}

export function resumeToast(id) {
	const t = toasts.find((x) => x.id === id)
	if (!t || timers.has(id)) return
	t.paused = false
	const ms = t._remaining || 2000
	t._endsAt = Date.now() + ms
	schedule(id, ms)
}

function push(message, variant, action = null, ms = 3600, group = null) {
	// Дедупликация: обновляем существующую плашку вместо спама стопкой (включая тосты с кнопкой)
	const existing = toasts.find((x) =>
		group ? x.group === group : x.message === message && x.variant === variant && x.action?.label === action?.label,
	)
	if (existing) {
		existing.message = message
		existing.variant = variant
		existing.action = action
		existing.count = (existing.count || 1) + 1
		existing.ms = ms
		existing.paused = false
		existing._endsAt = Date.now() + ms
		existing._remaining = ms
		schedule(existing.id, ms)
		return existing.id
	}
	// Не держим больше MAX_VISIBLE уведомлений одновременно — старые уходят
	while (toasts.length >= MAX_VISIBLE) dismissToast(toasts[0].id)

	const t = {
		id: ++nextId,
		message,
		variant,
		action,
		group,
		count: 1,
		ms,
		paused: false,
		_endsAt: Date.now() + ms,
		_remaining: ms,
	}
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
// Тост с кнопкой (например «Отменить» после переноса брони)
toast.action = (m, label, run, variant = "success", group = null) => push(m, variant, { label, run }, 6000, group || `act:${label}`)

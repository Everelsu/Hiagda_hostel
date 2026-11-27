<script setup>
import { ref, onMounted, onUnmounted, nextTick } from "vue"
import IconButton from "./IconButton.vue"

defineProps({ title: String, subtitle: String, width: { type: String, default: "480px" } })
const emit = defineEmits(["close"])

const panelEl = ref(null)
const bodyEl = ref(null)
const topFade = ref(false)
const bottomFade = ref(false)
let ro = null
let prevFocus = null

function updateFade() {
	const el = bodyEl.value
	if (!el) return
	topFade.value = el.scrollTop > 4
	bottomFade.value = el.scrollHeight - el.clientHeight - el.scrollTop > 4
}

function onKey(e) {
	// Esc, уже обработанный диалогом подтверждения или выпадашкой, сюда не доходит
	if (e.key === "Escape" && !e.defaultPrevented) return emit("close")
	// Ctrl+Enter / ⌘+Enter — быстрое сохранение по главной кнопке в футере
	if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.defaultPrevented) {
		const btn = panelEl.value?.querySelector(".k-drawer__foot .k-btn--primary:not(:disabled), .k-drawer__foot [type='submit']:not(:disabled)")
		if (btn) {
			e.preventDefault()
			btn.click()
		}
	}
}

onMounted(async () => {
	prevFocus = document.activeElement
	document.addEventListener("keydown", onKey)
	document.body.style.overflow = "hidden"
	await nextTick()
	updateFade()
	// Автофокус в первое поле формы, чтобы можно было сразу печатать без клика мышью
	if (bodyEl.value && !panelEl.value?.contains(document.activeElement)) {
		const first = bodyEl.value.querySelector("input:not([disabled]):not([type='hidden']):not([type='file']), textarea:not([disabled]), select:not([disabled])")
		first?.focus?.()
	}
	if (bodyEl.value && typeof ResizeObserver !== "undefined") {
		ro = new ResizeObserver(updateFade)
		ro.observe(bodyEl.value)
	}
})
onUnmounted(() => {
	document.removeEventListener("keydown", onKey)
	document.body.style.overflow = ""
	ro?.disconnect()
	if (prevFocus && typeof prevFocus.focus === "function" && document.contains(prevFocus)) {
		prevFocus.focus()
	}
})
</script>

<template>
	<Teleport to="body">
		<div class="k-drawer">
			<div class="k-drawer__scrim" @click="emit('close')" />
			<aside ref="panelEl" class="k-drawer__panel" :style="{ '--drawer-w': width }" role="dialog" aria-modal="true">
				<div class="k-drawer__handle" aria-hidden="true" />
				<header class="k-drawer__head">
					<div class="k-drawer__titles">
						<slot name="head">
							<h3 class="k-drawer__title">{{ title }}</h3>
							<p v-if="subtitle" class="k-drawer__subtitle">{{ subtitle }}</p>
						</slot>
					</div>
					<IconButton icon="x" label="Закрыть" size="sm" @click="emit('close')" />
				</header>
				<div class="k-drawer__body-wrap">
					<div class="k-drawer__fade k-drawer__fade--top" :class="{ on: topFade }" aria-hidden="true" />
					<div ref="bodyEl" class="k-drawer__body" @scroll.passive="updateFade"><slot /></div>
					<div class="k-drawer__fade k-drawer__fade--bot" :class="{ on: bottomFade }" aria-hidden="true" />
				</div>
				<footer v-if="$slots.foot" class="k-drawer__foot"><slot name="foot" /></footer>
			</aside>
		</div>
	</Teleport>
</template>

<style scoped>
.k-drawer {
	position: fixed;
	inset: 0;
	z-index: var(--z-drawer);
	display: flex;
	align-items: center;
	justify-content: center;
	padding: var(--gap-lg);
}
.k-drawer__scrim {
	position: absolute;
	inset: 0;
	background: linear-gradient(to bottom, rgba(14, 16, 22, 0.42) 0%, rgba(10, 12, 18, 0.68) 100%);
	backdrop-filter: blur(5px);
	animation: k-fade 180ms ease-out;
}
.k-drawer__panel {
	position: relative;
	width: min(var(--drawer-w, 480px), calc(100vw - 2 * var(--gap-lg)));
	max-height: min(88vh, calc(100dvh - 2 * var(--gap-lg)));
	display: flex;
	flex-direction: column;
	overflow: hidden;
	background: var(--color-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-xl);
	box-shadow: 0 20px 50px rgba(0, 0, 0, 0.28), var(--shadow-floating);
	animation: k-pop 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.k-drawer__handle {
	display: none;
}
.k-drawer__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-md);
	padding: var(--gap-md) var(--gap-lg);
	border-bottom: 1px solid var(--color-divider);
	flex-shrink: 0;
}
.k-drawer__titles {
	flex: 1;
	min-width: 0;
}
.k-drawer__title {
	font-size: var(--font-size-lg);
	color: var(--color-contrast);
	line-height: 1.25;
}
.k-drawer__subtitle {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	margin: 2px 0 0;
}
.k-drawer__body-wrap {
	position: relative;
	flex: 1 1 auto;
	min-height: 0;
	display: flex;
	flex-direction: column;
}
.k-drawer__body {
	flex: 1 1 auto;
	min-height: 0;
	overflow-y: auto;
	padding: var(--gap-lg);
	display: flex;
	flex-direction: column;
	gap: var(--gap-md);
}
.k-drawer__fade {
	pointer-events: none;
	position: absolute;
	left: 0;
	right: 0;
	height: 20px;
	z-index: 2;
	opacity: 0;
	transition: opacity 160ms ease;
}
.k-drawer__fade.on {
	opacity: 1;
}
.k-drawer__fade--top {
	top: 0;
	background: linear-gradient(to bottom, var(--color-raised-bg), transparent);
}
.k-drawer__fade--bot {
	bottom: 0;
	background: linear-gradient(to top, var(--color-raised-bg), transparent);
}
.k-drawer__foot {
	display: flex;
	justify-content: flex-end;
	align-items: center;
	gap: var(--gap-sm);
	padding: var(--gap-md) var(--gap-lg);
	border-top: 1px solid var(--color-divider);
	background: color-mix(in srgb, var(--color-bg) 45%, var(--color-raised-bg));
	flex-shrink: 0;
}
@keyframes k-fade {
	from {
		opacity: 0;
	}
}
@keyframes k-pop {
	from {
		opacity: 0;
		transform: translateY(8px) scale(0.97);
	}
}
@media (max-width: 600px) {
	.k-drawer {
		align-items: flex-end;
		padding: 0;
	}
	.k-drawer__panel {
		width: 100vw;
		max-height: 92dvh;
		border-radius: 20px 20px 0 0;
		border-bottom: none;
		padding-bottom: env(safe-area-inset-bottom);
		animation: k-sheet 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.k-drawer__handle {
		display: block;
		width: 2.25rem;
		height: 0.25rem;
		margin: 0.5rem auto 0;
		border-radius: var(--radius-max);
		background: var(--color-divider);
		flex-shrink: 0;
	}
	@keyframes k-sheet {
		from {
			transform: translateY(100%);
		}
	}
}
</style>

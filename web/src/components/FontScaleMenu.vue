<script setup>
import { ref, onMounted, onUnmounted } from "vue"
import { fontScale, setFontScale, FONT_SCALES } from "@/utils/theme"

const root = ref(null)
const open = ref(false)

function pick(v) {
	setFontScale(v)
}
function step(dir) {
	const idx = FONT_SCALES.findIndex((s) => s.value === fontScale.value)
	const next = Math.max(0, Math.min(FONT_SCALES.length - 1, (idx < 0 ? 1 : idx) + dir))
	setFontScale(FONT_SCALES[next].value)
}
function onDocDown(e) {
	if (open.value && root.value && !root.value.contains(e.target)) open.value = false
}
function onKey(e) {
	if (open.value && e.key === "Escape") open.value = false
}
onMounted(() => {
	document.addEventListener("pointerdown", onDocDown)
	document.addEventListener("keydown", onKey)
})
onUnmounted(() => {
	document.removeEventListener("pointerdown", onDocDown)
	document.removeEventListener("keydown", onKey)
})
</script>

<template>
	<div ref="root" class="fscale">
		<button
			type="button"
			class="fscale__btn"
			:class="{ active: open || fontScale !== 'md' }"
			title="Размер текста интерфейса"
			aria-label="Размер текста интерфейса"
			:aria-expanded="open"
			@click="open = !open"
		>
			<span class="fscale__aa">Аа</span>
		</button>

		<Transition name="fpop">
			<div v-if="open" class="fscale__pop" role="menu">
				<div class="fscale__head">
					<span>Размер текста</span>
					<div class="fscale__pm">
						<button type="button" :disabled="fontScale === 'sm'" aria-label="Уменьшить текст" @click="step(-1)">А−</button>
						<button type="button" :disabled="fontScale === 'xl'" aria-label="Увеличить текст" @click="step(1)">А+</button>
					</div>
				</div>
				<div class="fscale__opts">
					<button
						v-for="s in FONT_SCALES"
						:key="s.value"
						type="button"
						class="fscale__opt"
						:class="{ on: fontScale === s.value }"
						@click="pick(s.value)"
					>
						<span>{{ s.label }}</span>
						<span class="fscale__pct">{{ s.pct }}</span>
					</button>
				</div>
			</div>
		</Transition>
	</div>
</template>

<style scoped>
.fscale {
	position: relative;
	display: inline-flex;
}
.fscale__btn {
	display: inline-grid;
	place-items: center;
	min-width: 2.25rem;
	height: 2.25rem;
	padding: 0 0.5rem;
	border: 1px solid transparent;
	border-radius: var(--radius-md);
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-weight: 700;
	cursor: pointer;
	transition: background var(--speed-fast), color var(--speed-fast), border-color var(--speed-fast);
}
.fscale__btn:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.fscale__btn.active {
	color: var(--color-brand-text);
	background: var(--color-brand-highlight);
}
.fscale__aa {
	font-size: 0.9rem;
	letter-spacing: -0.02em;
	line-height: 1;
}
.fscale__pop {
	position: absolute;
	right: 0;
	top: calc(100% + 6px);
	z-index: var(--z-popover);
	width: 210px;
	padding: 10px;
	background: var(--color-super-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-lg);
	box-shadow: var(--shadow-floating), 0 12px 30px rgba(0, 0, 0, 0.22);
	display: grid;
	gap: 8px;
}
.fscale__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	font-size: 12px;
	font-weight: 700;
	color: var(--color-secondary);
	padding: 0 2px;
}
.fscale__pm {
	display: flex;
	gap: 4px;
}
.fscale__pm button {
	height: 24px;
	padding: 0 7px;
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-sm);
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
	font-size: 12px;
	font-weight: 700;
	cursor: pointer;
}
.fscale__pm button:hover:not(:disabled) {
	border-color: var(--color-brand);
	color: var(--color-brand-text);
}
.fscale__pm button:disabled {
	opacity: 0.35;
	cursor: default;
}
.fscale__opts {
	display: grid;
	gap: 3px;
}
.fscale__opt {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 6px 8px;
	border: 1px solid transparent;
	border-radius: var(--radius-sm);
	background: transparent;
	color: var(--color-contrast);
	font: inherit;
	font-size: 13px;
	cursor: pointer;
	text-align: left;
}
.fscale__opt:hover {
	background: var(--color-button-bg);
}
.fscale__opt.on {
	background: var(--color-brand-highlight);
	border-color: color-mix(in srgb, var(--color-brand) 35%, transparent);
	color: var(--color-brand-text);
	font-weight: 700;
}
.fscale__pct {
	font-size: 12px;
	color: var(--color-secondary);
	font-variant-numeric: tabular-nums;
}
.fscale__opt.on .fscale__pct {
	color: var(--color-brand-text);
}
.fpop-enter-active,
.fpop-leave-active {
	transition: opacity 120ms ease, transform 120ms ease;
}
.fpop-enter-from,
.fpop-leave-to {
	opacity: 0;
	transform: translateY(-4px);
}
</style>

<script setup>
// Плавающая нижняя панель массовых действий в стиле Noctrinth
import Button from "./Button.vue"

defineProps({
	count: { type: Number, default: 0 },
	total: { type: Number, default: 0 },
	allSelected: { type: Boolean, default: false },
})
const emit = defineEmits(["toggle-all", "clear"])
</script>

<template>
	<Teleport to="body">
		<Transition name="k-dock">
			<div v-if="count > 0" class="k-dock" role="toolbar">
				<span class="k-dock__cnt">Выбрано <b>{{ count }}</b></span>
				<span class="k-dock__sep" />
				<slot />
				<span class="k-dock__sep" />
				<Button v-if="total > 0" size="sm" variant="ghost" @click="emit('toggle-all')">
					{{ allSelected ? "Снять все" : `Все (${total})` }}
				</Button>
				<Button size="sm" variant="ghost" icon="x" title="Снять выделение" @click="emit('clear')" />
			</div>
		</Transition>
	</Teleport>
</template>

<style scoped>
.k-dock {
	position: fixed;
	left: 50%;
	bottom: 1.5rem;
	transform: translateX(-50%);
	z-index: 95;
	display: flex;
	align-items: center;
	gap: var(--gap-xs);
	flex-wrap: wrap;
	max-width: calc(100vw - 2rem);
	padding: 8px 12px;
	border-radius: var(--radius-xl);
	background: color-mix(in srgb, var(--color-super-raised-bg) 92%, transparent);
	backdrop-filter: blur(12px);
	border: 1px solid color-mix(in srgb, var(--color-brand) 38%, var(--color-divider));
	box-shadow: 0 18px 44px rgba(0, 0, 0, 0.28), var(--shadow-floating);
	font-size: var(--font-size-sm);
}
.k-dock__cnt {
	color: var(--color-contrast);
	padding: 0 6px;
	white-space: nowrap;
	font-variant-numeric: tabular-nums;
}
.k-dock__sep {
	width: 1px;
	height: 20px;
	background: var(--color-divider);
	margin: 0 2px;
}
.k-dock-enter-active,
.k-dock-leave-active {
	transition: opacity 180ms ease-out, transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.k-dock-enter-from,
.k-dock-leave-to {
	opacity: 0;
	transform: translate(-50%, 16px) scale(0.97);
}
</style>

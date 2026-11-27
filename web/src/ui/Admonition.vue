<script setup>
// Информационная плашка в стиле Noctrinth (Admonition.vue)
import Icon from "@/components/Icon.vue"

defineProps({
	type: { type: String, default: "info" }, // info | success | warning | danger
	header: String,
	icon: String,
})
const ICONS = { info: "info", success: "check", warning: "alert-triangle", danger: "alert-triangle" }
</script>

<template>
	<div class="k-adm" :class="`k-adm--${type}`">
		<span class="k-adm__ico"><Icon :name="icon || ICONS[type] || 'info'" size="1.15rem" /></span>
		<div class="k-adm__body">
			<div v-if="header || $slots.header" class="k-adm__head"><slot name="header">{{ header }}</slot></div>
			<div class="k-adm__text"><slot /></div>
		</div>
		<div v-if="$slots.actions" class="k-adm__acts"><slot name="actions" /></div>
	</div>
</template>

<style scoped>
.k-adm {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr) auto;
	align-items: start;
	gap: var(--gap-md);
	padding: var(--gap-md) var(--gap-lg);
	border-radius: var(--radius-xl);
	border: 1px solid var(--color-divider);
	background: var(--color-raised-bg);
	color: var(--color-contrast);
	font-size: var(--font-size-sm);
	line-height: 1.45;
}
.k-adm__ico {
	display: inline-grid;
	place-items: center;
	margin-top: 1px;
}
.k-adm__body {
	display: grid;
	gap: 3px;
	min-width: 0;
}
.k-adm__head {
	font-weight: 700;
	color: var(--color-contrast);
}
.k-adm__text {
	color: var(--color-base);
}
.k-adm__acts {
	display: flex;
	align-items: center;
	gap: var(--gap-xs);
}
.k-adm--info {
	background: color-mix(in srgb, var(--color-blue) 8%, var(--color-raised-bg));
	border-color: color-mix(in srgb, var(--color-blue) 28%, var(--color-divider));
}
.k-adm--info .k-adm__ico {
	color: var(--color-blue);
}
.k-adm--success {
	background: color-mix(in srgb, var(--color-green) 8%, var(--color-raised-bg));
	border-color: color-mix(in srgb, var(--color-green) 28%, var(--color-divider));
}
.k-adm--success .k-adm__ico {
	color: var(--color-green);
}
.k-adm--warning {
	background: color-mix(in srgb, var(--color-orange) 10%, var(--color-raised-bg));
	border-color: color-mix(in srgb, var(--color-orange) 32%, var(--color-divider));
}
.k-adm--warning .k-adm__ico {
	color: var(--color-orange);
}
.k-adm--danger {
	background: color-mix(in srgb, var(--color-red) 10%, var(--color-raised-bg));
	border-color: color-mix(in srgb, var(--color-red) 32%, var(--color-divider));
}
.k-adm--danger .k-adm__ico {
	color: var(--color-red);
}
</style>

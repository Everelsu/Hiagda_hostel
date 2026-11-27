<script setup>
import CountUp from "./CountUp.vue"
defineProps({ value: [String, Number], label: String, accent: Boolean })
</script>

<template>
	<div class="k-stat" :class="{ 'k-stat--accent': accent }">
		<div class="k-stat__value"><CountUp :value="value" /></div>
		<div class="k-stat__label">{{ label }}</div>
	</div>
</template>

<style scoped>
.k-stat {
	background: var(--color-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-xl);
	padding: var(--gap-md) var(--gap-lg);
	box-shadow: var(--shadow-card);
	transition: border-color 150ms ease-out, transform 150ms ease-out;
}
.k-stat--accent {
	background: color-mix(in srgb, var(--color-brand) 10%, var(--color-raised-bg));
	border-color: color-mix(in srgb, var(--color-brand) 42%, var(--color-divider));
}
.k-stat__value {
	font-size: var(--font-size-xl);
	font-weight: var(--font-weight-extrabold);
	font-variant-numeric: tabular-nums;
	color: var(--color-contrast);
}
.k-stat--accent .k-stat__value {
	color: var(--color-brand-text);
}
.k-stat__label {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
</style>

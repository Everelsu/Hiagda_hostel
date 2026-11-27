<script setup>
import BrandMark from "@/components/BrandMark.vue"

defineProps({
	compact: Boolean,
})
</script>

<template>
	<div class="hata" :class="{ 'hata--compact': compact }">
		<BrandMark class="hata__mark" :size="compact ? '1.6rem' : '1.85rem'" />
		<div class="hata__text">
			<span class="hata__word" aria-label="Х.А.Т.А.">
				Х<i class="hata__dot">.</i>А<i class="hata__dot">.</i>Т<i class="hata__dot">.</i>А<i class="hata__dot">.</i>
			</span>
			<span v-if="!compact" class="hata__sub">АО «Хиагда»</span>
		</div>

		<div class="hata__tip" role="tooltip">
			<div class="hata__tip-title">Х.А.Т.А.</div>
			<div class="hata__tip-exp">
				<b>Х</b>иагдинская <b>А</b>втоматизированная <b>Т</b>аблица <b>А</b>партаментов
			</div>
		</div>
	</div>
</template>

<style scoped>
.hata {
	position: relative;
	display: inline-flex;
	align-items: center;
	gap: 0.6rem;
	cursor: default;
	user-select: none;
}
.hata__mark {
	flex-shrink: 0;
	transition: transform 280ms cubic-bezier(0.2, 0.9, 0.3, 1.2);
}
.hata:hover .hata__mark {
	transform: rotate(-12deg) scale(1.06);
}
.hata__text {
	display: flex;
	flex-direction: column;
	line-height: 1.05;
	min-width: 0;
}
.hata__word {
	font-size: 1.12rem;
	font-weight: 900;
	letter-spacing: 0.04em;
	color: var(--color-contrast);
}
.hata__dot {
	font-style: normal;
	color: var(--color-brand);
	margin-right: 1px;
}
.hata__sub {
	font-size: 0.68rem;
	font-weight: 600;
	color: var(--color-secondary);
	letter-spacing: 0.02em;
	margin-top: 2px;
}
.hata__tip {
	position: absolute;
	left: 0;
	top: calc(100% + 10px);
	z-index: var(--z-popover);
	width: 235px;
	padding: 10px 12px;
	border-radius: var(--radius-lg);
	background: var(--color-super-raised-bg);
	border: 1px solid var(--color-divider);
	box-shadow: 0 14px 34px rgba(0, 0, 0, 0.24), var(--shadow-floating);
	opacity: 0;
	visibility: hidden;
	transform: translateY(-4px) scale(0.97);
	transition: opacity 160ms ease, transform 160ms ease, visibility 160ms ease;
	pointer-events: none;
}
.hata:hover .hata__tip {
	opacity: 1;
	visibility: visible;
	transform: translateY(0) scale(1);
}
.hata__tip-title {
	font-size: 0.72rem;
	font-weight: 800;
	letter-spacing: 0.06em;
	color: var(--color-brand-text);
	margin-bottom: 4px;
}
.hata__tip-exp {
	font-size: 0.78rem;
	line-height: 1.38;
	color: var(--color-secondary);
	font-weight: 500;
}
.hata__tip-exp b {
	color: var(--color-contrast);
	font-weight: 800;
}
</style>

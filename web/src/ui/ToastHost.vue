<script setup>
import { toasts, dismissToast, clearToasts, pauseToast, resumeToast } from "@/toast"
import Icon from "@/components/Icon.vue"

const ICON = { success: "check", error: "alert-triangle", info: "info" }
</script>

<template>
	<Teleport to="body">
		<div class="n-stack" role="region" aria-label="Уведомления">
			<TransitionGroup name="n-toast" tag="div" class="n-stack__list">
				<div
					v-for="t in toasts"
					:key="t.id"
					class="n-toast"
					:class="[`n-toast--${t.variant || 'info'}`, { 'is-paused': t.paused }]"
					role="status"
					@mouseenter="pauseToast(t.id)"
					@mouseleave="resumeToast(t.id)"
				>
					<span class="n-toast__badge" aria-hidden="true">
						<Icon :name="ICON[t.variant] || 'info'" size="0.95rem" />
					</span>

					<div class="n-toast__body">
						<div class="n-toast__msg">
							<span>{{ t.message }}</span>
							<span v-if="t.count > 1" class="n-toast__cnt">×{{ t.count }}</span>
						</div>
						<div v-if="t.action" class="n-toast__acts">
							<button type="button" class="n-toast__act" @click.stop="dismissToast(t.id); t.action.run()">
								{{ t.action.label }}
							</button>
						</div>
					</div>

					<button type="button" class="n-toast__close" title="Закрыть" aria-label="Закрыть уведомление" @click.stop="dismissToast(t.id)">
						<Icon name="x" size="0.9rem" />
					</button>

					<span class="n-toast__bar" :style="{ '--t-ms': (t.ms || 3600) + 'ms' }" :key="t.id + '-' + t.count" />
				</div>
			</TransitionGroup>

			<button v-if="toasts.length > 1" type="button" class="n-stack__clear" @click="clearToasts">
				Скрыть все ({{ toasts.length }})
			</button>
		</div>
	</Teleport>
</template>

<style scoped>
/* Стек уведомлений в стиле Noctrinth (NotificationStack + NotificationToast):
   справа сверху, с кнопкой закрытия, без спама и с плавным выездом справа */
.n-stack {
	position: fixed;
	top: calc(var(--topbar-h, 3.5rem) + 0.75rem);
	right: 1rem;
	z-index: var(--z-toast, 220);
	width: min(390px, calc(100vw - 1.5rem));
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 8px;
	pointer-events: none;
}
.n-stack__list {
	width: 100%;
	display: flex;
	flex-direction: column;
	gap: 10px;
}
.n-stack__clear {
	pointer-events: auto;
	padding: 4px 10px;
	border: 1px solid var(--color-divider);
	border-radius: 999px;
	background: var(--color-super-raised-bg);
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
	box-shadow: var(--shadow-card);
	transition: color 0.12s, border-color 0.12s;
}
.n-stack__clear:hover {
	color: var(--color-contrast);
	border-color: var(--color-brand);
}

.n-toast {
	pointer-events: auto;
	position: relative;
	overflow: hidden;
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 12px 12px 14px;
	border-radius: 16px;
	border: 1px solid var(--color-divider);
	background: var(--color-super-raised-bg);
	color: var(--color-contrast);
	box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.16);
	font-size: var(--font-size-sm);
	--tc: var(--color-blue);
}
.n-toast--success {
	--tc: var(--color-green);
}
.n-toast--error {
	--tc: var(--color-red);
}
.n-toast--info {
	--tc: var(--color-blue);
}

.n-toast__badge {
	flex-shrink: 0;
	width: 28px;
	height: 28px;
	border-radius: 10px;
	display: grid;
	place-items: center;
	background: color-mix(in srgb, var(--tc) 16%, transparent);
	color: var(--tc);
}
.n-toast__body {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-top: 3px;
}
.n-toast__msg {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	line-height: 1.35;
	font-weight: 600;
	word-break: break-word;
}
.n-toast__cnt {
	font-size: 11px;
	font-weight: 800;
	padding: 1px 6px;
	border-radius: 999px;
	background: var(--color-button-bg);
	color: var(--color-secondary);
	font-variant-numeric: tabular-nums;
}
.n-toast__acts {
	display: flex;
	align-items: center;
	gap: 6px;
}
.n-toast__act {
	padding: 5px 11px;
	border: 1px solid var(--color-brand);
	border-radius: var(--radius-sm);
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
	transition: filter 0.12s, transform 0.1s;
}
.n-toast__act:hover {
	filter: brightness(1.06);
}
.n-toast__act:active {
	transform: scale(0.97);
}
.n-toast__close {
	flex-shrink: 0;
	width: 26px;
	height: 26px;
	margin: -2px -2px 0 0;
	display: grid;
	place-items: center;
	border: none;
	border-radius: 8px;
	background: transparent;
	color: var(--color-secondary);
	cursor: pointer;
	transition: background 0.12s, color 0.12s;
}
.n-toast__close:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.n-toast__bar {
	position: absolute;
	left: 0;
	right: 0;
	bottom: 0;
	height: 2.5px;
	background: color-mix(in srgb, var(--tc) 75%, transparent);
	transform-origin: left center;
	animation: n-toast-life var(--t-ms, 3600ms) linear forwards;
}
.n-toast.is-paused .n-toast__bar {
	animation-play-state: paused;
}
@keyframes n-toast-life {
	from {
		transform: scaleX(1);
	}
	to {
		transform: scaleX(0);
	}
}

.n-toast-enter-active,
.n-toast-leave-active,
.n-toast-move {
	transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}
.n-toast-enter-from,
.n-toast-leave-to {
	opacity: 0;
	transform: translateX(100%) scale(0.95);
}
</style>

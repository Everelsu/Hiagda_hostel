<script setup>
// Кнопка копирования с мгновенной анимацией галочки (в стиле Noctrinth CopyCode)
import { ref } from "vue"
import Icon from "@/components/Icon.vue"
import { toast } from "@/toast"

const props = defineProps({
	text: { type: String, required: true },
	label: { type: String, default: "Скопировать" },
	toastText: { type: String, default: "" },
})
const copied = ref(false)
let timer = 0

async function copy() {
	try {
		await navigator.clipboard.writeText(props.text)
		copied.value = true
		if (props.toastText) toast.success(props.toastText)
		clearTimeout(timer)
		timer = setTimeout(() => (copied.value = false), 1500)
	} catch {}
}
</script>

<template>
	<button
		type="button"
		class="k-copy"
		:class="{ ok: copied }"
		:title="copied ? 'Скопировано!' : label"
		:aria-label="label"
		@click.stop="copy"
	>
		<Icon :name="copied ? 'check' : 'copy'" size="0.95em" />
		<slot />
	</button>
</template>

<style scoped>
.k-copy {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	min-width: 2rem;
	height: 2rem;
	padding: 0 6px;
	border: 1px solid transparent;
	border-radius: var(--radius-md);
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 600;
	cursor: pointer;
	transition: background-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out;
}
.k-copy:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.k-copy:active {
	transform: scale(0.94);
}
.k-copy.ok {
	color: var(--color-green);
	background: var(--color-green-bg);
}
</style>

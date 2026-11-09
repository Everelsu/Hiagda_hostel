<script setup>
import Modal from "@/components/Modal.vue"
import { Button } from "@/ui"
const props = defineProps({ codes: Array, username: String })
const emit = defineEmits(["done"])
function save() {
	const url = URL.createObjectURL(new Blob([`Хиагда — резервные коды администратора\nЛогин: ${props.username}\nКаждый код действует один раз. Храните отдельно от пароля.\n\n${props.codes.join("\n")}\n`], { type: "text/plain;charset=utf-8" }))
	const link = document.createElement("a")
	link.href = url
	link.download = "hiagda-recovery-codes.txt"
	link.click()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
	<Modal title="Сохраните резервные коды" persistent @close="emit('done')">
		<p>Логин: <b>{{ username }}</b>. Каждый код позволяет один раз задать новый пароль администратора. Сохраните их в надёжном месте отдельно от пароля. Повторно увидеть эти коды нельзя.</p>
		<pre class="codes">{{ codes.join("\n") }}</pre>
		<template #foot>
			<Button variant="secondary" @click="save">Скачать .txt</Button>
			<Button @click="emit('done')">Коды сохранены</Button>
		</template>
	</Modal>
</template>

<style scoped>
.codes { font-size: clamp(0.65rem, 2.8vw, 0.9rem); line-height: 1.9; user-select: all; overflow-x: auto; }
</style>

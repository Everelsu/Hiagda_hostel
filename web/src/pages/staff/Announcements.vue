<script setup>
import { dateTime as fmt } from "@/utils/date"
import { ref, computed, onMounted } from "vue"
import { api, post, put, del } from "@/api/client"
import { toast } from "@/toast"
import Icon from "@/components/Icon.vue"
import {
	PageHeader, Card, Button, IconButton, Drawer, Field, Input, Textarea, Select,
	Switch, EmptyState, Skeleton, Chip, SegmentedControl, Admonition, confirm,
} from "@/ui"

const items = ref([])
const hotels = ref([])
const loading = ref(true)
const editing = ref(null)
const busy = ref(false)

const q = ref("")
const fHotel = ref("")
const fPin = ref("all")
const PIN_OPTIONS = [
	{ value: "all", label: "Все" },
	{ value: "pinned", label: "Закреплённые" },
]
const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е")

const visibleItems = computed(() => {
	const n = norm(q.value.trim())
	return items.value.filter((a) => {
		if (fPin.value === "pinned" && !a.pinned) return false
		if (fHotel.value === "__all__" && a.hotel_id) return false
		if (fHotel.value && fHotel.value !== "__all__" && String(a.hotel_id) !== String(fHotel.value)) return false
		if (!n) return true
		return [a.title, a.body, a.hotel_name, a.author].filter(Boolean).some((v) => norm(v).includes(n))
	})
})

const editingHotelName = computed(() => {
	if (!editing.value?.hotel_id) return "Все гостиницы"
	return hotels.value.find((h) => String(h.id) === String(editing.value.hotel_id))?.name || "Выбранная гостиница"
})

const blank = () => ({ id: null, hotel_id: "", title: "", body: "", pinned: false })

async function load() {
	items.value = await api("/announcements")
}
onMounted(async () => {
	try {
		hotels.value = await api("/hotels")
		await load()
	} finally {
		loading.value = false
	}
})

function open(a) {
	editing.value = a ? { ...a, hotel_id: a.hotel_id ?? "", pinned: !!a.pinned } : blank()
}
async function togglePin(a) {
	try {
		await put("/announcements/" + a.id, { hotel_id: a.hotel_id || null, title: a.title, body: a.body, pinned: !a.pinned })
		toast.success(a.pinned ? "Объявление откреплено" : "Объявление закреплено вверху")
		load()
	} catch (e) {
		toast.error(e.message)
	}
}
async function save() {
	const e = editing.value
	if (!e.title.trim() || !e.body.trim()) return toast.error("Заполните заголовок и текст")
	busy.value = true
	try {
		const payload = { hotel_id: e.hotel_id || null, title: e.title.trim(), body: e.body.trim(), pinned: e.pinned }
		if (e.id) await put("/announcements/" + e.id, payload)
		else await post("/announcements", payload)
		editing.value = null
		toast.success(e.id ? "Объявление обновлено" : "Объявление опубликовано")
		load()
	} catch (err) {
		toast.error(err.message)
	} finally {
		busy.value = false
	}
}
async function remove(a) {
	if (!(await confirm({ title: `Удалить «${a.title}»?`, message: "Объявление исчезнет из кабинетов вахтовиков.", danger: true, confirmLabel: "Удалить" }))) return
	try {
		await del("/announcements/" + a.id)
		toast.success("Объявление удалено")
		load()
	} catch (e) {
		toast.error(e.message)
	}
}
</script>

<template>
	<div class="grid">
		<PageHeader title="Объявления" subtitle="Сообщения для вахтовиков — появляются в их личном кабинете и в пуш-уведомлениях" icon="megaphone">
			<template #actions><Button variant="primary" icon="plus" @click="open(null)">Новое объявление</Button></template>
		</PageHeader>

		<Admonition type="info" icon="megaphone">
			Объявление для <b>«Всех гостиниц»</b> увидят все проживающие, а для конкретной — только жильцы этого дома.
			Закреплённые всегда остаются наверху ленты.
		</Admonition>

		<Card v-if="!loading && items.length" pad="md" class="ann-filt">
			<Input v-model="q" clearable placeholder="Поиск по заголовку, тексту или автору…" style="flex: 1; min-width: 14rem" />
			<Select v-model="fHotel" style="width: auto">
				<option value="">Все объявления</option>
				<option value="__all__">Только общие (все гостиницы)</option>
				<option v-for="h in hotels" :key="h.id" :value="h.id">{{ h.name }}</option>
			</Select>
			<SegmentedControl v-model="fPin" :options="PIN_OPTIONS" />
			<span class="muted" style="font-size: var(--font-size-xs); white-space: nowrap">{{ visibleItems.length }} из {{ items.length }}</span>
		</Card>

		<Skeleton v-if="loading" variant="card" :count="2" />
		<Card v-else-if="!visibleItems.length">
			<EmptyState
				icon="megaphone"
				:title="items.length ? 'Ничего не найдено' : 'Объявлений пока нет'"
				:text="items.length ? 'Измените поиск или фильтр.' : 'Опубликуйте первое — его сразу увидят вахтовики в своём кабинете.'"
			>
				<Button v-if="!items.length" variant="primary" icon="plus" @click="open(null)">Создать объявление</Button>
			</EmptyState>
		</Card>
		<div v-else class="ann-grid">
			<Card v-for="(a, i) in visibleItems" :key="a.id" pad="lg" class="k-rise" :class="{ 'ann-pinned': a.pinned }" :style="{ '--i': i }">
				<template #title>
					<h3 class="ann-title"><Icon v-if="a.pinned" name="pin" class="ann-pin" />{{ a.title }}</h3>
					<div class="ann-meta">
						<Chip :color="a.hotel_name ? 'var(--color-blue)' : 'var(--color-brand)'" dot>{{ a.hotel_name || "Все гостиницы" }}</Chip>
						<Chip v-if="a.pinned" color="var(--color-orange)">Закреплено</Chip>
						<span>{{ fmt(a.created_at) }}<template v-if="a.author"> · {{ a.author }}</template></span>
					</div>
				</template>
				<template #actions>
					<IconButton icon="pin" :label="a.pinned ? 'Открепить' : 'Закрепить вверху'" size="sm" @click="togglePin(a)" />
					<IconButton icon="pencil" label="Изменить" size="sm" @click="open(a)" />
					<IconButton icon="trash" label="Удалить" size="sm" variant="danger" @click="remove(a)" />
				</template>
				<p class="ann-body">{{ a.body }}</p>
			</Card>
		</div>

		<Drawer v-if="editing" :title="editing.id ? 'Изменить объявление' : 'Новое объявление'" width="540px" @close="editing = null">
			<Field label="Кому показать" hint="«Все гостиницы» — увидят все проживающие; конкретная гостиница — только её жильцы">
				<Select v-model="editing.hotel_id">
					<option value="">Все гостиницы</option>
					<option v-for="h in hotels" :key="h.id" :value="h.id">{{ h.name }}</option>
				</Select>
			</Field>
			<Field label="Заголовок"><Input v-model="editing.title" placeholder="Например: Плановое отключение горячей воды" /></Field>
			<Field label="Текст объявления"><Textarea v-model="editing.body" :rows="4" placeholder="Укажите время, причину и куда обращаться при вопросах…" /></Field>
			<Switch v-model="editing.pinned" label="Закрепить вверху ленты (не уедет вниз при новых объявлениях)" />

			<div v-if="editing.title.trim() || editing.body.trim()" class="ann-preview">
				<div class="ann-preview__cap">Как увидит вахтовик в кабинете</div>
				<div class="ann-preview__card">
					<div class="ann-preview__head">
						<b><Icon v-if="editing.pinned" name="pin" class="ann-pin" />{{ editing.title.trim() || "Без заголовка" }}</b>
						<Chip :color="editing.hotel_id ? 'var(--color-blue)' : 'var(--color-brand)'" dot>{{ editingHotelName }}</Chip>
					</div>
					<p class="ann-preview__body">{{ editing.body.trim() || "Текст объявления…" }}</p>
				</div>
			</div>

			<template #foot>
				<Button variant="ghost" @click="editing = null">Отмена</Button>
				<Button variant="primary" icon="send" :loading="busy" @click="save">{{ editing.id ? "Сохранить" : "Опубликовать" }}</Button>
			</template>
		</Drawer>
	</div>
</template>

<style scoped>
.ann-filt {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	flex-wrap: wrap;
}
.ann-pinned {
	border-color: color-mix(in srgb, var(--color-brand) 35%, var(--color-divider));
}
.ann-title {
	font-size: var(--font-size-lg);
	line-height: 1.3;
}
.ann-pin {
	color: var(--color-brand-text);
	margin-right: 6px;
}
.ann-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px var(--gap-sm);
	margin-top: 6px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.ann-body {
	margin: 0;
	white-space: pre-wrap;
	line-height: 1.5;
}
.ann-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
	gap: var(--gap-md);
	align-items: start;
}
.ann-preview {
	display: grid;
	gap: 6px;
	margin-top: 4px;
}
.ann-preview__cap {
	font-size: var(--font-size-xs);
	font-weight: 700;
	color: var(--color-secondary);
	text-transform: uppercase;
	letter-spacing: 0.04em;
}
.ann-preview__card {
	padding: var(--gap-md);
	border-radius: var(--radius-lg);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	display: grid;
	gap: 6px;
}
.ann-preview__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-sm);
	flex-wrap: wrap;
	color: var(--color-contrast);
}
.ann-preview__body {
	margin: 0;
	font-size: var(--font-size-sm);
	color: var(--color-base);
	white-space: pre-wrap;
}
</style>

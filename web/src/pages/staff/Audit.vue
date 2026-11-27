<script setup>
import { ref, computed, onMounted } from "vue"
import { api } from "@/api/client"
import { PageHeader, Card, Input, Select, SegmentedControl, DataTable, Chip } from "@/ui"
import { dateTime } from "@/utils/date"

const rows = ref([])
const loading = ref(true)
const q = ref("")
const fUser = ref("")
const fMethod = ref("")

const METHOD_COLOR = {
	POST: "var(--color-green)",
	PUT: "var(--color-blue)",
	PATCH: "var(--color-purple)",
	DELETE: "var(--color-red)",
}
const METHOD_OPTIONS = [
	{ value: "", label: "Все" },
	{ value: "POST", label: "Создание" },
	{ value: "PUT", label: "Изменение" },
	{ value: "PATCH", label: "Массовые" },
	{ value: "DELETE", label: "Удаление" },
]

const columns = [
	{ key: "created_at", label: "Когда", sortable: true },
	{ key: "username", label: "Пользователь", sortable: true },
	{ key: "summary", label: "Действие", sortable: true },
	{ key: "method", label: "Метод · путь", sortable: true },
]

const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е")
const users = computed(() => [...new Set(rows.value.map((r) => r.username).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru")))

const filtered = computed(() => {
	const n = norm(q.value.trim())
	return rows.value.filter((r) => {
		if (fUser.value && r.username !== fUser.value) return false
		if (fMethod.value && r.method !== fMethod.value) return false
		if (!n) return true
		return [r.username, r.summary, r.path, r.method].filter(Boolean).some((v) => norm(v).includes(n))
	})
})

onMounted(async () => {
	try {
		rows.value = await api("/audit?limit=500")
	} finally {
		loading.value = false
	}
})
</script>

<template>
	<div class="grid">
		<PageHeader title="Журнал действий" subtitle="Кто и что менял в системе" icon="info" />

		<Card pad="md" class="afilt">
			<Input v-model="q" clearable placeholder="Поиск по действию, пути или логину…" style="flex: 1; min-width: 14rem" />
			<Select v-if="users.length > 1" v-model="fUser" style="width: auto">
				<option value="">Все пользователи</option>
				<option v-for="u in users" :key="u" :value="u">{{ u }}</option>
			</Select>
			<SegmentedControl v-model="fMethod" :options="METHOD_OPTIONS" />
			<span class="muted" style="font-size: var(--font-size-xs); white-space: nowrap">{{ filtered.length }} из {{ rows.length }}</span>
		</Card>

		<DataTable :columns="columns" :rows="filtered" :loading="loading" :page-size="50" empty-title="Записей нет">
			<template #cell-created_at="{ value }"><span class="muted nowrap">{{ dateTime(value) }}</span></template>
			<template #cell-username="{ value }"><b class="contrast">{{ value || "—" }}</b></template>
			<template #cell-method="{ row }">
				<span class="row" style="gap: 6px; flex-wrap: nowrap">
					<Chip :color="METHOD_COLOR[row.method] || 'var(--color-gray)'">{{ row.method }}</Chip>
					<span class="muted mono" style="font-size: var(--font-size-xs)">{{ row.path }}</span>
				</span>
			</template>
		</DataTable>
	</div>
</template>

<style scoped>
.afilt {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	flex-wrap: wrap;
}
.mono {
	font-family: var(--font-mono);
}
</style>

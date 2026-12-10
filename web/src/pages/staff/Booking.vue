<script setup>
// Бронирование: календарь броней и поиск свободных мест в одном разделе (переключение вкладками).
import { ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { Tabs, PageHeader, Button } from "@/ui"
import { useAuthStore } from "@/stores/auth"
import Rack from "@/pages/staff/Rack.vue"
import Availability from "@/pages/staff/Availability.vue"
import BulkPlacementModal from "@/components/BulkPlacementModal.vue"

const auth = useAuthStore()
const canEdit = auth.can("editor")
const showBulkPlace = ref(false)
const rackKey = ref(0)

const route = useRoute()
const router = useRouter()
// Позволяем открыть сразу на нужной вкладке: /app/rack?tab=free
const tab = ref(route.query.tab === "free" ? "free" : "calendar")
const options = [
	{ value: "calendar", label: "Календарь броней", icon: "calendar" },
	{ value: "free", label: "Свободные места", icon: "search" },
]

// Вкладка живёт в адресе: ссылку можно переслать, обновление страницы её не сбрасывает.
watch(tab, (v) => {
	const query = { ...route.query }
	if (v === "free") query.tab = "free"
	else delete query.tab
	router.replace({ query }).catch(() => {})
})
</script>

<template>
	<div class="grid">
		<PageHeader
			title="Бронирование"
			icon="calendar"
			:subtitle="
				tab === 'calendar'
					? 'Строка — спальное место, столбец — сутки. Протяните по пустым клеткам, чтобы заселить'
					: 'Места, свободные все ночи периода, — чтобы сразу заселить вахту'
			"
		>
			<template v-if="canEdit" #actions>
				<Button variant="primary" icon="users" @click="showBulkPlace = true">Массовое заселение</Button>
			</template>
		</PageHeader>
		<Tabs v-model="tab" :options="options" />
		<Rack v-if="tab === 'calendar'" :key="rackKey" />
		<Availability v-else />
		<BulkPlacementModal v-if="showBulkPlace" @close="showBulkPlace = false" @saved="showBulkPlace = false; rackKey++" />
	</div>
</template>

<script setup>
import { dateTime as fmt } from "@/utils/date"
import { ref, onMounted, onUnmounted, computed } from "vue"
import { useRoute } from "vue-router"
import { api, put, patch, del } from "@/api/client"
import { onRealtime } from "@/realtime"
import { useAuthStore } from "@/stores/auth"
import { toast } from "@/toast"
import Icon from "@/components/Icon.vue"
import IssueThread from "@/components/IssueThread.vue"
import PhotoView from "@/components/PhotoView.vue"
import { PageHeader, FilterBar, Input, Select, DataTable, Drawer, Button, Chip, StatusDot, SegmentedControl, confirm } from "@/ui"

const route = useRoute()
const auth = useAuthStore()
const canDelete = auth.can("editor")
const canAct = auth.canRepair
const all = ref([])
const hotels = ref([])
const loading = ref(true)
const selectedIds = ref(new Set())
const bulkBusy = ref(false)
let paintVal = null // true = выделяем, false = снимаем, null = не тянем
let lastChkId = null

function setSel(id, on) {
	const has = selectedIds.value.has(id)
	if (has === on) return
	const next = new Set(selectedIds.value)
	if (on) next.add(id)
	else next.delete(id)
	selectedIds.value = next
}
function onChkDown(id, e) {
	e.preventDefault()
	e.stopPropagation()
	// Shift+клик — выделяем весь диапазон от прошлого чекбокса
	if (e.shiftKey && lastChkId != null) {
		const list = items.value
		const a = list.findIndex((i) => i.id === lastChkId)
		const b = list.findIndex((i) => i.id === id)
		if (a >= 0 && b >= 0) {
			const [from, to] = a < b ? [a, b] : [b, a]
			const next = new Set(selectedIds.value)
			for (let k = from; k <= to; k++) next.add(list[k].id)
			selectedIds.value = next
			lastChkId = id
			return
		}
	}
	paintVal = !selectedIds.value.has(id)
	setSel(id, paintVal)
	lastChkId = id
	document.addEventListener("pointerup", stopPaint, { once: true })
}
function onChkEnter(id) {
	if (paintVal === null) return
	setSel(id, paintVal)
	lastChkId = id
}
function stopPaint() {
	paintVal = null
}
const fStatus = ref("")
const fQuery = ref("")
// С карты приходят сразу с нужным домом: /app/issues?hotel_id=1
const fHotel = ref(route.query.hotel_id ? String(route.query.hotel_id) : "")
const fAmenity = ref("")
const amenityOptions = computed(() => [...new Set(all.value.map((i) => i.amenity_name).filter(Boolean))].sort((a, b) => collator.compare(a, b)))
const hasFilters = computed(() => !!(fStatus.value || fQuery.value || fHotel.value || fAmenity.value))
function resetFilters() {
	const reloadNeeded = !!fHotel.value
	fStatus.value = ""
	fQuery.value = ""
	fHotel.value = ""
	fAmenity.value = ""
	if (reloadNeeded) load()
}
const sortKey = ref("status")
const sortDir = ref(1)
const sortVal = computed({
	get: () => `${sortKey.value}:${sortDir.value}`,
	set: (v) => {
		const [k, d] = String(v).split(":")
		sortKey.value = k
		sortDir.value = Number(d) || 1
	},
})
const active = ref(null)

const STATUSES = ["Новая", "В работе", "Починено"]
const STATUS_COLOR = { Новая: "var(--color-red)", "В работе": "var(--color-orange)", Починено: "var(--color-green)" }
const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })
const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е")
const columns = computed(() => [
	...(canAct ? [{ key: "_sel", label: "", width: "40px" }] : []),
	{ key: "hotel_name", label: "Размещение", sortable: true, sortBy: (a, b) => collator.compare(String(a.hotel_name ?? ""), String(b.hotel_name ?? "")) || collator.compare(String(a.room_number ?? ""), String(b.room_number ?? "")) },
	{ key: "amenity_name", label: "Объект", sortable: true, sortBy: (a, b) => collator.compare(String(a.amenity_name ?? ""), String(b.amenity_name ?? "")) || collator.compare(String(a.room_number ?? ""), String(b.room_number ?? "")) },
	{ key: "comment", label: "Проблема", sortable: true, sortBy: (a, b) => (Number(a.comments_count || 0) - Number(b.comments_count || 0)) || String(b.created_at || "").localeCompare(String(a.created_at || "")) },
	{ key: "created_at", label: "Подана", sortable: true },
	{ key: "status", label: "Статус", sortable: true, sortBy: (a, b) => (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) || String(b.created_at || "").localeCompare(String(a.created_at || "")) },
])

function toggleSel(id) {
	const next = new Set(selectedIds.value)
	if (next.has(id)) next.delete(id)
	else next.add(id)
	selectedIds.value = next
}
const allVisibleSelected = computed(() => items.value.length > 0 && items.value.every((i) => selectedIds.value.has(i.id)))
function toggleSelectAll() {
	if (allVisibleSelected.value) selectedIds.value = new Set()
	else selectedIds.value = new Set(items.value.map((i) => i.id))
}
async function bulkStatus(status) {
	const ids = [...selectedIds.value]
	if (!ids.length) return
	bulkBusy.value = true
	try {
		await patch("/issues/bulk", { ids, status })
		selectedIds.value = new Set()
		await load(true)
		toast.success(`Обновлено заявок: ${ids.length} → «${status}»`)
	} catch (e) {
		toast.error(e.message)
	} finally {
		bulkBusy.value = false
	}
}
async function bulkDelete() {
	const ids = [...selectedIds.value]
	if (!ids.length) return
	if (!(await confirm({ title: `Удалить выбранные заявки (${ids.length})?`, message: "Заявки пропадут вместе с перепиской — и у вахтовиков тоже.", danger: true, confirmLabel: "Удалить" }))) return
	bulkBusy.value = true
	try {
		await patch("/issues/bulk", { ids, action: "delete" })
		selectedIds.value = new Set()
		await load(true)
		toast.success(`Удалено заявок: ${ids.length}`)
	} catch (e) {
		toast.error(e.message)
	} finally {
		bulkBusy.value = false
	}
}

// Грузим все заявки дома, а по статусу фильтруем на месте — тогда счётчики на кнопках
// честные для всех статусов, а не только для выбранного
async function load(quiet = false) {
	if (!quiet) loading.value = true
	try {
		all.value = await api("/issues" + (fHotel.value ? "?hotel_id=" + fHotel.value : ""))
		// открытая карточка — свежие статус и данные
		if (active.value) {
			const fresh = all.value.find((i) => i.id === active.value.id)
			if (fresh) active.value = { ...fresh }
		}
	} finally {
		loading.value = false
	}
}
const items = computed(() => {
	const q = norm(fQuery.value.trim())
	return all.value.filter((i) => {
		if (fStatus.value && i.status !== fStatus.value) return false
		if (fAmenity.value && i.amenity_name !== fAmenity.value) return false
		if (!q) return true
		return [i.hotel_name, i.room_number, i.amenity_name, i.comment, i.user_name].filter(Boolean).some((v) => norm(v).includes(q))
	})
})
onMounted(async () => {
	hotels.value = await api("/hotels")
	await load()
})

// Новые заявки, смена статуса, сообщения — список обновляется сам
let timer = 0
const stopRealtime = onRealtime((e) => {
	if (e.type !== "issues:changed" && e.type !== "issue:comment") return
	if (e.deleted && active.value?.id === e.issueId) active.value = null
	clearTimeout(timer)
	timer = setTimeout(() => load(true), 250)
})
onUnmounted(() => {
	stopRealtime()
	clearTimeout(timer)
	document.removeEventListener("pointerup", stopPaint)
})

async function removeIssue(issue) {
	const ok = await confirm({
		title: "Удалить заявку?",
		message: `«${issue.amenity_name || "Заявка"}» в № ${issue.room_number} пропадёт вместе с перепиской — и у вахтовика тоже. Для починенных лучше оставить статус «Починено».`,
		danger: true,
		confirmLabel: "Удалить заявку",
	})
	if (!ok) return
	try {
		await del("/issues/" + issue.id)
		active.value = null
		all.value = all.value.filter((i) => i.id !== issue.id)
		toast.success("Заявка удалена")
	} catch (e) {
		toast.error(e.message)
	}
}

const counts = computed(() => {
	const c = { Новая: 0, "В работе": 0, Починено: 0 }
	for (const i of all.value) c[i.status] = (c[i.status] || 0) + 1
	return c
})
const statusOptions = computed(() => [
	{ value: "", label: "Все", count: all.value.length },
	{ value: "Новая", label: "Новые", count: counts.value["Новая"] },
	{ value: "В работе", label: "В работе", count: counts.value["В работе"] },
	{ value: "Починено", label: "Готово", count: counts.value["Починено"] },
])

async function setStatus(issue, status) {
	try {
		await put("/issues/" + issue.id + "/status", { status })
		issue.status = status
		const row = all.value.find((i) => i.id === issue.id)
		if (row) row.status = status
		if (active.value?.id === issue.id) active.value.status = status
		toast.success("Статус: " + status)
	} catch (e) {
		toast.error(e.message)
	}
}
</script>

<template>
	<div class="grid">
		<PageHeader title="Заявки на ремонт" icon="wrench" />

		<div class="row wrap" style="gap: var(--gap-sm); align-items: center">
			<SegmentedControl v-model="fStatus" :options="statusOptions" />
			<Input v-model="fQuery" clearable placeholder="Поиск по номеру, объекту, тексту…" style="flex: 1; min-width: 14rem" />
			<Select v-model="fHotel" style="width: auto" title="Гостиница" @change="load()"><option value="">Все гостиницы</option><option v-for="h in hotels" :key="h.id" :value="h.id">{{ h.name }}</option></Select>
			<Select v-if="amenityOptions.length > 1" v-model="fAmenity" style="width: auto" title="Объект / удобство"><option value="">Все объекты</option><option v-for="a in amenityOptions" :key="a" :value="a">{{ a }}</option></Select>
			<Select v-model="sortVal" style="width: auto" title="Сортировка">
				<option value="status:1">Сначала срочные (Новые → В работе → Готово)</option>
				<option value="status:-1">Сначала готовые</option>
				<option value="created_at:-1">По дате (сначала новые)</option>
				<option value="created_at:1">По дате (сначала старые)</option>
				<option value="hotel_name:1">По гостинице и номеру (возрастание)</option>
				<option value="hotel_name:-1">По гостинице и номеру (убывание)</option>
				<option value="amenity_name:1">По объекту / удобству (А → Я)</option>
				<option value="comment:-1">По обсуждениям (больше комментариев)</option>
			</Select>
			<Button v-if="hasFilters" size="sm" variant="ghost" icon="x" @click="resetFilters">Сбросить</Button>
		</div>

		<DataTable
			v-model:sort-key="sortKey"
			v-model:sort-dir="sortDir"
			:columns="columns"
			:rows="items"
			:loading="loading"
			:page-size="50"
			@row-click="active = { ...$event }"
			empty-title="Заявок нет — всё исправно"
			empty-icon="check"
		>
			<template #cell-_sel="{ row }">
				<div
					class="chk-hit"
					title="Зажмите и проведите, чтобы выделить несколько (или Shift+клик)"
					@pointerdown="onChkDown(row.id, $event)"
					@pointerenter="onChkEnter(row.id)"
					@click.stop
				>
					<span class="chk" :class="{ on: selectedIds.has(row.id) }">
						<Icon v-if="selectedIds.has(row.id)" name="check" size="0.8rem" />
					</span>
				</div>
			</template>
			<template #cell-hotel_name="{ row }">
				<div class="contrast" style="font-weight: 700">{{ row.hotel_name }} · № {{ row.room_number }}</div>
			</template>
			<template #cell-amenity_name="{ value }">
				<span v-if="value">{{ value }}</span>
				<span v-else class="muted">—</span>
			</template>
			<template #cell-comment="{ row }">
				<span>{{ row.comment }}</span>
				<span v-if="row.comments_count" class="muted" style="font-size: var(--font-size-xs)"> · <Icon name="message-square" size="0.85em" /> {{ row.comments_count }}</span>
			</template>
			<template #cell-created_at="{ row }"><span class="muted" style="font-size: var(--font-size-xs)">{{ row.user_name || "—" }}<br />{{ fmt(row.created_at) }}</span></template>
			<template #cell-status="{ value }"><Chip :color="STATUS_COLOR[value]" dot>{{ value }}</Chip></template>
		</DataTable>

		<Drawer v-if="active" :title="`Заявка · ${active.hotel_name} № ${active.room_number}`" width="520px" @close="active = null">
			<div v-if="active.amenity_name" class="muted" style="font-size: var(--font-size-sm)">Объект: <b class="contrast">{{ active.amenity_name }}</b></div>
			<p style="margin: var(--gap-sm) 0 0; white-space: pre-wrap">{{ active.comment }}</p>
			<PhotoView v-if="active.photo" :src="active.photo" alt="Фото заявки" />
			<div style="margin-top: var(--gap-md)">
				<label style="font-size: var(--font-size-xs); color: var(--color-secondary)">Статус</label>
				<div class="row wrap" style="gap: var(--gap-xs); margin-top: var(--gap-xs)">
					<Button v-for="s in STATUSES" :key="s" size="sm" :variant="active.status === s ? 'primary' : 'default'" @click="setStatus(active, s)">{{ s }}</Button>
					<Button v-if="canDelete" size="sm" variant="ghost" icon="trash" class="del-btn" @click="removeIssue(active)">Удалить</Button>
				</div>
			</div>
			<IssueThread :issue-id="active.id" :closed="active.status === 'Починено'" closed-hint="Заявка закрыта. Чтобы написать, верните её «В работу» кнопкой выше." />
		</Drawer>

		<!-- Плавающая панель массовых действий (всегда под рукой, без скролла наверх) -->
		<Teleport to="body">
			<Transition name="dock">
				<div v-if="canAct && selectedIds.size" class="bulk-dock" role="toolbar">
					<span class="bulk-dock__cnt">Выбрано <b>{{ selectedIds.size }}</b></span>
					<span class="bulk-dock__sep" />
					<Button size="sm" :disabled="bulkBusy" @click="bulkStatus('В работе')">В работу</Button>
					<Button size="sm" variant="primary" icon="check" :disabled="bulkBusy" @click="bulkStatus('Починено')">Починено</Button>
					<Button v-if="canDelete" size="sm" variant="danger" icon="trash" :disabled="bulkBusy" @click="bulkDelete">Удалить</Button>
					<span class="bulk-dock__sep" />
					<Button size="sm" variant="ghost" @click="toggleSelectAll">{{ allVisibleSelected ? "Снять все" : "Все (" + items.length + ")" }}</Button>
					<Button size="sm" variant="ghost" icon="x" title="Снять выделение" @click="selectedIds = new Set()" />
				</div>
			</Transition>
		</Teleport>
	</div>
</template>

<style scoped>
.chk-hit {
	display: grid;
	place-items: center;
	width: 32px;
	height: 32px;
	margin: -6px;
	cursor: pointer;
	user-select: none;
	touch-action: none;
}
.chk {
	display: inline-grid;
	place-items: center;
	width: 18px;
	height: 18px;
	border-radius: 6px;
	border: 1.5px solid var(--color-button-border);
	background: var(--color-bg);
	color: var(--color-accent-contrast);
	transition: background-color 140ms ease-out, border-color 140ms ease-out, transform 140ms ease-out;
}
.chk-hit:hover .chk {
	border-color: var(--color-brand);
}
.chk.on {
	background: var(--color-brand);
	border-color: var(--color-brand);
}
.chk-hit:active .chk {
	transform: scale(0.9);
}
.bulk-dock {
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
.bulk-dock__cnt {
	color: var(--color-contrast);
	padding: 0 6px;
	white-space: nowrap;
	font-variant-numeric: tabular-nums;
}
.bulk-dock__sep {
	width: 1px;
	height: 20px;
	background: var(--color-divider);
	margin: 0 2px;
}
.dock-enter-active,
.dock-leave-active {
	transition: opacity 180ms ease-out, transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.dock-enter-from,
.dock-leave-to {
	opacity: 0;
	transform: translate(-50%, 16px) scale(0.97);
}
</style>

<style scoped>
.del-btn {
	margin-left: auto;
	color: var(--color-red);
}
</style>

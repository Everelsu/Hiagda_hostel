<script setup>
/**
 * Массовое заселение в 2 понятных шага:
 *  Шаг 1 — Кого заселяем (поиск + фильтры + чекбоксы, или вставка списка из Excel).
 *  Шаг 2 — Период, гостиница, автоподбор мест (сначала закреплённые, затем группировка по подразделению) и предпросмотр.
 */
import { ref, computed, watch, onMounted } from "vue"
import { api, post } from "@/api/client"
import { today, addDays, dm } from "@/utils/date"
import { toast } from "@/toast"
import { availability, makePlacementPlan, overlaps, pastedDate, validPeriod } from "@/utils/placement-plan.mjs"
import Modal from "@/components/Modal.vue"
import Icon from "@/components/Icon.vue"
import { Field, Input, Select, Button, Chip, SegmentedControl, DateRange, EmptyState, Skeleton, GridEditor } from "@/ui"

const props = defineProps({
	initialResidentIds: { type: Array, default: () => [] },
	initialHotelId: { type: [Number, String], default: "" },
})
const emit = defineEmits(["saved", "close"])

const loading = ref(true)
const loadingBeds = ref(false)
const saving = ref(false)

const residents = ref([])
const rotations = ref([])
const hotels = ref([])
const timeline = ref({ beds: [], stays: [], blocks: [] })
const timelineError = ref("")
let requestNumber = 0

// Шаг 1: выбор людей (если пришли с уже выделенными ID — сразу открываем Шаг 2)
const step = ref(props.initialResidentIds?.length ? 2 : 1)
const source = ref("pick") // pick | paste
const pickQuery = ref("")
const fRotation = ref("")
const fCompany = ref("")
const fDept = ref("")
const onlyAway = ref(true)
const pickedIds = ref(new Set((props.initialResidentIds || []).map(Number)))
const pickLimit = ref(80)
const pasteGridCols = [
	{ key: "full_name", label: "ФИО", width: "210px" },
	{ key: "tab_number", label: "Таб. №", width: "110px" },
	{ key: "company", label: "Организация", width: "160px" },
	{ key: "department", label: "Подразделение", width: "170px" },
	{ key: "date_from", label: "Заезд", width: "110px" },
	{ key: "date_to", label: "Выезд", width: "110px" },
]
const pasteGridInit = ref([])
const pasteDraft = ref([])
const defaultPasteRow = () => ({ full_name: "", tab_number: "", company: "", department: "", date_from: "", date_to: "" })

// Шаг 2: параметры заселения и автоподбора
const dateFrom = ref(today())
const dateTo = ref(addDays(today(), 15))
const stage = ref("expected")
const hotelId = ref(props.initialHotelId ? String(props.initialHotelId) : "")
const useOtherHotels = ref(false)
const overrides = ref({})
const manual = ref(new Map())
const excluded = ref(new Set())
const periodEditor = ref(null)
const roomPicker = ref(null)
const bedQuery = ref("")
const bedLimit = ref(30)
const onlyProblems = ref(false)
const useHomeBeds = ref(true)
const groupByTeam = ref(true)
const roomOrder = ref("empty_first") // empty_first | dense

const plan = ref([])
const previewLimit = ref(80)

const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").trim()
const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })
const rotationById = computed(() => new Map(rotations.value.map((r) => [r.id, r])))

const sourceOptions = [
	{ value: "pick", label: "Выбрать из базы" },
	{ value: "paste", label: "Вставить из Excel" },
]

const companies = computed(() => [...new Set(residents.value.map((r) => r.company).filter(Boolean))].sort((a, b) => collator.compare(a, b)))
const departments = computed(() => {
	const base = fCompany.value ? residents.value.filter((r) => r.company === fCompany.value) : residents.value
	return [...new Set(base.map((r) => r.department).filter(Boolean))].sort((a, b) => collator.compare(a, b))
})
watch(fCompany, () => {
	if (fDept.value && !departments.value.includes(fDept.value)) fDept.value = ""
})

const filteredPool = computed(() => {
	const q = norm(pickQuery.value)
	return residents.value.filter((r) => {
		if (onlyAway.value && r.stay_place) return false
		if (fRotation.value !== "" && (r.rotation ?? 0) !== Number(fRotation.value)) return false
		if (fCompany.value && r.company !== fCompany.value) return false
		if (fDept.value && r.department !== fDept.value) return false
		if (!q) return true
		return [r.full_name, r.tab_number, r.company, r.department, r.position].filter(Boolean).some((v) => norm(v).includes(q))
	})
})

function togglePick(id) {
	const next = new Set(pickedIds.value)
	if (next.has(id)) next.delete(id)
	else next.add(id)
	pickedIds.value = next
}
function pickAllFiltered() {
	const next = new Set(pickedIds.value)
	for (const r of filteredPool.value) next.add(r.id)
	pickedIds.value = next
}
function clearPicked() {
	pickedIds.value = new Set()
}

// Разбор строк из встроенной Excel-таблицы (сопоставляем с базой по табельному № или ФИО)
const parsedPaste = computed(() => {
	if (!pasteDraft.value.length) return []
	const byTab = new Map()
	const byName = new Map()
	for (const r of residents.value) {
		const tab = norm(r.tab_number)
		if (tab) byTab.set(tab, byTab.has(tab) ? null : r)
		const name = norm(r.full_name)
		if (!byName.has(name)) byName.set(name, [])
		byName.get(name).push(r)
	}
	const out = []
	const seen = new Set()
	for (let i = 0; i < pasteDraft.value.length; i++) {
		const row = pasteDraft.value[i]
		const full_name = String(row.full_name || "").trim()
		if (!full_name || norm(full_name) === "фио") continue
		const tab_number = String(row.tab_number || "").trim()
		const company = String(row.company || "").trim()
		const department = String(row.department || "").trim()
		const tab = norm(tab_number)
		const name = norm(full_name)
		const names = byName.get(name) || []
		const exact = tab && byTab.get(tab)
		const ambiguous = !exact && ((tab && byTab.has(tab)) || names.length > 1 || (tab && names[0]?.tab_number))
		const matched = ambiguous ? null : exact || names[0]
		const date_from = pastedDate(row.date_from)
		const date_to = pastedDate(row.date_to)
		const identity = matched ? `id:${matched.id}` : tab ? `tab:${tab}` : `name:${name}`
		const key = `${identity}:${date_from}:${date_to}`
		if (seen.has(key)) continue
		seen.add(key)
		out.push({
			key, isNew: !matched, date_from, date_to, identity,
			inputError: ambiguous ? "Неоднозначный профиль: проверьте ФИО и табельный номер в Excel" : "",
			resident: matched || { id: null, full_name, tab_number, company, department, rotation: null },
		})
	}
	return out
})

const chosenPeople = computed(() => {
	if (source.value === "paste") return parsedPaste.value
	return residents.value.filter((r) => pickedIds.value.has(r.id)).map((r) => ({ key: `id:${r.id}`, resident: r, isNew: false }))
})

const planPeople = computed(() => chosenPeople.value.filter(row => !excluded.value.has(row.key)).map(row => {
	const period = overrides.value[row.key] || row
	const custom = period.date_from || period.date_to
	return { ...row, date_from: custom ? period.date_from : dateFrom.value, date_to: custom ? period.date_to : dateTo.value }
}))
const bounds = computed(() => {
	let from = dateFrom.value
	let to = dateTo.value
	if (!validPeriod(from, to)) { from = ""; to = "" }
	for (const row of planPeople.value) {
		if (!validPeriod(row.date_from, row.date_to)) continue
		if (!from || row.date_from < from) from = row.date_from
		if (!to || row.date_to > to) to = row.date_to
	}
	return from && to ? `${from}:${to}` : ""
})
async function loadTimeline() {
	const request = ++requestNumber
	loadingBeds.value = Boolean(bounds.value)
	timelineError.value = ""
	if (!bounds.value) {
		timeline.value = { beds: [], stays: [], blocks: [] }
		buildPlan()
		return
	}
	try {
		const [from, to] = bounds.value.split(":")
		const result = await api("/housing/placement-timeline?" + new URLSearchParams({ from, to }))
		if (request === requestNumber) timeline.value = result
	} catch (e) {
		if (request === requestNumber) {
			timeline.value = { beds: [], stays: [], blocks: [] }
			timelineError.value = e.message
		}
	} finally {
		if (request === requestNumber) {
			loadingBeds.value = false
			buildPlan()
		}
	}
}
function buildPlan() {
	plan.value = makePlacementPlan(planPeople.value, timeline.value, {
		hotelId: hotelId.value, useOtherHotels: useOtherHotels.value, useHomeBeds: useHomeBeds.value,
		roomOrder: roomOrder.value, groupByTeam: groupByTeam.value, manual: manual.value,
	})
}

async function goToStep2() {
	if (!chosenPeople.value.length) return toast.error("Сначала выберите хотя бы одного человека")
	if (chosenPeople.value.length > 1000) return toast.error("За один раз выберите не больше 1000 строк")
	excluded.value = new Set()
	previewLimit.value = 80
	step.value = 2
	await loadTimeline()
}

onMounted(async () => {
	try {
		const [res, hts, rots] = await Promise.all([api("/residents"), api("/hotels"), api("/rotations").catch(() => [])])
		residents.value = res
		hotels.value = hts
		rotations.value = rots || []
		if (step.value === 2) {
			await loadTimeline()
		}
	} finally {
		loading.value = false
	}
})

watch(bounds, () => {
	if (step.value === 2) loadTimeline()
})
watch([planPeople, hotelId, useOtherHotels, useHomeBeds, groupByTeam, roomOrder], () => {
	if (step.value === 2 && !loadingBeds.value) buildPlan()
})
watch([step, source], (_, [previousStep, previousSource]) => {
	if (previousStep === 1 && previousSource === "paste") {
		pasteGridInit.value = pasteDraft.value.map(({ full_name, tab_number, company, department, date_from, date_to }, i) => ({
			id: i + 1, full_name, tab_number, company, department, date_from, date_to,
		}))
	}
})

const bedById = computed(() => new Map(timeline.value.beds.map(bed => [bed.bed_id, bed])))
const bedLabel = bed => bed ? `${bed.hotel_name} · № ${bed.room_number} · ${bed.bed_label}` : "Не назначено"
const visiblePlan = computed(() => onlyProblems.value ? plan.value.filter(row => row.warning || !row.bedId) : plan.value)
const outsideCount = computed(() => hotelId.value ? plan.value.filter(row => row.bedId &&
	bedById.value.get(row.bedId)?.hotel_id !== Number(hotelId.value)).length : 0)
const pickerRow = computed(() => plan.value.find(row => row.key === roomPicker.value))
const availableChoices = computed(() => {
	const row = pickerRow.value
	if (!row || row.reason === "blocked") return []
	const { bedBusy } = availability(timeline.value)
	const occupied = new Set(plan.value.filter(other => other !== row && other.bedId && overlaps(other, row)).map(other => other.bedId))
	const tokens = norm(bedQuery.value).split(/\s+/).filter(Boolean)
	return timeline.value.beds.filter(bed =>
		(!hotelId.value || useOtherHotels.value || bed.hotel_id === Number(hotelId.value)) &&
		!occupied.has(bed.bed_id) && !bedBusy(row, bed) &&
		tokens.every(token => norm(bedLabel(bed)).includes(token)),
	)
})
function pickRoom(row) {
	roomPicker.value = row.key
	bedQuery.value = ""
	bedLimit.value = 30
}
function onManualBed(row, id) {
	manual.value.set(row.key, id)
	roomPicker.value = null
	buildPlan()
}
function resetManualBed(row) {
	manual.value.delete(row.key)
	roomPicker.value = null
	buildPlan()
}
function removeFromPlan(key) {
	excluded.value.add(key)
	if (roomPicker.value === key) roomPicker.value = null
	if (periodEditor.value?.key === key) periodEditor.value = null
}
function editPeriod(row) {
	periodEditor.value = { key: row.key, date_from: row.date_from, date_to: row.date_to }
}
function applyPeriod(reset = false) {
	const { key, date_from, date_to } = periodEditor.value
	if (!reset && !validPeriod(date_from, date_to)) return toast.error("Выезд должен быть позже заезда")
	overrides.value[key] = reset ? { date_from: "", date_to: "" } : { date_from, date_to }
	periodEditor.value = null
}

const stats = computed(() => {
	let home = 0
	let auto = 0
	let none = 0
	let created = 0
	for (const r of plan.value) {
		if (r.isNew && r.bedId) created++
		if (!r.bedId) none++
		else if (r.reason === "home") home++
		else if (r.reason === "auto") auto++
	}
	return { total: plan.value.length, ready: plan.value.length - none, home, auto, none, created }
})

async function submit() {
	const ready = plan.value.filter((r) => r.bedId)
	if (!ready.length) return toast.error("Нет ни одного человека с назначенным местом")
	if (loadingBeds.value || timelineError.value || periodEditor.value) return
	saving.value = true
	try {
		const items = ready.map(row => ({
			resident_id: row.resident.id || undefined,
			resident: row.resident.id ? undefined : {
				full_name: row.resident.full_name, tab_number: row.resident.tab_number,
				company: row.resident.company, department: row.resident.department,
			},
			bed_id: row.bedId, date_from: row.date_from, date_to: row.date_to, stage: stage.value,
		}))
		const res = await post("/placements/bulk", { items })
		toast.success(`Заселено вахтовиков: ${res.created}`)
		emit("saved", res.created)
	} catch (e) {
		toast.error(e.message)
		await loadTimeline()
	} finally {
		saving.value = false
	}
}
</script>

<template>
	<Modal title="Массовое заселение" wide @close="emit('close')">
		<div class="bp-steps">
			<span class="bp-step" :class="{ on: step === 1, done: step > 1 }"><b>1</b> Кого заселяем</span>
			<span class="bp-sep" />
			<span class="bp-step" :class="{ on: step === 2 }"><b>2</b> Распределение по местам</span>
		</div>

		<Skeleton v-if="loading" variant="card" :count="3" />

		<!-- ШАГ 1: ВЫБОР ЛЮДЕЙ -->
		<div v-else-if="step === 1" class="bp">
			<div class="bp-row">
				<SegmentedControl v-model="source" :options="sourceOptions" />
				<span class="bp-free muted">Выбрано: <b class="contrast">{{ chosenPeople.length }}</b> чел.</span>
			</div>

			<template v-if="source === 'pick'">
				<div class="bp-box">
					<div class="bp-row">
						<Input v-model="pickQuery" clearable placeholder="Поиск по ФИО, таб. №, организации…" style="flex: 1; min-width: 13rem" />
						<Select v-model="fRotation" style="width: auto" title="Вахта">
							<option value="">Все вахты</option>
							<option v-for="rt in rotations" :key="rt.id" :value="String(rt.id)">{{ rt.name }}</option>
							<option value="0">Без вахты</option>
						</Select>
						<Select v-if="companies.length" v-model="fCompany" style="width: auto" title="Организация">
							<option value="">Все организации</option>
							<option v-for="c in companies" :key="c" :value="c">{{ c }}</option>
						</Select>
						<Select v-if="departments.length" v-model="fDept" style="width: auto" title="Подразделение">
							<option value="">Все подразделения</option>
							<option v-for="d in departments" :key="d" :value="d">{{ d }}</option>
						</Select>
					</div>
					<div class="bp-row">
						<label class="bp-chk">
							<input v-model="onlyAway" type="checkbox" />
							<span>Только кто сейчас не живёт</span>
						</label>
						<span style="flex: 1" />
						<Button size="sm" @click="pickAllFiltered">Выбрать всех по фильтру ({{ filteredPool.length }})</Button>
						<Button v-if="pickedIds.size" size="sm" variant="ghost" @click="clearPicked">Снять все</Button>
					</div>
				</div>

				<EmptyState v-if="!filteredPool.length" icon="users" title="Никого не найдено" text="Попробуйте изменить поиск или фильтры." />
				<div v-else class="bp-list">
					<label v-for="r in filteredPool.slice(0, pickLimit)" :key="r.id" class="bp-pick" :class="{ on: pickedIds.has(r.id) }">
						<input type="checkbox" :checked="pickedIds.has(r.id)" @change="togglePick(r.id)" />
						<div class="bp-who">
							<div class="bp-name">
								<b>{{ r.full_name }}</b>
								<Chip v-if="r.rotation && rotationById.get(r.rotation)" :color="rotationById.get(r.rotation).color" dot>{{ rotationById.get(r.rotation).name }}</Chip>
							</div>
							<div class="bp-sub">{{ [r.tab_number, r.department, r.company].filter(Boolean).join(" · ") || "—" }}</div>
						</div>
						<span v-if="r.home_place" class="bp-tag bp-tag--home" title="Закреплённое место">{{ r.home_place }}</span>
						<span v-else-if="r.stay_place" class="bp-tag">{{ r.stay_place }}</span>
					</label>
					<button v-if="filteredPool.length > pickLimit" type="button" class="bp-more" @click="pickLimit += 80">
						Показать ещё {{ Math.min(80, filteredPool.length - pickLimit) }} из {{ filteredPool.length - pickLimit }}
					</button>
				</div>
			</template>

			<div v-else class="bp-paste">
				<GridEditor
					embedded
					:columns="pasteGridCols"
					:rows="pasteGridInit"
					:default-row="defaultPasteRow"
					@change="pasteDraft = $event"
				/>
				<div class="muted" style="font-size: var(--font-size-xs)">
					Вставьте строки из Excel через <b>Ctrl+V</b> прямо в ячейки (поддерживается протяжка за угол, копирование и редактирование). Существующие профили найдутся по табельному № или ФИО, новые создадутся при сохранении. Колонки E/F можно заполнить датами заезда и выезда (дд.мм.гггг или гггг-мм-дд).
				</div>
			</div>
		</div>

		<!-- ШАГ 2: ПЕРИОД И РАСПРЕДЕЛЕНИЕ ПО МЕСТАМ -->
		<div v-else class="bp">
			<div class="bp-grid">
				<Field label="Период по умолчанию">
					<DateRange v-model:from="dateFrom" v-model:to="dateTo" style="width: 100%" />
				</Field>
				<Field label="Гостиница">
					<Select v-model="hotelId">
						<option value="">Все гостиницы</option>
						<option v-for="h in hotels" :key="h.id" :value="h.id">{{ h.name }}</option>
					</Select>
				</Field>
				<Field label="Состояние">
					<Select v-model="stage">
						<option value="expected">Ожидается заезд</option>
						<option value="checked_in">Проживает сразу</option>
					</Select>
				</Field>
			</div>

			<div class="bp-box">
				<div class="bp-row">
					<label class="bp-chk">
						<input v-model="useHomeBeds" type="checkbox" />
						<span>Сначала в закреплённые места</span>
					</label>
					<label class="bp-chk">
						<input v-model="groupByTeam" type="checkbox" />
						<span>Группировать по подразделению</span>
					</label>
					<Select v-model="roomOrder" style="width: auto" title="Порядок заполнения номеров">
						<option value="empty_first">Сначала пустые номера</option>
						<option value="dense">Дозаселять плотно</option>
					</Select>
					<label v-if="hotelId" class="bp-chk">
						<input v-model="useOtherHotels" type="checkbox" />
						<span>Искать в других гостиницах, если мест не хватит</span>
					</label>
				</div>
			</div>

			<p v-if="timelineError" class="bp-warning">{{ timelineError }} <Button size="sm" @click="loadTimeline">Обновить места</Button></p>
			<p v-else-if="loadingBeds" class="muted">Проверяем доступность мест…</p>
			<div class="bp-stats">
				<Chip color="var(--color-brand)">Выбрано: {{ stats.total }}</Chip>
				<Chip v-if="stats.home" color="var(--color-green)" dot>В закреплённые: {{ stats.home }}</Chip>
				<Chip v-if="stats.auto" color="var(--color-blue)" dot>Подобрано авто: {{ stats.auto }}</Chip>
				<Chip v-if="stats.created" color="var(--color-orange)">Новых профилей: {{ stats.created }}</Chip>
				<Chip v-if="stats.none" color="var(--color-red)" dot>Без назначения: {{ stats.none }}</Chip>
				<Chip v-if="outsideCount" color="var(--color-orange)">В других гостиницах: {{ outsideCount }}</Chip>
				<label class="bp-chk"><input v-model="onlyProblems" type="checkbox" /> С замечаниями</label>
			</div>
			<p v-if="hotelId && !useOtherHotels && stats.none && !loadingBeds" class="muted">
				Чтобы искать за пределами выбранной гостиницы, включите резервный подбор.
			</p>

			<div class="bp-list">
				<div v-for="row in visiblePlan.slice(0, previewLimit)" :key="row.key" class="bp-item" :class="{ bad: !row.bedId }">
					<div class="bp-who">
						<div class="bp-name">
							<b>{{ row.resident.full_name }}</b>
							<Chip v-if="row.resident.rotation && rotationById.get(row.resident.rotation)" :color="rotationById.get(row.resident.rotation).color" dot>{{ rotationById.get(row.resident.rotation).name }}</Chip>
							<Chip v-if="row.isNew" color="var(--color-orange)">новый</Chip>
						</div>
						<div class="bp-sub">{{ [row.resident.tab_number, row.resident.department, row.resident.company].filter(Boolean).join(" · ") || "—" }}</div>
					</div>
					<div class="bp-bed">
						<span v-if="row.reason === 'home'" class="bp-tag bp-tag--home">закреплён</span>
						<span v-else-if="row.reason === 'auto'" class="bp-tag">авто</span>
						<span v-else-if="row.reason === 'none'" class="bp-tag bp-tag--bad">нет места</span>
						<Button size="sm" :disabled="loadingBeds || row.reason === 'blocked'"
							@click="roomPicker === row.key ? roomPicker = null : pickRoom(row)">
							{{ bedLabel(bedById.get(row.bedId)) }}
						</Button>
						<Button size="sm" variant="ghost" :disabled="loadingBeds" @click="editPeriod(row)">
							{{ row.date_from && row.date_to ? `${dm(row.date_from)} – ${dm(row.date_to)}` : "Указать даты" }}
						</Button>
						<button type="button" class="bp-rm" title="Убрать из списка" @click="removeFromPlan(row.key)">
							<Icon name="x" size="0.85rem" />
						</button>
					</div>
					<div v-if="row.warning" class="bp-warning">{{ row.warning }}</div>
					<div v-if="periodEditor?.key === row.key" class="bp-row bp-editor">
						<DateRange v-model:from="periodEditor.date_from" v-model:to="periodEditor.date_to" />
						<Button size="sm" @click="applyPeriod()">Применить даты</Button>
						<Button size="sm" variant="ghost" @click="applyPeriod(true)">Общий период</Button>
						<Button size="sm" variant="ghost" @click="periodEditor = null">Отмена</Button>
					</div>
					<div v-if="roomPicker === row.key" class="bp-room-picker">
						<Input v-model="bedQuery" clearable placeholder="Найти гостиницу, номер или место" @update:model-value="bedLimit = 30" />
						<div class="bp-row">
							<span class="muted">Подходит: {{ availableChoices.length }}</span>
							<Button v-if="manual.has(row.key)" size="sm" variant="ghost" @click="resetManualBed(row)">Автоподбор</Button>
							<Button size="sm" variant="ghost" @click="onManualBed(row, null)">Не заселять</Button>
							<Button size="sm" variant="ghost" @click="roomPicker = null">Закрыть</Button>
						</div>
						<div class="bp-room-options">
							<button v-for="bed in availableChoices.slice(0, bedLimit)" :key="bed.bed_id" type="button"
								class="bp-room-option" :disabled="loadingBeds" @click="onManualBed(row, bed.bed_id)">
								{{ bedLabel(bed) }}
							</button>
						</div>
						<Button v-if="availableChoices.length > bedLimit" size="sm" variant="ghost" @click="bedLimit += 30">Ещё варианты</Button>
					</div>
				</div>
				<button v-if="visiblePlan.length > previewLimit" type="button" class="bp-more" @click="previewLimit += 80">
					Показать ещё {{ Math.min(80, visiblePlan.length - previewLimit) }} из {{ visiblePlan.length - previewLimit }}
				</button>
			</div>
		</div>

		<template #foot>
			<Button v-if="step === 2" variant="ghost" icon="chevron-left" @click="step = 1">Назад к выбору</Button>
			<span class="muted" style="font-size: var(--font-size-xs); margin-right: auto">
				<template v-if="step === 1">{{ source === "paste" ? "Вставьте список клавишами Ctrl+V" : "Отметьте людей или нажмите «Выбрать всех по фильтру»" }}</template>
				<template v-else-if="stats.none">Люди без места будут пропущены. Остальных ({{ stats.ready }}) заселим одним нажатием.</template>
				<template v-else>Готово к заселению: {{ stats.ready }} чел.</template>
			</span>
			<Button variant="ghost" @click="emit('close')">Отмена</Button>
			<Button v-if="step === 1" variant="primary" :disabled="!chosenPeople.length" @click="goToStep2">
				Подобрать места ({{ chosenPeople.length }})
			</Button>
			<Button v-else variant="primary" icon="check" :loading="saving" :disabled="!stats.ready || loadingBeds || !!timelineError || !!periodEditor" @click="submit">
				Заселить ({{ stats.ready }})
			</Button>
		</template>
	</Modal>
</template>

<style scoped>
.bp-warning { color: var(--color-orange); font-size: var(--font-size-sm); }
.bp-editor, .bp-room-picker, .bp-item > .bp-warning { flex-basis: 100%; }
.bp-room-picker { display: grid; gap: var(--gap-xs); min-width: 0; }
.bp-room-options { max-height: 12rem; overflow: auto; display: grid; }
.bp-room-option {
	text-align: left;
	padding: var(--gap-xs) var(--gap-sm);
	color: var(--color-contrast);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	cursor: pointer;
}
.bp-room-option:hover, .bp-room-option:focus-visible { background: var(--color-raised-bg); }

.bp-steps {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.bp-step {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-weight: 700;
}
.bp-step b {
	width: 20px;
	height: 20px;
	border-radius: 50%;
	display: inline-grid;
	place-items: center;
	background: var(--color-button-bg);
	color: var(--color-secondary);
	font-size: 11px;
}
.bp-step.on {
	color: var(--color-contrast);
}
.bp-step.on b {
	background: var(--color-brand);
	color: #fff;
}
.bp-step.done b {
	background: color-mix(in srgb, var(--color-green) 20%, transparent);
	color: var(--color-green);
}
.bp-sep {
	flex: 1;
	height: 1px;
	background: var(--color-divider);
}
.bp {
	display: grid;
	gap: var(--gap-md);
}
.bp-grid {
	display: grid;
	grid-template-columns: 1.3fr 1fr 1fr;
	gap: var(--gap-sm);
}
@media (max-width: 680px) {
	.bp-grid {
		grid-template-columns: 1fr;
	}
}
.bp-box {
	display: grid;
	gap: var(--gap-sm);
	padding: var(--gap-md);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
}
.bp-row {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	flex-wrap: wrap;
}
.bp-free {
	margin-left: auto;
	font-size: var(--font-size-xs);
	white-space: nowrap;
}
.bp-chk {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: var(--font-size-xs);
	font-weight: 600;
	color: var(--color-base);
	cursor: pointer;
	user-select: none;
}
.bp-paste {
	display: grid;
	gap: 6px;
}
.bp-paste textarea {
	width: 100%;
	padding: 10px 12px;
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-xs);
	resize: vertical;
}
.bp-stats {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.bp-list {
	display: grid;
	gap: 4px;
	max-height: 44vh;
	overflow-y: auto;
	padding-right: 8px;
}
.bp-pick {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 7px 10px;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	cursor: pointer;
	transition: border-color 0.12s, background 0.12s;
}
.bp-pick:hover {
	border-color: var(--color-brand);
}
.bp-pick.on {
	border-color: var(--color-brand);
	background: color-mix(in srgb, var(--color-brand) 8%, var(--color-raised-bg));
}
.bp-pick input {
	width: 16px;
	height: 16px;
	accent-color: var(--color-brand);
	flex-shrink: 0;
}
.bp-item {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-sm);
	padding: 7px 10px;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	min-width: 0;
}
.bp-item.bad {
	border-color: color-mix(in srgb, var(--color-red) 55%, var(--color-divider));
	background: color-mix(in srgb, var(--color-red) 5%, var(--color-bg));
}
.bp-who {
	min-width: 0;
	flex: 1 1 12rem;
}
.bp-name {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
	font-size: var(--font-size-sm);
	color: var(--color-contrast);
}
.bp-sub {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.bp-bed {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
	min-width: 0;
}
.bp-tag {
	font-size: 10px;
	font-weight: 800;
	padding: 2px 6px;
	border-radius: var(--radius-sm);
	background: var(--color-button-bg);
	color: var(--color-secondary);
	text-transform: uppercase;
	white-space: nowrap;
}
.bp-tag--home {
	background: color-mix(in srgb, var(--color-green) 16%, transparent);
	color: var(--color-green);
}
.bp-tag--bad {
	background: color-mix(in srgb, var(--color-red) 16%, transparent);
	color: var(--color-red);
}
.bp-rm {
	width: 24px;
	height: 24px;
	display: grid;
	place-items: center;
	border: none;
	border-radius: 6px;
	background: transparent;
	color: var(--color-secondary);
	cursor: pointer;
	flex-shrink: 0;
}
.bp-rm:hover {
	background: var(--color-button-bg);
	color: var(--color-red);
}
.bp-more {
	width: 100%;
	padding: 8px;
	border: 1px dashed var(--color-button-border);
	border-radius: var(--radius-md);
	background: transparent;
	color: var(--color-brand-text);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
}
</style>

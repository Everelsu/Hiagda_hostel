<script setup>
import { ref, onMounted, computed } from "vue"
import { api, post, put, del } from "@/api/client"
import { addDays, nightsBetween, nightsWord } from "@/utils/date"
import { toast } from "@/toast"
import Modal from "@/components/Modal.vue"
import ResidentPickerModal from "@/components/ResidentPickerModal.vue"
import { Field, Input, Select, Textarea, Button, Avatar, Chip, confirm, DateRange } from "@/ui"

const props = defineProps({
	bed: { type: Object, required: true },
	existing: { type: Object, default: null },
	date: { type: String, required: true },
	dateTo: { type: String, default: null },
})
const emit = defineEmits(["saved", "close"])

const STAGES = { expected: "Ожидается заезд", checked_in: "Проживает", checked_out: "Выехал", cancelled: "Отменена" }
const STAGE_COLOR = { expected: "var(--color-blue)", checked_in: "var(--color-green)", checked_out: "var(--color-gray)", cancelled: "var(--color-red)" }

const statuses = ref([])
const allResidents = ref(null)
const pickerOpen = ref(false)
const selected = ref(props.existing?.resident_id ? { id: props.existing.resident_id, full_name: props.existing.resident_name } : null)
const query = ref("")
const statusId = ref(props.existing?.status_id || null)
const stage = ref(props.existing?.stage || "expected")
const dateFrom = ref(props.existing?.date_from || props.date)
// Бронь — это ночи, а не дни: по умолчанию выезд на сутки позже заезда.
// Раньше сюда попадала та же дата, и сохранялась бронь «на ноль ночей» — невидимая в календаре.
const dateTo = ref(props.existing?.date_to || props.dateTo || addDays(props.date, 1))
const comment = ref(props.existing?.comment || "")
// Своя метка (статус без привязки к стадии), например «Командировка». "" — цвет по состоянию
const label = ref("")
const customLabels = computed(() => statuses.value.filter((s) => !s.stage))
const busy = ref(false)

const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е")
const suggestions = computed(() => {
	const q = norm(query.value.trim())
	if (q.length < 2 || !allResidents.value) return []
	return allResidents.value
		.filter((r) => [r.full_name, r.tab_number, r.company, r.department, r.position].filter(Boolean).some((v) => norm(v).includes(q)))
		.sort((a, b) => Number(!!a.stay_place) - Number(!!b.stay_place))
		.slice(0, 8)
})

const nights = computed(() => nightsBetween(dateFrom.value, dateTo.value))
const nightsLabel = computed(() => (nights.value < 1 ? "выезд должен быть позже заезда" : `${nights.value} ${nightsWord(nights.value)}`))

// Все состояния сразу — без «тыкать и перетыкивать». Новую бронь отменённой не создают.
const stageOptions = computed(() => (props.existing ? ["expected", "checked_in", "checked_out", "cancelled"] : ["expected", "checked_in", "checked_out"]))
const canCreate = computed(() => {
	const q = query.value.trim()
	return q.length >= 2 && !(allResidents.value || []).some((s) => norm(s.full_name.trim()) === norm(q))
})

onMounted(async () => {
	// Только статусы брони: «Свободно» и «Ремонт» — производные состояния, их не назначают человеку
	const [st, res] = await Promise.all([api("/statuses"), api("/residents").catch(() => null)])
	statuses.value = st.filter((s) => s.kind !== "system")
	if (res) allResidents.value = res
	// Статус со стадией подбирается сам; выбор оставляем только для своих меток без стадии
	const own = statuses.value.find((s) => s.id === statusId.value)
	label.value = own && !own.stage ? own.id : ""
	// подтянуть детали уже привязанного профиля (табельный, организация, доступ)
	if (selected.value?.id && allResidents.value) {
		const full = allResidents.value.find((r) => r.id === selected.value.id)
		if (full) selected.value = full
	}
})

function select(r) {
	selected.value = r
	query.value = ""
	pickerOpen.value = false
}
function onCreated(r) {
	if (allResidents.value) allResidents.value = [r, ...allResidents.value]
}
function clearSelection() {
	selected.value = null
	query.value = ""
}
async function createAndSelect() {
	try {
		const full_name = query.value.trim()
		const r = await post("/residents", { full_name })
		const created = { id: r.id, full_name }
		onCreated(created)
		select(created)
		toast.success("Профиль создан")
	} catch (e) {
		toast.error(e.message)
	}
}

async function save() {
	if (stage.value === "cancelled") {
		if (!(await confirm({ title: "Отменить бронь?", danger: true, confirmLabel: "Отменить бронь" }))) return
	} else if (!selected.value?.id) {
		return toast.error("Выберите профиль вахтовика")
	}
	if (stage.value !== "cancelled" && !(nights.value >= 1)) {
		return toast.error("Дата выезда должна быть позже даты заезда: бронь — минимум одна ночь")
	}
	const payload = {
		bed_id: props.bed.id,
		resident_id: selected.value?.id || props.existing?.resident_id || null,
		// Без своей метки сервер сам берёт статус, привязанный к состоянию
		status_id: label.value ? Number(label.value) : null,
		stage: stage.value,
		date_from: dateFrom.value,
		date_to: dateTo.value,
		comment: comment.value,
	}
	busy.value = true
	try {
		if (props.existing) await put(`/placements/${props.existing.id}`, payload)
		else await post("/placements", payload)
		emit("saved")
	} catch (e) {
		toast.error(e.message)
	} finally {
		busy.value = false
	}
}

async function remove() {
	if (!(await confirm({ title: "Удалить размещение?", danger: true, confirmLabel: "Удалить" }))) return
	await del("/placements/" + props.existing.id)
	emit("saved")
}
</script>

<template>
	<Modal :title="existing ? 'Размещение' : 'Новое размещение'" :persistent="pickerOpen" @close="emit('close')">
		<p class="muted" style="margin: 0">{{ bed.label }}</p>

		<Field label="Профиль вахтовика">
			<div v-if="selected" class="picked">
				<Avatar :src="selected.photo" :name="selected.full_name" size="2.2rem" />
				<div class="grow">
					<div class="contrast" style="font-weight: 700">{{ selected.full_name }}</div>
					<div class="muted" style="font-size: var(--font-size-xs)">{{ [selected.tab_number, selected.company].filter(Boolean).join(" · ") || "профиль" }}</div>
				</div>
				<Chip v-if="selected.account_username" color="var(--color-green)" dot>есть доступ</Chip>
				<Button variant="ghost" size="sm" @click="clearSelection">Сменить</Button>
			</div>
			<template v-else>
				<div class="res-bar">
					<Input v-model="query" clearable placeholder="Поиск по ФИО, таб. №, организации…" class="res-bar__in" />
					<Button icon="users" title="Открыть полный список вахтовиков с фильтрами" @click="pickerOpen = true">Список</Button>
				</div>
				<div v-if="suggestions.length || canCreate" class="suggest">
					<button v-for="s in suggestions" :key="s.id" type="button" class="sug" @click="select(s)">
						<span class="sug__main">
							<span class="contrast">{{ s.full_name }}</span>
							<span class="muted"><template v-if="s.tab_number"> · {{ s.tab_number }}</template><template v-if="s.company"> · {{ s.company }}</template></span>
						</span>
						<span v-if="s.stay_place" class="sug__tag sug__tag--busy">{{ s.stay_place }}</span>
						<span v-else class="sug__tag sug__tag--free">не живёт</span>
					</button>
					<button v-if="canCreate" type="button" class="sug add" @click="createAndSelect">+ Создать профиль «{{ query.trim() }}»</button>
					<button type="button" class="sug sug--all" @click="pickerOpen = true">Открыть весь список с фильтрами…</button>
				</div>
				<p class="muted" style="font-size: var(--font-size-xs); margin: 4px 0 0">Начните вводить ФИО / организацию или нажмите «Список», чтобы выбрать из незаселённых.</p>
			</template>
		</Field>

		<Field label="Заезд — выезд"><DateRange v-model:from="dateFrom" v-model:to="dateTo" style="width: 100%" /></Field>
		<p class="nights" :class="{ bad: !(nights >= 1) }">
			{{ nightsLabel }}<template v-if="nights >= 1"> · в день выезда место освобождается и уже доступно следующему</template>
		</p>
		<Field label="Состояние">
			<div class="stages">
				<button
					v-for="v in stageOptions"
					:key="v"
					type="button"
					class="stage"
					:class="{ on: stage === v }"
					:style="{ '--sc': STAGE_COLOR[v] }"
					@click="stage = v"
				>
					<span class="stage__dot" />{{ STAGES[v] }}
				</button>
			</div>
		</Field>
		<Field v-if="customLabels.length" label="Особая метка" hint="Необязательно. Без метки цвет ленты — по состоянию">
			<Select v-model="label">
				<option value="">— нет —</option>
				<option v-for="s in customLabels" :key="s.id" :value="s.id">{{ s.name }}</option>
			</Select>
		</Field>
		<Field label="Комментарий"><Textarea v-model="comment" :rows="2" /></Field>

		<template #foot>
			<Button v-if="existing" variant="danger" @click="remove">Удалить</Button>
			<Button variant="ghost" @click="emit('close')">Отмена</Button>
			<Button variant="primary" :loading="busy" @click="save">Сохранить</Button>
		</template>
	</Modal>

	<Teleport to="body">
		<ResidentPickerModal
			v-if="pickerOpen"
			:residents="allResidents"
			:initial-query="query"
			@select="select"
			@created="onCreated"
			@close="pickerOpen = false"
		/>
	</Teleport>
</template>

<style scoped>
.stages {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.stage {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	height: var(--control-h-md);
	padding: 0 var(--gap-md);
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	color: var(--color-base);
	font: inherit;
	font-size: var(--font-size-sm);
	font-weight: var(--font-weight-bold);
	cursor: pointer;
}
.stage:hover {
	border-color: var(--sc);
}
.stage.on {
	border-color: var(--sc);
	background: color-mix(in srgb, var(--sc) 16%, var(--color-bg));
	color: var(--color-contrast);
}
.stage__dot {
	width: 9px;
	height: 9px;
	border-radius: 50%;
	background: var(--sc);
}
.two {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: var(--gap-md);
}
.nights {
	margin: -4px 0 0;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.nights.bad {
	color: var(--color-red);
	font-weight: 700;
}
.picked {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	padding: var(--gap-sm) var(--gap-md);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
}
.res-bar {
	display: flex;
	align-items: center;
	gap: var(--gap-xs);
}
.res-bar__in {
	flex: 1;
	min-width: 0;
}
.suggest {
	margin-top: 4px;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	max-height: 240px;
	overflow: auto;
}
.sug {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-sm);
	width: 100%;
	text-align: left;
	padding: var(--gap-sm) var(--gap-md);
	background: transparent;
	border: none;
	font: inherit;
	font-size: var(--font-size-sm);
	cursor: pointer;
}
.sug__main {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.sug__tag {
	flex-shrink: 0;
	font-size: 11px;
	font-weight: 700;
	padding: 2px 7px;
	border-radius: var(--radius-sm);
	white-space: nowrap;
}
.sug__tag--free {
	background: color-mix(in srgb, var(--color-green) 14%, transparent);
	color: var(--color-green);
}
.sug__tag--busy {
	background: color-mix(in srgb, var(--color-orange) 15%, transparent);
	color: var(--color-orange);
}
.sug:hover {
	background: var(--color-button-bg);
}
.sug.add {
	color: var(--color-brand-text);
	font-weight: 700;
}
.sug--all {
	justify-content: center;
	border-top: 1px solid var(--color-divider);
	color: var(--color-brand-text);
	font-size: var(--font-size-xs);
	font-weight: 700;
}
</style>

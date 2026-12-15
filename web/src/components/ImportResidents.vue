<script setup>
// Импорт работников из Excel в 3 понятных шага:
// 1. Выбор файла -> 2. Настройка колонок и вахты -> 3. Предпросмотр изменений и загрузка.
import { ref, computed, watch, onMounted } from "vue"
import { api } from "@/api/client"
import { toast } from "@/toast"
import Modal from "@/components/Modal.vue"
import Icon from "@/components/Icon.vue"
import { Button, Select, SegmentedControl, StatusDot } from "@/ui"

const props = defineProps({ ldapSource: Boolean })
const emit = defineEmits(["close", "done"])

const file = ref(null)
const preview = ref(null)
const layout = ref(null)
const inspectedSource = ref("")
const sheet = ref(0)
const headerRow = ref(1)
const mapping = ref({})
const mode = ref("both")
const rotation = ref("")
const rotationsList = ref([
	{ id: 1, name: "Вахта 1", color: "var(--color-green)" },
	{ id: 2, name: "Вахта 2", color: "var(--color-red)" },
])
onMounted(() => {
	api("/rotations").then((r) => { if (r?.length) rotationsList.value = r }).catch(() => {})
})
const showSheetOpts = ref(false)

const fields = [
	{ key: "name", label: "ФИО", required: true },
	{ key: "tab", label: "Табельный №" },
	{ key: "company", label: "Организация" },
	{ key: "department", label: "Подразделение" },
	{ key: "position", label: "Должность" },
	{ key: "phone", label: "Телефон" },
	{ key: "note", label: "Примечание" },
]
const modeOptions = [
	{ value: "both", label: "Добавить и обновить" },
	{ value: "create", label: "Только новые" },
	{ value: "update", label: "Только обновить" },
]

const ldapFields = fields.filter(f => !["tab", "note"].includes(f.key))
const updateFields = ref(props.ldapSource ? [] : [...fields.map(f => f.key), "rotation"])
const settings = computed(() => ({
	sheet: sheet.value,
	headerRow: headerRow.value,
	mapping: mapping.value,
	mode: mode.value,
	rotation: Number(rotation.value) || null,
	updateFields: updateFields.value,
}))
watch(
	settings,
	() => {
		preview.value = null
	},
	{ deep: true },
)

const step = computed(() => (!props.ldapSource && !layout.value ? 1 : !preview.value ? 2 : 3))
const mappedColumns = computed(() => Object.values(mapping.value).filter((i) => i >= 0))
const source = computed(() => `${sheet.value}:${headerRow.value}`)
const duplicateCols = computed(() => new Set(mappedColumns.value).size !== mappedColumns.value.length)
const mappingValid = computed(() => inspectedSource.value === source.value && mapping.value.name >= 0 && !duplicateCols.value)
const letter = (index) => (index < 26 ? String.fromCharCode(65 + index) : letter(Math.floor(index / 26) - 1) + letter(index % 26))

const busy = ref(false)
const over = ref(false)
const tab = ref("new")
const input = ref(null)

async function send(dry, inspect = false) {
	if (props.ldapSource) {
		const { mode, rotation, updateFields } = settings.value
		return api("/import/residents/ldap" + (dry ? "?dry=1" : ""), {
			method: "POST",
			body: JSON.stringify({ mode, rotation, updateFields, previewId: dry ? undefined : preview.value?.previewId }),
		})
	}
	const fd = new FormData()
	fd.append("file", file.value)
	const options = inspect
		? { sheet: sheet.value, headerRow: headerRow.value }
		: { ...settings.value, previewId: dry ? undefined : preview.value?.previewId }
	fd.append("options", JSON.stringify(options))
	const query = inspect ? "?dry=1&inspect=1" : dry ? "?dry=1" : ""
	return api("/import/residents" + query, { method: "POST", body: fd })
}

async function inspectLayout() {
	busy.value = true
	preview.value = null
	try {
		const next = await send(true, true)
		layout.value = next
		inspectedSource.value = source.value
		mapping.value = next.suggested
		if (next.sheets?.length > 1) showSheetOpts.value = true
	} catch (e) {
		toast.error(e.message)
	} finally {
		busy.value = false
	}
}

async function choose(f) {
	if (!f) return
	if (!/\.xlsx$/i.test(f.name)) return toast.error("Нужен файл Excel .xlsx (старый .xls сохраните как .xlsx)")
	file.value = f
	sheet.value = 0
	headerRow.value = 1
	showSheetOpts.value = false
	await inspectLayout()
	if (!layout.value) file.value = null
}

async function showPreview() {
	busy.value = true
	try {
		preview.value = await send(true)
		tab.value = preview.value.imported ? "new" : preview.value.updated ? "update" : preview.value.same ? "same" : "skip"
	} catch (e) {
		toast.error(e.message)
	} finally {
		busy.value = false
	}
}

function onDrop(e) {
	over.value = false
	choose(e.dataTransfer.files?.[0])
}

async function apply() {
	busy.value = true
	try {
		const r = await send(false)
		toast.success(`Готово: добавлено ${r.imported}, обновлено ${r.updated}`)
		emit("done", r)
	} catch (e) {
		preview.value = null
		toast.error(e.message)
	} finally {
		busy.value = false
	}
}

const tabs = computed(() => {
	const p = preview.value
	if (!p) return []
	return [
		{ value: "new", label: "Новые", count: p.imported },
		{ value: "update", label: "Изменятся", count: p.updated },
		{ value: "same", label: "Без изменений", count: p.same },
		{ value: "skip", label: "Пропущены", count: p.skipped },
	]
})
const list = computed(() => (preview.value?.plan || []).filter((p) => p.action === tab.value))
const LIMIT = 200
const toWrite = computed(() => (preview.value ? preview.value.imported + preview.value.updated : 0))
</script>

<template>
	<Modal :title="ldapSource ? 'Импорт вахтовиков из LDAP' : file ? `Импорт: ${file.name}` : 'Импорт работников из Excel'" wide @close="emit('close')">
		<!-- Понятные шаги -->
		<div v-if="!ldapSource" class="imp-steps" aria-label="Этапы импорта">
			<span class="imp-step" :class="{ on: step === 1, done: step > 1 }"><b>1</b> Файл</span>
			<span class="imp-sep" />
			<span class="imp-step" :class="{ on: step === 2, done: step > 2 }"><b>2</b> Колонки и вахта</span>
			<span class="imp-sep" />
			<span class="imp-step" :class="{ on: step === 3 }"><b>3</b> Проверка</span>
		</div>

		<!-- Шаг 1: файл -->
		<template v-if="!ldapSource && !layout">
			<label
				class="drop"
				:class="{ over, busy }"
				@dragover.prevent="over = true"
				@dragleave="over = false"
				@drop.prevent="onDrop"
			>
				<input ref="input" type="file" accept=".xlsx" hidden @change="choose($event.target.files[0])" />
				<span class="drop__ic"><Icon :name="busy ? 'rotate-cw' : 'upload'" size="1.6rem" :class="{ spin: busy }" /></span>
				<b>{{ busy ? "Разбираем файл…" : "Перетащите файл сюда или нажмите, чтобы выбрать" }}</b>
				<span class="muted">Excel (.xlsx) — выгрузка по работникам из 1С или любая таблица со списком людей</span>
			</label>
		</template>

		<!-- Шаг 2: настройки и сопоставление колонок -->
		<template v-else-if="!preview">
			<fieldset class="imp-body" :disabled="busy">
				<!-- Главные настройки: режим + вахта -->
				<div class="imp-card">
					<div class="imp-opt-row">
						<span class="imp-opt-lbl">Режим</span>
						<SegmentedControl v-model="mode" :options="modeOptions" />
					</div>
					<div class="imp-opt-row">
						<span class="imp-opt-lbl">Вахта</span>
						<div class="imp-rot-pills">
							<button type="button" class="imp-pill" :class="{ on: rotation === '' }" @click="rotation = ''">Не менять</button>
							<button v-for="rt in rotationsList" :key="rt.id" type="button" class="imp-pill" :class="{ on: String(rotation) === String(rt.id) }" @click="rotation = String(rt.id)">
								<StatusDot :color="rt.color" /> {{ rt.name }}
							</button>
						</div>
						<label v-if="rotation && mode !== 'create'" class="imp-chk imp-chk--inline">
							<input v-model="updateFields" type="checkbox" value="rotation" />
							<span>Обновлять у существующих</span>
						</label>
					</div>

					<!-- Лист и строка заголовков — аккуратная сворачиваемая строка -->
					<div v-if="!ldapSource" class="imp-sheet-bar">
						<button type="button" class="imp-link" @click="showSheetOpts = !showSheetOpts">
							<Icon :name="showSheetOpts ? 'chevron-down' : 'chevron-right'" size="0.85rem" />
							Лист «{{ layout.sheets[sheet] || "Sheet1" }}», заголовки в строке {{ headerRow }}
						</button>
						<div v-if="showSheetOpts" class="imp-sheet-opts">
							<label class="imp-mini">
								<span>Лист</span>
								<Select v-model="sheet" style="width: auto" @change="headerRow = 1; inspectLayout()">
									<option v-for="(name, i) in layout.sheets" :key="i" :value="i">{{ name }}</option>
								</Select>
							</label>
							<label class="imp-mini">
								<span>Строка заголовков (0 — без них)</span>
								<input v-model.number="headerRow" type="number" min="0" :max="layout.rowCount" class="imp-num" @change="inspectLayout()" />
							</label>
						</div>
					</div>
				</div>

				<!-- Таблица сопоставления колонок -->
				<div v-if="ldapSource" class="imp-card">
					<p class="muted">Список читается из настроенной ветки LDAP. Профили сопоставляются по табельному номеру. Пустые атрибуты сохраняют текущие значения.</p>
					<div v-if="mode !== 'create'" class="imp-opt-row">
						<span class="imp-opt-lbl">Обновлять</span>
						<label v-for="f in ldapFields" :key="f.key" class="imp-chk imp-chk--inline">
							<input v-model="updateFields" type="checkbox" :value="f.key" />
							<span>{{ f.label }}</span>
						</label>
					</div>
				</div>
				<div v-else class="imp-map">
					<div class="imp-map__head" :class="{ 'no-upd': mode === 'create' }">
						<span>Поле в Х.А.Т.А.</span>
						<span>Колонка из Excel</span>
						<span>Пример из файла</span>
						<span v-if="mode !== 'create'" title="Разрешить перезаписывать это поле у уже существующих профилей (пустые ячейки не стирают старое значение)">Обновлять</span>
					</div>
					<div
						v-for="f in fields"
						:key="f.key"
						class="imp-map__row"
						:class="{ 'no-upd': mode === 'create', muted: mapping[f.key] < 0 && !f.required }"
					>
						<div class="imp-field">
							<b>{{ f.label }}</b>
							<span v-if="f.required" class="imp-req" title="Обязательное поле">*</span>
						</div>
						<Select v-model="mapping[f.key]" class="imp-col-sel">
							<option :value="-1">{{ f.required ? "— выберите колонку —" : "Пропустить" }}</option>
							<option v-for="(header, i) in layout.headers" :key="i" :value="i">
								{{ letter(i) }} · {{ header || "Без заголовка" }}
							</option>
						</Select>
						<div class="imp-samples">
							<template v-if="mapping[f.key] >= 0 && layout.samples[mapping[f.key]]?.length">
								<span v-for="(s, idx) in layout.samples[mapping[f.key]].slice(0, 2)" :key="idx" class="imp-chip" :title="s">{{ s }}</span>
							</template>
							<span v-else class="muted">—</span>
						</div>
						<div v-if="mode !== 'create'" class="imp-upd">
							<input v-model="updateFields" type="checkbox" :value="f.key" :disabled="mapping[f.key] < 0" :aria-label="`Обновлять поле ${f.label}`" />
						</div>
					</div>
				</div>

				<p v-if="!ldapSource && duplicateCols" class="imp-err">Одна и та же колонка Excel выбрана для нескольких полей — оставьте её только в одном поле.</p>
				<p v-else-if="!ldapSource && mapping.name < 0" class="imp-err">Выберите, в какой колонке находится ФИО.</p>
			</fieldset>
		</template>

		<!-- Шаг 3: предпросмотр -->
		<template v-else>
			<div class="sum">
				<div class="sum__i new"><b>{{ preview.imported }}</b><span>новых</span></div>
				<div class="sum__i upd"><b>{{ preview.updated }}</b><span>обновится</span></div>
				<div class="sum__i same"><b>{{ preview.same }}</b><span>без изменений</span></div>
				<div class="sum__i skip"><b>{{ preview.skipped }}</b><span>пропущено</span></div>
			</div>

			<SegmentedControl v-model="tab" :options="tabs" />

			<div class="list">
				<p v-if="!list.length" class="muted empty">Здесь пусто</p>
				<div v-for="p in list.slice(0, LIMIT)" :key="p.line" class="li">
					<span class="li__line">стр. {{ p.line }}</span>
					<div class="grow">
						<div class="li__name">{{ p.name }} <span v-if="p.tab" class="muted">· {{ p.tab }}</span></div>
						<div v-if="p.action === 'new'" class="li__sub">{{ [p.position, p.department, p.rotation && `Вахта ${p.rotation}`].filter(Boolean).join(" · ") || "—" }}</div>
						<div v-else-if="p.action === 'update'" class="li__changes">
							<span v-for="c in p.changes" :key="c.field" class="chg">
								<b>{{ c.field }}:</b> <s v-if="c.from">{{ c.from }}</s> <Icon name="arrow-right" size="0.8em" /> {{ c.to }}
							</span>
						</div>
						<div v-else-if="p.action === 'skip'" class="li__sub warn">{{ p.reason }}</div>
					</div>
				</div>
				<p v-if="list.length > LIMIT" class="muted empty">…и ещё {{ list.length - LIMIT }}</p>
			</div>
		</template>

		<template #foot>
			<Button v-if="preview" variant="ghost" icon="chevron-left" :disabled="busy" @click="preview = null">{{ ldapSource ? "К настройкам" : "Назад к колонкам" }}</Button>
			<Button v-else-if="layout" variant="ghost" :disabled="busy" @click="layout = null; file = null">Другой файл</Button>
			<span class="grow" />
			<Button variant="ghost" @click="emit('close')">Отмена</Button>
			<Button v-if="(ldapSource || layout) && !preview" variant="primary" :loading="busy" :disabled="!ldapSource && !mappingValid" @click="showPreview">Проверить перед загрузкой</Button>
			<Button v-if="preview" variant="primary" icon="check" :loading="busy" :disabled="!toWrite" @click="apply">
				{{ toWrite ? `Загрузить (${toWrite})` : "Нечего загружать" }}
			</Button>
		</template>
	</Modal>
</template>

<style scoped>
.imp-steps {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.imp-step {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-weight: 700;
}
.imp-step b {
	width: 20px;
	height: 20px;
	border-radius: 50%;
	display: inline-grid;
	place-items: center;
	background: var(--color-button-bg);
	color: var(--color-secondary);
	font-size: 11px;
}
.imp-step.on {
	color: var(--color-contrast);
}
.imp-step.on b {
	background: var(--color-brand);
	color: #fff;
}
.imp-step.done b {
	background: color-mix(in srgb, var(--color-green) 20%, transparent);
	color: var(--color-green);
}
.imp-sep {
	flex: 1;
	height: 1px;
	background: var(--color-divider);
}

.imp-body {
	min-width: 0;
	border: 0;
	padding: 0;
	margin: 0;
	display: grid;
	gap: var(--gap-md);
}
.imp-card {
	display: grid;
	gap: 10px;
	padding: 12px 14px;
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
}
.imp-opt-row {
	display: flex;
	align-items: center;
	gap: 10px;
	flex-wrap: wrap;
}
.imp-opt-lbl {
	width: 4.5rem;
	flex-shrink: 0;
	font-size: var(--font-size-xs);
	font-weight: 700;
	color: var(--color-secondary);
}
.imp-rot-pills {
	display: inline-flex;
	gap: 6px;
	flex-wrap: wrap;
}
.imp-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 2rem;
	padding: 0 11px;
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-md);
	background: var(--color-raised-bg);
	color: var(--color-base);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
	transition: border-color 0.12s, background 0.12s;
}
.imp-pill:hover {
	border-color: var(--color-brand);
}
.imp-pill.on {
	border-color: var(--color-brand);
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
}
.imp-chk {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	cursor: pointer;
}
.imp-sheet-bar {
	padding-top: 8px;
	border-top: 1px solid var(--color-divider);
	display: grid;
	gap: 8px;
}
.imp-link {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 0;
	border: none;
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 600;
	cursor: pointer;
	width: fit-content;
}
.imp-link:hover {
	color: var(--color-contrast);
}
.imp-sheet-opts {
	display: flex;
	align-items: center;
	gap: var(--gap-md);
	flex-wrap: wrap;
}
.imp-mini {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.imp-num {
	width: 4.5rem;
	height: 2rem;
	padding: 0 8px;
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-md);
	background: var(--color-raised-bg);
	color: var(--color-contrast);
	font: inherit;
}

.imp-map {
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	overflow: hidden;
	background: var(--color-raised-bg);
}
.imp-map__head,
.imp-map__row {
	display: grid;
	grid-template-columns: 8.5rem minmax(11rem, 1.15fr) minmax(0, 1.3fr) 4.8rem;
	align-items: center;
	gap: 10px;
	padding: 8px 12px;
}
.imp-map__head.no-upd,
.imp-map__row.no-upd {
	grid-template-columns: 8.5rem minmax(11rem, 1.15fr) minmax(0, 1.3fr);
}
.imp-map__head {
	background: var(--surface-2);
	border-bottom: 1px solid var(--color-divider);
	font-size: 11px;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.03em;
	color: var(--color-secondary);
}
.imp-map__row + .imp-map__row {
	border-top: 1px solid var(--color-divider);
}
.imp-map__row.muted {
	opacity: 0.6;
}
.imp-field {
	font-size: var(--font-size-sm);
	color: var(--color-contrast);
	display: flex;
	align-items: center;
	gap: 3px;
}
.imp-req {
	color: var(--color-red);
	font-weight: 800;
}
.imp-col-sel {
	width: 100%;
}
.imp-samples {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	min-width: 0;
}
.imp-chip {
	max-width: 100%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	padding: 2px 7px;
	border-radius: var(--radius-sm);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	font-size: 11px;
	color: var(--color-secondary);
}
.imp-upd {
	display: flex;
	justify-content: center;
}
.imp-upd input {
	width: 16px;
	height: 16px;
	accent-color: var(--color-brand);
	cursor: pointer;
}
.imp-err {
	margin: 0;
	font-size: var(--font-size-xs);
	font-weight: 700;
	color: var(--color-red);
}
@media (max-width: 640px) {
	.imp-map__head {
		display: none;
	}
	.imp-map__row,
	.imp-map__row.no-upd {
		grid-template-columns: 1fr;
		gap: 6px;
	}
	.imp-upd {
		justify-content: flex-start;
	}
}

.drop {
	display: grid;
	justify-items: center;
	gap: 6px;
	padding: var(--gap-xl) var(--gap-lg);
	border: 2px dashed var(--color-button-border);
	border-radius: var(--radius-lg);
	text-align: center;
	cursor: pointer;
	transition: border-color var(--speed-fast), background var(--speed-fast);
}
.drop:hover,
.drop.over {
	border-color: var(--color-brand);
	background: var(--color-brand-highlight);
}
.drop.busy {
	pointer-events: none;
}
.drop b {
	color: var(--color-contrast);
}
.drop .muted {
	font-size: var(--font-size-sm);
}
.drop__ic {
	display: grid;
	place-items: center;
	width: 3.2rem;
	height: 3.2rem;
	border-radius: 50%;
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
	margin-bottom: 4px;
}
.spin {
	animation: spin 0.8s linear infinite;
}
@keyframes spin {
	to {
		transform: rotate(360deg);
	}
}
.sum {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: var(--gap-sm);
}
.sum__i {
	padding: var(--gap-sm) var(--gap-md);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
}
.sum__i b {
	display: block;
	font-size: var(--font-size-xl);
	color: var(--color-contrast);
	line-height: 1.1;
}
.sum__i span {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.sum__i.new b {
	color: var(--color-green);
}
.sum__i.upd b {
	color: var(--color-blue);
}
.sum__i.skip b {
	color: var(--color-orange);
}

.list {
	max-height: 46vh;
	overflow: auto;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	background: var(--color-bg);
}
.empty {
	text-align: center;
	padding: var(--gap-lg);
	margin: 0;
	font-size: var(--font-size-sm);
}
.li {
	display: flex;
	gap: var(--gap-sm);
	padding: var(--gap-sm) var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	align-items: baseline;
}
.li:last-child {
	border-bottom: none;
}
.li__line {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	font-variant-numeric: tabular-nums;
	min-width: 3.6rem;
}
.li__name {
	font-weight: 700;
	color: var(--color-contrast);
	font-size: var(--font-size-sm);
}
.li__sub {
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	margin-top: 2px;
}
.li__sub.warn {
	color: var(--color-orange);
}
.li__changes {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 10px;
	margin-top: 4px;
	font-size: var(--font-size-xs);
}
.chg {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	color: var(--color-contrast);
}
.chg b {
	color: var(--color-secondary);
	font-weight: 600;
}
.chg s {
	color: var(--color-secondary);
}
.grow {
	flex: 1;
	min-width: 0;
}
</style>

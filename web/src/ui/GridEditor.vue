<script setup>
/**
 * Табличный редактор в стиле Microsoft Excel для массового редактирования данных:
 *  - Автофильтры и сортировка прямо в заголовках колонок (как в Excel ▾);
 *  - Строка формул (адрес ячейки + удобное редактирование длинного текста + вычисление `=`);
 *  - Умная протяжка за уголок (Fill Handle): 1, 2, 3 → 4, 5, 6…, сохранение нулей (001 → 002),
 *    префиксы/суффиксы (101А, 102А → 103А), Ctrl+протяжка, живая подсказка значения у курсора, двойной клик до конца;
 *  - Ctrl+D (заполнить вниз), Ctrl+R (заполнить вправо), дублирование строк с автоинкрементом номера;
 *  - Контекстное меню по правому клику и изменение ширины колонок перетаскиванием;
 *  - Полная совместимость с Microsoft Excel через буфер обмена (Ctrl+C / Ctrl+X / Ctrl+V, TSV);
 *  - Ctrl+Z / Ctrl+Y (до 50 шагов), Ctrl+H (найти и заменить), Ctrl+S (сохранить), защита от закрытия вкладки.
 */
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from "vue"
import Icon from "@/components/Icon.vue"
import Button from "./Button.vue"
import Input from "./Input.vue"
import { toast } from "@/toast"

const props = defineProps({
	columns: { type: Array, required: true },
	rows: { type: Array, default: () => [] },
	rowKey: { type: String, default: "id" },
	saving: { type: Boolean, default: false },
	rowErrors: { type: Object, default: () => ({}) },
	allowAdd: { type: Boolean, default: true },
	allowDelete: { type: Boolean, default: true },
	exportable: { type: Boolean, default: false },
	embedded: { type: Boolean, default: false },
	defaultRow: { type: Function, default: () => ({}) },
})
const emit = defineEmits(["save", "export", "change"])

const localErrors = ref({})
let errTimer = 0
let errHovered = false
function startErrTimer() {
	clearTimeout(errTimer)
	if (!Object.keys(localErrors.value).length) return
	errTimer = setTimeout(() => {
		if (!errHovered) localErrors.value = {}
	}, 14000)
}
function clearErrors() {
	clearTimeout(errTimer)
	localErrors.value = {}
}
function clearRowError(id) {
	if (!localErrors.value[id]) return
	const next = { ...localErrors.value }
	delete next[id]
	localErrors.value = next
}
watch(
	() => props.rowErrors,
	(v) => {
		localErrors.value = v ? { ...v } : {}
		startErrTimer()
	},
	{ deep: true },
)
const errorEntries = computed(() => Object.entries(localErrors.value))
const activeRowError = computed(() => {
	const r = viewRows.value[sel.value?.r0]?.row
	if (!r) return null
	const id = rowIdOf(r)
	const msg = localErrors.value[id]
	return msg ? { id, rowNum: (sel.value?.r0 ?? 0) + 1, msg } : null
})
function isCellError(row, col) {
	const msg = localErrors.value[rowIdOf(row)]
	if (!msg) return false
	const m = msg.toLowerCase()
	if (col.key === "capacity" && m.includes("мест")) return true
	if (col.key === "number" && m.includes("номер")) return true
	if (col.key === "floor" && m.includes("этаж")) return true
	if (col.key === "hotel_id" && m.includes("гостиниц")) return true
	if (col.key === "full_name" && m.includes("фио")) return true
	return false
}
function jumpNextError() {
	const ids = new Set(Object.keys(localErrors.value).map(String))
	if (!ids.size) return
	const list = viewRows.value
	const cur = sel.value?.r0 ?? -1
	let found = -1
	for (let i = cur + 1; i < list.length; i++) {
		if (!list[i].spare && ids.has(String(rowIdOf(list[i].row)))) {
			found = i
			break
		}
	}
	if (found < 0) {
		for (let i = 0; i <= cur && i < list.length; i++) {
			if (!list[i].spare && ids.has(String(rowIdOf(list[i].row)))) {
				found = i
				break
			}
		}
	}
	if (found >= 0) {
		const row = list[found].row
		const ci = Math.max(0, props.columns.findIndex((c) => isCellError(row, c)))
		sel.value = { r0: found, c0: ci, r1: found, c1: ci }
		if (scrollEl.value) scrollEl.value.scrollTop = Math.max(0, found * ROW_H - viewportH.value / 2)
	}
}

const root = ref(null)
const keyboardInput = ref(null)
const pasteInput = ref(null)
const showPaste = ref(false)
const pastedText = ref("")
function focusGrid() {
	keyboardInput.value?.focus({ preventScroll: true })
}
async function openPaste() {
	showPaste.value = true
	await nextTick()
	pasteInput.value?.focus()
}
function closePaste() {
	showPaste.value = false
	pastedText.value = ""
	focusGrid()
}
const scrollEl = ref(null)
const tbodyEl = ref(null)
const editInput = ref(null)
const findInput = ref(null)
const filterSearchEl = ref(null)
const SPARE_ROWS = 8
const ROW_H = 32
const OVERSCAN = 8
const extraSpare = ref(0)
const scrollTop = ref(0)
const viewportH = ref(560)
let scrollRo = null

function onScroll() {
	if (scrollEl.value) scrollTop.value = scrollEl.value.scrollTop
}

let tmpSeq = 1
const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })
const cloneVal = (v) => (Array.isArray(v) ? [...v] : v)
const cloneRow = (r) => {
	const out = {}
	for (const k of Object.keys(r)) out[k] = cloneVal(r[k])
	return out
}
const sameVal = (a, b) => {
	if (Array.isArray(a) || Array.isArray(b)) {
		const aa = [...(a || [])].map(String).sort()
		const bb = [...(b || [])].map(String).sort()
		return aa.length === bb.length && aa.every((x, i) => x === bb[i])
	}
	return String(a ?? "") === String(b ?? "")
}

const draft = ref([])
const origMap = ref(new Map())
const deletedIds = ref(new Set())

// Undo / Redo стек снимков
const undoStack = ref([])
const redoStack = ref([])
const MAX_UNDO = 50

function snapshot() {
	return {
		draft: draft.value.map(cloneRow),
		deleted: [...deletedIds.value],
	}
}
function pushUndo() {
	undoStack.value.push(snapshot())
	if (undoStack.value.length > MAX_UNDO) undoStack.value.shift()
	redoStack.value = []
}
function undo() {
	if (!undoStack.value.length) return
	redoStack.value.push(snapshot())
	const prev = undoStack.value.pop()
	draft.value = prev.draft
	deletedIds.value = new Set(prev.deleted)
	editing.value = null
}
function redo() {
	if (!redoStack.value.length) return
	undoStack.value.push(snapshot())
	const next = redoStack.value.pop()
	draft.value = next.draft
	deletedIds.value = new Set(next.deleted)
	editing.value = null
}

function initFromProps() {
	const m = new Map()
	const list = []
	for (const r of props.rows) {
		const c = cloneRow(r)
		const id = c[props.rowKey]
		m.set(id, cloneRow(r))
		list.push(c)
	}
	origMap.value = m
	draft.value = list
	deletedIds.value = new Set()
	undoStack.value = []
	redoStack.value = []
	editing.value = null
	colFilters.value = {}
	colSort.value = { key: "", dir: 1 }
	clearErrors()
	if (sel.value.r0 >= list.length) {
		sel.value = list.length ? { r0: 0, c0: 0, r1: 0, c1: 0 } : { r0: -1, c0: -1, r1: -1, c1: -1 }
	}
}
defineExpose({ reset: initFromProps })

const rowIdOf = (r) => r._tmpId || r[props.rowKey]
const isNewRow = (r) => Boolean(r._isNew)
const isSpareRow = (r) => Boolean(r._isSpare)
const isDeletedRow = (r) => !isNewRow(r) && !isSpareRow(r) && deletedIds.value.has(r[props.rowKey])
const isColReadonly = (col, row) => {
	if (isDeletedRow(row)) return true
	// В пустых строках внизу (как в Excel) все колонки редактируемы, как в новой строке
	if (isSpareRow(row)) return typeof col.readonly === "function" ? col.readonly({ _isNew: true }) : Boolean(col.readonly)
	if (typeof col.readonly === "function") return col.readonly(row)
	return Boolean(col.readonly)
}
const isCellDirty = (row, col) => {
	if (isSpareRow(row)) return false
	if (isNewRow(row)) return true
	const orig = origMap.value.get(row[props.rowKey])
	if (!orig) return false
	return !sameVal(row[col.key], orig[col.key])
}
const isRowDirty = (row) => {
	if (isNewRow(row)) return true
	const orig = origMap.value.get(row[props.rowKey])
	if (!orig) return false
	return props.columns.some((c) => !sameVal(row[c.key], orig[c.key]))
}

const dirtySummary = computed(() => {
	let updated = 0
	let created = 0
	let deleted = 0
	for (const r of draft.value) {
		if (isNewRow(r)) created++
		else if (isDeletedRow(r)) deleted++
		else if (isRowDirty(r)) updated++
	}
	return { updated, created, deleted, total: updated + created + deleted }
})

watch(
	draft,
	(list) => {
		if (props.embedded) emit("change", list)
		// Если в строке с ошибкой поменяли данные — сразу снимаем её подсветку
		if (Object.keys(localErrors.value).length) {
			for (const r of list) {
				const id = rowIdOf(r)
				if (localErrors.value[id] && !isRowDirty(r)) clearRowError(id)
			}
		}
	},
	{ deep: true },
)
function optionLabel(col, val) {
	const opt = (col.options || []).find((o) => String(o.value) === String(val))
	return opt ? opt.label : val ?? ""
}
function displayCell(row, col) {
	const v = row[col.key]
	if (col.type === "select") return optionLabel(col, v)
	if (col.type === "multiselect") {
		const arr = Array.isArray(v) ? v : []
		if (!arr.length) return ""
		return arr.map((id) => optionLabel(col, id)).join(", ")
	}
	return v ?? ""
}

// Безопасный разбор простых арифметических выражений вида `=10+5*2` (без eval!)
function evalSimpleFormula(expr) {
	const clean = expr.slice(1).replace(/,/g, ".").replace(/\s+/g, "")
	if (clean.length > 256 || !/^[0-9.+\-*/()]+$/.test(clean)) return null
	let i = 0
	function parseExpr() {
		let val = parseTerm()
		while (i < clean.length && (clean[i] === "+" || clean[i] === "-")) {
			const op = clean[i++]
			const rhs = parseTerm()
			val = op === "+" ? val + rhs : val - rhs
		}
		return val
	}
	function parseTerm() {
		let val = parseFactor()
		while (i < clean.length && (clean[i] === "*" || clean[i] === "/")) {
			const op = clean[i++]
			const rhs = parseFactor()
			val = op === "*" ? val * rhs : rhs === 0 ? NaN : val / rhs
		}
		return val
	}
	function parseFactor() {
		if (clean[i] === "+") {
			i++
			return parseFactor()
		}
		if (clean[i] === "-") {
			i++
			return -parseFactor()
		}
		if (clean[i] === "(") {
			i++
			const v = parseExpr()
			if (clean[i] !== ")") return NaN
			i++
			return v
		}
		const start = i
		while (i < clean.length && /[0-9.]/.test(clean[i])) i++
		if (i === start) return NaN
		return Number(clean.slice(start, i))
	}
	const res = parseExpr()
	if (i !== clean.length || !Number.isFinite(res)) return null
	return Math.round(res * 10000) / 10000
}

function parseValueForCol(raw, col) {
	let s = String(raw ?? "").trim()
	if (s.startsWith("=") && (col.type === "number" || col.type === "text" || !col.type)) {
		const calc = evalSimpleFormula(s)
		if (calc !== null) s = String(calc)
	}
	if (col.type === "number") {
		if (s === "") return ""
		const n = Number(s.replace(",", "."))
		if (!Number.isFinite(n)) return ""
		if (col.min != null && n < col.min) return col.min
		if (col.max != null && n > col.max) return col.max
		return n
	}
	if (col.type === "select") {
		const opts = col.options || []
		const byVal = opts.find((o) => String(o.value) === s)
		if (byVal) return byVal.value
		const low = s.toLowerCase()
		const byLabel = opts.find((o) => o.label.toLowerCase() === low)
		if (byLabel) return byLabel.value
		return s === "" ? "" : undefined
	}
	if (col.type === "multiselect") {
		if (!s) return []
		const parts = s.split(/[,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
		const opts = col.options || []
		const ids = []
		for (const p of parts) {
			const hit = opts.find((o) => o.label.toLowerCase() === p || String(o.value) === p)
			if (hit && !ids.includes(hit.value)) ids.push(hit.value)
		}
		return ids
	}
	return s.startsWith("=") ? String(raw ?? "") : raw == null ? "" : s !== String(raw ?? "").trim() ? s : String(raw)
}

/* ---------- Excel-фильтры и сортировка по колонкам ---------- */
const colFilters = ref({}) // { [colKey]: Set<string> }
const colSort = ref({ key: "", dir: 1 })
const filterMenu = ref(null) // { col, ci, left, top, search, selected: Set<string> }

const activeFilterCount = computed(() => Object.keys(colFilters.value).length)
const hasColFilter = (key) => Boolean(colFilters.value[key])

const realRowCount = computed(() => {
	const filters = Object.entries(colFilters.value)
	let count = 0
	for (let i = 0; i < draft.value.length; i++) {
		const row = draft.value[i]
		let ok = true
		for (const [k, allowed] of filters) {
			const col = props.columns.find((c) => c.key === k)
			if (!col) continue
			if (!allowed.has(String(displayCell(row, col)))) {
				ok = false
				break
			}
		}
		if (ok) count++
	}
	return count
})

const viewRows = computed(() => {
	const filters = Object.entries(colFilters.value)
	const list = []
	for (let i = 0; i < draft.value.length; i++) {
		const row = draft.value[i]
		let ok = true
		for (const [k, allowed] of filters) {
			const col = props.columns.find((c) => c.key === k)
			if (!col) continue
			const disp = String(displayCell(row, col))
			if (!allowed.has(disp)) {
				ok = false
				break
			}
		}
		if (ok) list.push({ row, origIdx: i, spare: false })
	}
	if (colSort.value.key) {
		const col = props.columns.find((c) => c.key === colSort.value.key)
		if (col) {
			const d = colSort.value.dir
			list.sort((a, b) => {
				const av = displayCell(a.row, col)
				const bv = displayCell(b.row, col)
				if ((av === "" || av == null) && (bv === "" || bv == null)) return 0
				if (av === "" || av == null) return 1
				if (bv === "" || bv == null) return -1
				if (col.type === "number") return (Number(av) - Number(bv)) * d
				return collator.compare(String(av), String(bv)) * d
			})
		}
	}
	// Пустые «запасные» строки внизу как в настоящем Excel — можно кликать, печатать и тянуть прямо в них
	if (props.allowAdd && !activeFilterCount.value) {
		const spareTotal = SPARE_ROWS + extraSpare.value
		for (let s = 0; s < spareTotal; s++) {
			list.push({ row: { _isSpare: true, _tmpId: `spare_${s}` }, origIdx: -1, spare: true })
		}
	}
	return list
})

// Виртуализация строк: рендерим только видимое окно (~30 строк вместо 1200) → плавные 60 FPS при выделении!
const visStart = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_H) - OVERSCAN))
const visEnd = computed(() => Math.min(viewRows.value.length, Math.ceil((scrollTop.value + viewportH.value) / ROW_H) + OVERSCAN))
const visibleSlice = computed(() => {
	const out = []
	const src = viewRows.value
	for (let ri = visStart.value; ri < visEnd.value; ri++) {
		out.push({ ...src[ri], ri })
	}
	return out
})
const topPad = computed(() => visStart.value * ROW_H)
const botPad = computed(() => Math.max(0, (viewRows.value.length - visEnd.value) * ROW_H))

// Превращает пустые «запасные» строки до индекса targetViewIdx включительно в реальные новые строки
function ensureRealRow(viewIdx) {
	const item = viewRows.value[viewIdx]
	if (!item) return null
	if (!item.spare) return item.row
	const need = viewIdx - realRowCount.value + 1
	for (let i = 0; i < need; i++) {
		draft.value.push({ ...props.defaultRow(), _isNew: true, _tmpId: `new_${tmpSeq++}` })
	}
	return viewRows.value[viewIdx]?.row || draft.value[draft.value.length - 1]
}

const filterOptions = computed(() => {
	const fm = filterMenu.value
	if (!fm) return []
	const counts = new Map()
	for (const row of draft.value) {
		const v = String(displayCell(row, fm.col))
		counts.set(v, (counts.get(v) || 0) + 1)
	}
	const q = fm.search.trim().toLowerCase()
	return [...counts.entries()]
		.sort((a, b) => {
			if (a[0] === "") return 1
			if (b[0] === "") return -1
			return collator.compare(a[0], b[0])
		})
		.filter(([v]) => !q || (v || "(пустые)").toLowerCase().includes(q))
		.map(([value, count]) => ({ value, label: value || "(пустые)", count }))
})

async function openFilterMenu(col, ci, e) {
	e.stopPropagation()
	if (filterMenu.value?.col.key === col.key) {
		filterMenu.value = null
		return
	}
	const rect = e.currentTarget.getBoundingClientRect()
	const allVals = new Set(draft.value.map((r) => String(displayCell(r, col))))
	const cur = colFilters.value[col.key]
	filterMenu.value = {
		col,
		ci,
		left: Math.max(8, Math.min(rect.left - 140, window.innerWidth - 268)),
		top: Math.min(rect.bottom + 6, window.innerHeight - 360),
		search: "",
		selected: new Set(cur ? [...cur] : [...allVals]),
		allCount: allVals.size,
	}
	await nextTick()
	filterSearchEl.value?.focus()
}
function toggleFilterVal(val) {
	const fm = filterMenu.value
	if (!fm) return
	if (fm.selected.has(val)) fm.selected.delete(val)
	else fm.selected.add(val)
	fm.selected = new Set(fm.selected)
}
function filterSelectAll(on) {
	const fm = filterMenu.value
	if (!fm) return
	if (on) fm.selected = new Set(filterOptions.value.map((o) => o.value))
	else fm.selected = new Set()
}
function applyFilterMenu() {
	const fm = filterMenu.value
	if (!fm) return
	const next = { ...colFilters.value }
	if (fm.selected.size >= fm.allCount) delete next[fm.col.key]
	else next[fm.col.key] = new Set(fm.selected)
	colFilters.value = next
	filterMenu.value = null
	if (viewRows.value.length) sel.value = { r0: 0, c0: fm.ci, r1: 0, c1: fm.ci }
}
function clearColFilter(key) {
	const next = { ...colFilters.value }
	delete next[key]
	colFilters.value = next
	filterMenu.value = null
}
function clearAllFilters() {
	colFilters.value = {}
	colSort.value = { key: "", dir: 1 }
}
function sortByCol(key, dir) {
	colSort.value = { key, dir }
	filterMenu.value = null
}

/* ---------- Изменение ширины колонок перетаскиванием ---------- */
const colWidths = ref({})
function startResize(col, e) {
	e.preventDefault()
	e.stopPropagation()
	const th = e.currentTarget.parentElement
	const startX = e.clientX
	const startW = th.getBoundingClientRect().width
	function onMove(ev) {
		const w = Math.max(64, Math.round(startW + (ev.clientX - startX)))
		colWidths.value = { ...colWidths.value, [col.key]: `${w}px` }
	}
	function onUp() {
		document.removeEventListener("pointermove", onMove)
	}
	document.addEventListener("pointermove", onMove)
	document.addEventListener("pointerup", onUp, { once: true })
}
function autoFitCol(col) {
	let maxLen = col.label.length + 4
	for (const { row } of viewRows.value.slice(0, 200)) {
		const len = String(displayCell(row, col)).length
		if (len > maxLen) maxLen = len
	}
	const w = Math.max(80, Math.min(420, Math.round(maxLen * 8.2 + 28)))
	colWidths.value = { ...colWidths.value, [col.key]: `${w}px` }
}

/* ---------- Выделение (прямоугольный диапазон по viewRows) ---------- */
const sel = ref({ r0: -1, c0: -1, r1: -1, c1: -1 })
const dragging = ref(false)

const normSel = computed(() => {
	const { r0, c0, r1, c1 } = sel.value
	if (r0 < 0 || c0 < 0 || !viewRows.value.length) return null
	const maxR = viewRows.value.length - 1
	return {
		rMin: Math.min(Math.min(r0, maxR), Math.min(r1, maxR)),
		rMax: Math.max(Math.min(r0, maxR), Math.min(r1, maxR)),
		cMin: Math.min(c0, c1),
		cMax: Math.max(c0, c1),
	}
})
const inSel = (r, c) => {
	const s = normSel.value
	return Boolean(s && r >= s.rMin && r <= s.rMax && c >= s.cMin && c <= s.cMax)
}
const isRowInSel = (r) => Boolean(normSel.value && r >= normSel.value.rMin && r <= normSel.value.rMax)
const isColInSel = (c) => Boolean(normSel.value && c >= normSel.value.cMin && c <= normSel.value.cMax)
const isActive = (r, c) => sel.value.r0 === r && sel.value.c0 === c
const isFillCorner = (r, c) => {
	const s = normSel.value
	return Boolean(s && r === s.rMax && c === s.cMax && !editing.value)
}

// Подсветка скопированного диапазона пунктиром (как в Excel при Ctrl+C)
const copiedRange = ref(null) // { rMin, rMax, cMin, cMax }
const inCopied = (r, c) => {
	const p = copiedRange.value
	return Boolean(p && r >= p.rMin && r <= p.rMax && c >= p.cMin && c <= p.cMax)
}

// Плашка «Параметры автозаполнения» сразу после протяжки (как в Excel / GridCraft)
const lastFill = ref(null) // { src, target, mode: 'copy' | 'series' }
function switchLastFill(mode) {
	if (!lastFill.value || lastFill.value.mode === mode) return
	const { src, target } = lastFill.value
	// Откатываем предыдущее заполнение и применяем в новом режиме
	undo()
	const isSingle = src.rMax === src.rMin && src.cMax === src.cMin
	const ctrlFlag = mode === "series" ? isSingle : !isSingle
	applyFill(src, target, ctrlFlag, mode)
}

const activeAddress = computed(() => {
	const s = normSel.value
	if (!s) return "—"
	const a = `${colLetter(s.cMin)}${s.rMin + 1}`
	const b = `${colLetter(s.cMax)}${s.rMax + 1}`
	return a === b ? a : `${a}:${b}`
})

// Храним ввод отдельно до подтверждения: промежуточное «=2+» ещё не число.
const formulaDraft = ref(null)
const formulaText = computed(() => {
	if (formulaDraft.value !== null) return formulaDraft.value
	const { r0, c0 } = sel.value
	const item = viewRows.value[r0]
	const col = props.columns[c0]
	return item && col ? String(displayCell(item.row, col)) : ""
})

function applyCellInput(r, c, value) {
	const item = viewRows.value[r]
	const col = props.columns[c]
	if (!item || !col || isColReadonly(col, item.row)) return
	if (typeof value === "string" && value.trim().startsWith("=") &&
		(!col.type || col.type === "number" || col.type === "text") && evalSimpleFormula(value.trim()) === null) {
		toast.error("Проверьте формулу. Поддерживается арифметика, например =(2+1)*2")
		return
	}
	const next = col.type === "multiselect" ? (Array.isArray(value) ? [...value] : []) : parseValueForCol(value, col)
	if (next === undefined) return
	if (item.spare && (next === "" || (Array.isArray(next) && !next.length))) return
	if (!sameVal(item.row[col.key], next)) {
		pushUndo()
		const row = ensureRealRow(r)
		if (row) row[col.key] = next
	}
}

function commitFormula() {
	const value = formulaDraft.value
	formulaDraft.value = null
	if (value === null) return
	applyCellInput(sel.value.r0, sel.value.c0, value)
}

const activeColReadonly = computed(() => {
	const { r0, c0 } = sel.value
	const item = viewRows.value[r0]
	const col = props.columns[c0]
	return !item || !col || isColReadonly(col, item.row) || col.type === "multiselect"
})

function ensureRowVisible(r) {
	const el = scrollEl.value
	if (!el) return
	const headH = 34
	const top = r * ROW_H
	const bot = top + ROW_H
	if (top < el.scrollTop) el.scrollTop = top
	else if (bot > el.scrollTop + el.clientHeight - headH) el.scrollTop = bot - el.clientHeight + headH
}

function selectCell(r, c, extend = false) {
	if (editing.value && (editing.value.r !== r || editing.value.c !== c)) commitEdit()
	const maxR = Math.max(0, viewRows.value.length - 1)
	const maxC = Math.max(0, props.columns.length - 1)
	r = Math.max(0, Math.min(maxR, r))
	c = Math.max(0, Math.min(maxC, c))
	if (extend && sel.value.r0 >= 0) sel.value = { ...sel.value, r1: r, c1: c }
	else sel.value = { r0: r, c0: c, r1: r, c1: c }
	ensureRowVisible(r)
}

let selDragRaf = 0
let selPointer = { x: 0, y: 0 }
let pendingHover = null

function updateSelFromPointer() {
	if (!dragging.value) {
		selDragRaf = 0
		return
	}
	if (pendingHover) {
		const { r, c } = pendingHover
		if (sel.value.r1 !== r || sel.value.c1 !== c) {
			sel.value = { ...sel.value, r1: r, c1: c }
		}
		pendingHover = null
	}
	if (scrollEl.value && tbodyEl.value) {
		const box = scrollEl.value.getBoundingClientRect()
		const edge = 36
		let dy = 0
		if (selPointer.y > box.bottom - edge) dy = Math.min(20, Math.max(4, (selPointer.y - (box.bottom - edge)) * 0.4))
		else if (selPointer.y < box.top + edge + 30) dy = -Math.min(20, Math.max(4, (box.top + edge + 30 - selPointer.y) * 0.4))
		if (dy !== 0) {
			scrollEl.value.scrollTop += dy
			const rect = tbodyEl.value.getBoundingClientRect()
			const r = Math.max(0, Math.min(viewRows.value.length - 1, Math.floor((selPointer.y - rect.top) / ROW_H)))
			if (sel.value.r1 !== r) sel.value = { ...sel.value, r1: r }
		}
	}
	selDragRaf = requestAnimationFrame(updateSelFromPointer)
}
function onSelMove(e) {
	selPointer.x = e.clientX
	selPointer.y = e.clientY
}
function onCellDown(r, c, e) {
	ctxMenu.value = null
	lastFill.value = null
	if (e.button !== 0) return
	if (editing.value && editing.value.r === r && editing.value.c === c) return
	e.preventDefault()
	commitFormula()
	selectCell(r, c, e.shiftKey)
	dragging.value = true
	selPointer = { x: e.clientX, y: e.clientY }
	focusGrid()
	document.addEventListener("pointermove", onSelMove)
	document.addEventListener("pointerup", stopDrag, { once: true })
	cancelAnimationFrame(selDragRaf)
	selDragRaf = requestAnimationFrame(updateSelFromPointer)
}
function onCellEnter(r, c, e) {
	if (fillDrag.value) {
		fillDrag.value.rEnd = r
		fillDrag.value.cEnd = c
		fillDrag.value.ctrl = Boolean(e?.ctrlKey || e?.metaKey)
		return
	}
	if (dragging.value) pendingHover = { r, c }
}
function stopDrag() {
	dragging.value = false
	pendingHover = null
	document.removeEventListener("pointermove", onSelMove)
	cancelAnimationFrame(selDragRaf)
	selDragRaf = 0
}
function selectRow(r, e) {
	if (!viewRows.value.length) return
	if (editing.value) commitEdit()
	const maxC = props.columns.length - 1
	if (e?.shiftKey && sel.value.r0 >= 0) sel.value = { r0: sel.value.r0, c0: 0, r1: r, c1: maxC }
	else sel.value = { r0: r, c0: 0, r1: r, c1: maxC }
	focusGrid()
}
function selectCol(c, e) {
	if (!viewRows.value.length) return
	if (editing.value) commitEdit()
	const maxR = Math.max(0, realRowCount.value - 1)
	if (e?.shiftKey && sel.value.c0 >= 0) sel.value = { r0: 0, c0: sel.value.c0, r1: maxR, c1: c }
	else sel.value = { r0: 0, c0: c, r1: maxR, c1: c }
	focusGrid()
}
function selectAll() {
	if (!viewRows.value.length) return
	const maxR = Math.max(0, realRowCount.value - 1)
	sel.value = { r0: 0, c0: 0, r1: maxR, c1: props.columns.length - 1 }
}

/* ---------- Редактирование ячейки ---------- */
const editing = ref(null) // { r, c, value }

async function startEdit(r, c, initialText = null) {
	const item = viewRows.value[r]
	const col = props.columns[c]
	if (!item || !col || isColReadonly(col, item.row)) return
	const val = initialText !== null ? initialText : cloneVal(item.row[col.key] ?? "")
	editing.value = { r, c, value: val }
	await nextTick()
	const el = Array.isArray(editInput.value) ? editInput.value[0] : editInput.value
	if (el) {
		el.focus()
		if (initialText === null && typeof el.select === "function") el.select()
	}
}
function commitEdit() {
	if (!editing.value) return
	const { r, c, value } = editing.value
	editing.value = null
	applyCellInput(r, c, value)
}
function cancelEdit() {
	editing.value = null
	focusGrid()
}
function toggleMulti(optVal) {
	if (!editing.value) return
	const arr = Array.isArray(editing.value.value) ? [...editing.value.value] : []
	const i = arr.findIndex((x) => String(x) === String(optVal))
	if (i >= 0) arr.splice(i, 1)
	else arr.push(optVal)
	editing.value.value = arr
}

/* ---------- Умный маркер заполнения (Fill Handle) + Автосерии ---------- */
const fillDrag = ref(null) // { rMin, rMax, cMin, cMax, rEnd, cEnd, ctrl }
const fillPreview = computed(() => {
	const f = fillDrag.value
	if (!f) return null
	const rMin = Math.min(f.rMin, f.rEnd)
	const rMax = Math.max(f.rMax, f.rEnd)
	const cMin = Math.min(f.cMin, f.cEnd)
	const cMax = Math.max(f.cMax, f.cEnd)
	const dRow = Math.max(f.rMin - f.rEnd, f.rEnd - f.rMax, 0)
	const dCol = Math.max(f.cMin - f.cEnd, f.cEnd - f.cMax, 0)
	if (dRow >= dCol) return { dir: "v", rMin, rMax, cMin: f.cMin, cMax: f.cMax }
	return { dir: "h", rMin: f.rMin, rMax: f.rMax, cMin, cMax }
})
const inFill = (r, c) => {
	const p = fillPreview.value
	return Boolean(p && r >= p.rMin && r <= p.rMax && c >= p.cMin && c <= p.cMax)
}

// Разбор числа внутри строки: "101", "001", "101А", "К-12" → { prefix, num, pad, suffix }
function parseNumToken(v) {
	const s = String(v ?? "").trim()
	const m = /^(.*?)(\d+)(\D*)$/.exec(s)
	if (!m) return null
	return { prefix: m[1], num: Number(m[2]), pad: m[2].length, suffix: m[3], isNum: typeof v === "number" }
}
function formatNumToken(tok, nextNum, isNumericCol) {
	if (isNumericCol || tok.isNum) return nextNum
	const neg = nextNum < 0 ? "-" : ""
	const abs = String(Math.abs(nextNum)).padStart(tok.pad, "0")
	return `${tok.prefix}${neg}${abs}${tok.suffix}`
}

// Определение арифметической прогрессии: [1, 2, 3] → шаг +1, [001, 002] → 003, [101А, 102А] → 103А
function detectSeries(vals, forceStep = false) {
	if (forceStep && vals.length === 1) {
		const p = parseNumToken(vals[0])
		if (p) return { ...p, start: p.num, step: 1 }
	}
	if (vals.length < 2) return null
	const parsed = vals.map(parseNumToken)
	if (parsed.some((p) => !p)) return null
	const { prefix, suffix } = parsed[0]
	if (parsed.some((p) => p.prefix !== prefix || p.suffix !== suffix)) return null
	const step = parsed[1].num - parsed[0].num
	for (let i = 2; i < parsed.length; i++) {
		if (parsed[i].num - parsed[i - 1].num !== step) return null
	}
	return { ...parsed[0], start: parsed[0].num, step }
}
function seriesValue(src, idx, isNumericCol, ctrl = false) {
	// Как в Excel:
	// - 1 ячейка + Ctrl → автоинкремент (+1)
	// - 2+ ячеек с шагом БЕЗ Ctrl → продолжает ряд; с Ctrl → просто повторяет паттерн
	const wantSeries = src.length === 1 ? ctrl : !ctrl
	if (wantSeries) {
		const ser = detectSeries(src, src.length === 1)
		if (ser) return formatNumToken(ser, ser.start + ser.step * idx, isNumericCol)
	}
	const mod = ((idx % src.length) + src.length) % src.length
	return cloneVal(src[mod])
}

// Живая подсказка значения, которое попадёт в последнюю протянутую ячейку (как в Excel!)
const fillTipValue = computed(() => {
	const f = fillDrag.value
	const p = fillPreview.value
	if (!f || !p) return ""
	if (p.rMin === f.rMin && p.rMax === f.rMax && p.cMin === f.cMin && p.cMax === f.cMax) return ""
	const col = props.columns[f.cMin]
	if (!col) return ""
	if (p.dir === "v") {
		const srcVals = []
		for (let r = f.rMin; r <= f.rMax; r++) srcVals.push(viewRows.value[r].row[col.key])
		const targetR = f.rEnd < f.rMin ? p.rMin : p.rMax
		const v = seriesValue(srcVals, targetR - f.rMin, col.type === "number", f.ctrl)
		return col.type === "select" ? optionLabel(col, v) : String(v ?? "")
	}
	return ""
})
const isFillTipCell = (r, c) => {
	const f = fillDrag.value
	const p = fillPreview.value
	if (!f || !p || !fillTipValue.value) return false
	const targetR = f.rEnd < f.rMin ? p.rMin : p.rMax
	return r === targetR && c === p.cMax
}

let fillScrollRaf = 0
let lastPointerY = 0

function updateFillEndFromY(clientY) {
	if (!fillDrag.value || !tbodyEl.value) return
	const rect = tbodyEl.value.getBoundingClientRect()
	let r = Math.floor((clientY - rect.top) / ROW_H)
	r = Math.max(0, r)
	// Если тянем ниже видимых запасных строк — динамически добавляем ещё строки прямо на лету!
	if (props.allowAdd && !activeFilterCount.value && r >= viewRows.value.length - 2) {
		extraSpare.value = Math.min(200, Math.max(extraSpare.value, r - realRowCount.value - SPARE_ROWS + 5))
	}
	fillDrag.value.rEnd = Math.min(viewRows.value.length - 1, r)
}

function tickFillScroll() {
	if (!fillDrag.value || !scrollEl.value) {
		fillScrollRaf = 0
		return
	}
	const box = scrollEl.value.getBoundingClientRect()
	const edge = 44
	let dy = 0
	if (lastPointerY > box.bottom - edge) dy = Math.min(22, Math.max(4, (lastPointerY - (box.bottom - edge)) * 0.45))
	else if (lastPointerY < box.top + edge) dy = -Math.min(22, Math.max(4, (box.top + edge - lastPointerY) * 0.45))
	if (dy !== 0) {
		scrollEl.value.scrollTop += dy
		updateFillEndFromY(lastPointerY)
	}
	fillScrollRaf = requestAnimationFrame(tickFillScroll)
}

function onFillMove(e) {
	if (!fillDrag.value) return
	lastPointerY = e.clientY
	fillDrag.value.ctrl = Boolean(e.ctrlKey || e.metaKey)
	updateFillEndFromY(e.clientY)
}

function startFill(e) {
	e.preventDefault()
	e.stopPropagation()
	const s = normSel.value
	if (!s) return
	lastPointerY = e.clientY
	fillDrag.value = { ...s, rEnd: s.rMax, cEnd: s.cMax, ctrl: Boolean(e.ctrlKey || e.metaKey) }
	document.addEventListener("pointermove", onFillMove)
	document.addEventListener("pointerup", finishFill, { once: true })
	cancelAnimationFrame(fillScrollRaf)
	fillScrollRaf = requestAnimationFrame(tickFillScroll)
}

function applyFill(src, target, ctrl = false, forcedMode = null) {
	let changed = false
	pushUndo()
	// Если протянули в запасные строки внизу — сначала материализуем их в реальные новые строки
	if (target.rMax >= realRowCount.value && props.allowAdd && !activeFilterCount.value) {
		ensureRealRow(target.rMax)
		changed = true
	}
	if (target.dir === "v") {
		for (let c = src.cMin; c <= src.cMax; c++) {
			const col = props.columns[c]
			const srcVals = []
			for (let r = src.rMin; r <= src.rMax; r++) srcVals.push(viewRows.value[r].row[col.key])
			for (let r = target.rMin; r <= target.rMax; r++) {
				if (r >= src.rMin && r <= src.rMax) continue
				const row = viewRows.value[r]?.row
				if (!row || isColReadonly(col, row)) continue
				const val = seriesValue(srcVals, r - src.rMin, col.type === "number", ctrl)
				if (!sameVal(row[col.key], val)) {
					row[col.key] = val
					changed = true
				}
			}
		}
	} else {
		for (let r = src.rMin; r <= src.rMax; r++) {
			const row = viewRows.value[r]?.row
			if (!row) continue
			const srcVals = []
			for (let c = src.cMin; c <= src.cMax; c++) srcVals.push(row[props.columns[c].key])
			for (let c = target.cMin; c <= target.cMax; c++) {
				if (c >= src.cMin && c <= src.cMax) continue
				const col = props.columns[c]
				if (isColReadonly(col, row)) continue
				const raw = seriesValue(srcVals, c - src.cMin, col.type === "number", ctrl)
				const val = col.type === "multiselect" ? (Array.isArray(raw) ? raw : parseValueForCol(raw, col)) : parseValueForCol(raw, col)
				if (val !== undefined && !sameVal(row[col.key], val)) {
					row[col.key] = val
					changed = true
				}
			}
		}
	}
	if (!changed) undoStack.value.pop()
	else {
		const isSingle = src.rMax === src.rMin && src.cMax === src.cMin
		const usedMode = forcedMode || (isSingle ? (ctrl ? "series" : "copy") : (ctrl ? "copy" : "series"))
		lastFill.value = { src: { ...src }, target: { ...target }, mode: usedMode }
	}
	extraSpare.value = 0
	sel.value = { r0: target.rMin, c0: target.cMin, r1: target.rMax, c1: target.cMax }
}
function finishFill() {
	document.removeEventListener("pointermove", onFillMove)
	cancelAnimationFrame(fillScrollRaf)
	fillScrollRaf = 0
	const f = fillDrag.value
	const p = fillPreview.value
	fillDrag.value = null
	if (!f || !p) {
		extraSpare.value = 0
		return
	}
	if (p.rMin === f.rMin && p.rMax === f.rMax && p.cMin === f.cMin && p.cMax === f.cMax) {
		extraSpare.value = 0
		return
	}
	applyFill(f, p, f.ctrl)
}
function fillToBottom() {
	const s = normSel.value
	const lastReal = realRowCount.value - 1
	if (!s || s.rMax >= lastReal) return
	applyFill(s, { dir: "v", rMin: s.rMin, rMax: lastReal, cMin: s.cMin, cMax: s.cMax }, false)
}
// Заполнить ВСЮ колонку (все видимые строки выше и ниже) значением активной ячейки
function fillEntireColumn() {
	const s = normSel.value
	const lastReal = realRowCount.value - 1
	if (!s || lastReal < 1) return
	const src = { rMin: s.rMin, rMax: s.rMin, cMin: s.cMin, cMax: s.cMax }
	applyFill(src, { dir: "v", rMin: 0, rMax: lastReal, cMin: s.cMin, cMax: s.cMax }, false)
}

// Ctrl+D — заполнить выделенный диапазон значением верхней строки (как в Excel)
function fillDownSelection() {
	const s = normSel.value
	if (!s || s.rMax <= s.rMin) return
	applyFill({ rMin: s.rMin, rMax: s.rMin, cMin: s.cMin, cMax: s.cMax }, { dir: "v", ...s }, false)
}
// Ctrl+R — заполнить вправо значением левого столбца (как в Excel)
function fillRightSelection() {
	const s = normSel.value
	if (!s || s.cMax <= s.cMin) return
	applyFill({ rMin: s.rMin, rMax: s.rMax, cMin: s.cMin, cMax: s.cMin }, { dir: "h", ...s }, false)
}
// Продолжить ряд по выделенному диапазону (из контекстного меню или кнопки)
function fillSeriesSelection() {
	const s = normSel.value
	if (!s || s.rMax <= s.rMin) return
	// Если первые две ячейки образуют шаг — продолжаем его, иначе +1 от первой ячейки
	const c = s.cMin
	const col = props.columns[c]
	const v0 = viewRows.value[s.rMin].row[col.key]
	const v1 = viewRows.value[s.rMin + 1]?.row[col.key]
	const hasTwo = s.rMax - s.rMin >= 2 && detectSeries([v0, v1]) !== null
	if (hasTwo) {
		applyFill({ rMin: s.rMin, rMax: s.rMin + 1, cMin: s.cMin, cMax: s.cMax }, { dir: "v", ...s }, false)
	} else {
		applyFill({ rMin: s.rMin, rMax: s.rMin, cMin: s.cMin, cMax: s.cMax }, { dir: "v", ...s }, true)
	}
}

/* ---------- Буфер обмена (полная совместимость с Microsoft Excel TSV) ---------- */
function serializeTsv(matrix) {
	return matrix
		.map((row) =>
			row
				.map((cell) => {
					const s = String(cell ?? "")
					return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
				})
				.join("\t"),
		)
		.join("\r\n")
}
function parseTsv(text) {
	const rows = []
	let row = []
	let cell = ""
	let inQ = false
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]
		if (inQ) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					cell += '"'
					i++
				} else inQ = false
			} else cell += ch
		} else if (ch === '"' && !cell) {
			inQ = true
		} else if (ch === "\t") {
			row.push(cell)
			cell = ""
		} else if (ch === "\r" || ch === "\n") {
			if (ch === "\r" && text[i + 1] === "\n") i++
			row.push(cell)
			rows.push(row)
			row = []
			cell = ""
		} else {
			cell += ch
		}
	}
	if (cell !== "" || row.length) {
		row.push(cell)
		rows.push(row)
	}
	if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") rows.pop()
	return rows
}

function copyRangeToClipboard() {
	const s = normSel.value
	if (!s) return ""
	const mat = []
	for (let r = s.rMin; r <= s.rMax; r++) {
		const line = []
		for (let c = s.cMin; c <= s.cMax; c++) {
			line.push(displayCell(viewRows.value[r].row, props.columns[c]))
		}
		mat.push(line)
	}
	return serializeTsv(mat)
}
function onCopy(e) {
	if (editing.value || findOpen.value || isInExternalInput(e.target)) return
	const tsv = copyRangeToClipboard()
	if (!tsv) return
	e.preventDefault()
	e.clipboardData.setData("text/plain", tsv)
	copiedRange.value = normSel.value ? { ...normSel.value } : null
}
function onCut(e) {
	if (editing.value || findOpen.value || isInExternalInput(e.target)) return
	onCopy(e)
	clearSelection()
}
function clipboardMatrix(data) {
	if (!data) return []
	const text = data.getData("text/plain") || data.getData("text")
	if (text) return parseTsv(text)
	const html = data.getData("text/html")
	if (!html) return []
	const contents = document.createElement("template")
	contents.innerHTML = html
	const table = contents.content.querySelector("table")
	if (!table) return []
	return Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent || ""))
}

function onPaste(e) {
	if (findOpen.value) return
	const target = e.target
	const editingCell = target?.classList.contains("k-grid__ed")
	const editingFormula = target?.classList.contains("k-grid__fx-in")
	const fromPasteBox = target === pasteInput.value
	if (isInExternalInput(target) && !editingFormula && !fromPasteBox) return
	const matrix = clipboardMatrix(e.clipboardData)
	const isRange = matrix.length > 1 || matrix[0]?.length > 1
	if (!fromPasteBox && (editing.value || editingFormula) && !isRange) return
	if (!matrix.length) return
	e.preventDefault()
	if (editingCell || editingFormula || fromPasteBox) {
		editing.value = null
		formulaDraft.value = null
	}
	if (pasteMatrix(matrix) && fromPasteBox) closePaste()
	else if (editingCell || editingFormula) focusGrid()
}

function applyPastedText() {
	if (pasteMatrix(parseTsv(pastedText.value))) closePaste()
}

function pasteMatrix(mat) {
	while (mat.length && mat[mat.length - 1].every(value => !value.trim())) mat.pop()
	if (!mat.length) return false
	if (!normSel.value && props.allowAdd && !activeFilterCount.value) selectCell(realRowCount.value, 0)
	const s = normSel.value
	if (!s) {
		toast.error("Выберите ячейку, с которой начнётся вставка")
		return false
	}

	pushUndo()
	let changed = false

	if (mat.length === 1 && mat[0].length === 1 && (s.rMax > s.rMin || s.cMax > s.cMin)) {
		const raw = mat[0][0]
		if (s.rMax >= realRowCount.value && props.allowAdd && !activeFilterCount.value) {
			ensureRealRow(s.rMax)
			changed = true
		}
		for (let r = s.rMin; r <= s.rMax; r++) {
			const row = viewRows.value[r]?.row
			if (!row) continue
			for (let c = s.cMin; c <= s.cMax; c++) {
				const col = props.columns[c]
				if (isColReadonly(col, row)) continue
				const val = parseValueForCol(raw, col)
				if (val !== undefined && !sameVal(row[col.key], val)) {
					row[col.key] = val
					changed = true
				}
			}
		}
	} else {
		// Снимок целей сохраняет исходный порядок при сортировке и фильтрах.
		const targets = viewRows.value.slice(s.rMin, s.rMin + mat.length).filter(item => !item.spare).map(item => item.row)
		if (props.allowAdd && !activeFilterCount.value) {
			const gap = Math.max(0, s.rMin - realRowCount.value)
			for (let i = 0; i < gap; i++) draft.value.push({ ...props.defaultRow(), _isNew: true, _tmpId: `new_${tmpSeq++}` })
			while (targets.length < mat.length) {
				draft.value.push({ ...props.defaultRow(), _isNew: true, _tmpId: `new_${tmpSeq++}` })
				targets.push(draft.value[draft.value.length - 1])
				changed = true
			}
		}
		for (let dr = 0; dr < targets.length; dr++) {
			const row = targets[dr]
			for (let dc = 0; dc < mat[dr].length; dc++) {
				const c = s.cMin + dc
				if (c >= props.columns.length) break
				const col = props.columns[c]
				if (isColReadonly(col, row)) continue
				const val = parseValueForCol(mat[dr][dc], col)
				if (val !== undefined && !sameVal(row[col.key], val)) {
					row[col.key] = val
					changed = true
				}
			}
		}
		const r1 = Math.min(viewRows.value.length - 1, s.rMin + mat.length - 1)
		const c1 = Math.min(props.columns.length - 1, s.cMin + (mat[0]?.length || 1) - 1)
		sel.value = { r0: s.rMin, c0: s.cMin, r1, c1 }
	}
	if (!changed) {
		undoStack.value.pop()
		toast.info("В выбранных ячейках нет изменений")
	}
	return changed
}

/* ---------- Строки: добавление / дублирование / удаление / очистка ---------- */
function clearSelection() {
	const s = normSel.value
	if (!s) return
	pushUndo()
	let changed = false
	for (let r = s.rMin; r <= s.rMax; r++) {
		const item = viewRows.value[r]
		if (!item || item.spare) continue
		const row = item.row
		for (let c = s.cMin; c <= s.cMax; c++) {
			const col = props.columns[c]
			if (isColReadonly(col, row)) continue
			const empty = col.type === "multiselect" ? [] : ""
			if (!sameVal(row[col.key], empty)) {
				row[col.key] = empty
				changed = true
			}
		}
	}
	if (!changed) undoStack.value.pop()
}

function addRow(afterViewIdx = null) {
	pushUndo()
	const row = { ...props.defaultRow(), _isNew: true, _tmpId: `new_${tmpSeq++}` }
	if (afterViewIdx != null && viewRows.value[afterViewIdx]) {
		const insAt = viewRows.value[afterViewIdx].origIdx + 1
		draft.value.splice(insAt, 0, row)
	} else {
		draft.value.push(row)
	}
	const idx = viewRows.value.findIndex((x) => x.row === row)
	if (idx >= 0) {
		sel.value = { r0: idx, c0: 0, r1: idx, c1: 0 }
		nextTick(() => startEdit(idx, 0))
	}
}

// Дублирование выделенных строк с умным автоинкрементом первой колонки (например № 105 → № 106)
function duplicateSelected() {
	const s = normSel.value
	if (!s || !props.allowAdd) return
	pushUndo()
	const firstCol = props.columns[0]
	const lastItem = viewRows.value[s.rMax]
	let insertAt = lastItem ? lastItem.origIdx + 1 : draft.value.length
	const created = []
	for (let r = s.rMin; r <= s.rMax; r++) {
		const src = viewRows.value[r].row
		const copy = cloneRow(src)
		delete copy[props.rowKey]
		copy._isNew = true
		copy._tmpId = `new_${tmpSeq++}`
		if (firstCol && !firstCol.readonly) {
			const tok = parseNumToken(copy[firstCol.key])
			if (tok) copy[firstCol.key] = formatNumToken(tok, tok.num + (s.rMax - s.rMin + 1), firstCol.type === "number")
		}
		draft.value.splice(insertAt++, 0, copy)
		created.push(copy)
	}
	if (created.length) {
		const r0 = viewRows.value.findIndex((x) => x.row === created[0])
		const r1 = viewRows.value.findIndex((x) => x.row === created[created.length - 1])
		if (r0 >= 0) sel.value = { r0, c0: 0, r1: r1 >= 0 ? r1 : r0, c1: props.columns.length - 1 }
	}
}

function toggleDeleteSelected() {
	const s = normSel.value
	if (!s) return
	pushUndo()
	const rowsToAct = []
	for (let r = s.rMin; r <= s.rMax; r++) {
		const item = viewRows.value[r]
		if (item && !item.spare) rowsToAct.push(item)
	}
	if (!rowsToAct.length) {
		undoStack.value.pop()
		return
	}
	const allDeleted = rowsToAct.every((x) => !isNewRow(x.row) && isDeletedRow(x.row))
	const toSplice = []
	for (const x of rowsToAct) {
		if (isNewRow(x.row)) toSplice.push(x.origIdx)
		else {
			const id = x.row[props.rowKey]
			if (allDeleted) deletedIds.value.delete(id)
			else deletedIds.value.add(id)
		}
	}
	for (const idx of toSplice.sort((a, b) => b - a)) draft.value.splice(idx, 1)
	deletedIds.value = new Set(deletedIds.value)
	if (sel.value.r0 >= viewRows.value.length) {
		const last = Math.max(0, viewRows.value.length - 1)
		sel.value = viewRows.value.length ? { r0: last, c0: 0, r1: last, c1: 0 } : { r0: -1, c0: -1, r1: -1, c1: -1 }
	}
}

/* ---------- Контекстное меню по правому клику ---------- */
const ctxMenu = ref(null) // { left, top }
function onCellContext(r, c, e) {
	e.preventDefault()
	if (!inSel(r, c)) selectCell(r, c)
	ctxMenu.value = {
		left: Math.min(e.clientX, window.innerWidth - 230),
		top: Math.min(e.clientY, window.innerHeight - 300),
	}
}
function runCtx(fn) {
	ctxMenu.value = null
	fn()
	focusGrid()
}
function copyViaMenu() {
	const tsv = copyRangeToClipboard()
	if (tsv) navigator.clipboard?.writeText(tsv).catch(() => {})
}

/* ---------- Поиск и замена (Ctrl+H / Ctrl+F) ---------- */
const findOpen = ref(false)
const findText = ref("")
const replaceText = ref("")
const findOnlySel = ref(false)

async function openFind() {
	findOpen.value = true
	await nextTick()
	findInput.value?.focus()
}
function closeFind() {
	findOpen.value = false
	focusGrid()
}
function replaceAll() {
	const q = findText.value
	if (!q) return
	const s = normSel.value
	const rMin = findOnlySel.value && s ? s.rMin : 0
	const rMax = findOnlySel.value && s ? s.rMax : viewRows.value.length - 1
	const cMin = findOnlySel.value && s ? s.cMin : 0
	const cMax = findOnlySel.value && s ? s.cMax : props.columns.length - 1

	pushUndo()
	let count = 0
	const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")
	for (let r = rMin; r <= rMax; r++) {
		const row = viewRows.value[r].row
		for (let c = cMin; c <= cMax; c++) {
			const col = props.columns[c]
			if (isColReadonly(col, row) || col.type === "select" || col.type === "multiselect") continue
			const cur = String(row[col.key] ?? "")
			if (!re.test(cur)) continue
			re.lastIndex = 0
			const nextStr = cur.replace(re, replaceText.value)
			const parsed = parseValueForCol(nextStr, col)
			if (parsed !== undefined && !sameVal(row[col.key], parsed)) {
				row[col.key] = parsed
				count++
			}
		}
	}
	if (!count) undoStack.value.pop()
}

/* ---------- Клавиатура (как в Excel) ---------- */
const isInExternalInput = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el !== keyboardInput.value && !el.classList.contains("k-grid__ed")

function onKeyDown(e) {
	if (isInExternalInput(e.target)) return
	const mod = e.ctrlKey || e.metaKey
	if (mod && e.code === "KeyS") {
		e.preventDefault()
		if (dirtySummary.value.total && !props.saving) saveAll()
		return
	}
	if (mod && e.code === "KeyZ") {
		e.preventDefault()
		if (e.shiftKey) redo()
		else undo()
		return
	}
	if (mod && e.code === "KeyY") {
		e.preventDefault()
		redo()
		return
	}
	if (mod && (e.code === "KeyH" || e.code === "KeyF")) {
		e.preventDefault()
		openFind()
		return
	}
	if (editing.value) {
		if (e.key === "Escape") {
			e.preventDefault()
			cancelEdit()
		} else if (e.key === "Enter") {
			e.preventDefault()
			const { r, c } = editing.value
			commitEdit()
			selectCell(r + (e.shiftKey ? -1 : 1), c)
			focusGrid()
		} else if (e.key === "Tab") {
			e.preventDefault()
			const { r, c } = editing.value
			commitEdit()
			selectCell(r, c + (e.shiftKey ? -1 : 1))
			focusGrid()
		}
		return
	}
	if (findOpen.value || filterMenu.value || ctxMenu.value) {
		if (e.key === "Escape") {
			closeFind()
			filterMenu.value = null
			ctxMenu.value = null
		}
		return
	}
	if (mod && e.code === "KeyA") {
		e.preventDefault()
		selectAll()
		return
	}
	if (mod && e.code === "KeyD") {
		e.preventDefault()
		fillDownSelection()
		return
	}
	if (mod && e.code === "KeyR") {
		e.preventDefault()
		fillRightSelection()
		return
	}
	const { r0, c0, r1, c1 } = sel.value
	if (r0 < 0) {
		if (viewRows.value.length && e.key.startsWith("Arrow")) {
			e.preventDefault()
			selectCell(0, 0)
		}
		return
	}

	if (e.key === "ArrowDown") {
		e.preventDefault()
		selectCell((e.shiftKey ? r1 : r0) + 1, e.shiftKey ? c1 : c0, e.shiftKey)
	} else if (e.key === "ArrowUp") {
		e.preventDefault()
		selectCell((e.shiftKey ? r1 : r0) - 1, e.shiftKey ? c1 : c0, e.shiftKey)
	} else if (e.key === "ArrowRight") {
		e.preventDefault()
		selectCell(e.shiftKey ? r1 : r0, (e.shiftKey ? c1 : c0) + 1, e.shiftKey)
	} else if (e.key === "ArrowLeft") {
		e.preventDefault()
		selectCell(e.shiftKey ? r1 : r0, (e.shiftKey ? c1 : c0) - 1, e.shiftKey)
	} else if (e.key === "Tab") {
		e.preventDefault()
		selectCell(r0, c0 + (e.shiftKey ? -1 : 1))
	} else if (e.key === "Enter") {
		e.preventDefault()
		selectCell(r0 + (e.shiftKey ? -1 : 1), c0)
	} else if (e.key === "Home") {
		e.preventDefault()
		selectCell(r0, 0, e.shiftKey)
	} else if (e.key === "End") {
		e.preventDefault()
		selectCell(r0, props.columns.length - 1, e.shiftKey)
	} else if (e.key === "F2") {
		e.preventDefault()
		startEdit(r0, c0)
	} else if (e.key === "Delete" || e.key === "Backspace") {
		e.preventDefault()
		clearSelection()
	} else if (!mod && !e.altKey && e.key.length === 1) {
		const col = props.columns[c0]
		const item = viewRows.value[r0]
		if (col && item && col.type !== "select" && col.type !== "multiselect" && !isColReadonly(col, item.row)) {
			e.preventDefault()
			startEdit(r0, c0, e.key)
		}
	}
}

/* ---------- Строка состояния Excel ---------- */
const stats = computed(() => {
	const s = normSel.value
	if (!s) return null
	let cells = 0
	let nonEmpty = 0
	let nums = []
	for (let r = s.rMin; r <= s.rMax; r++) {
		const row = viewRows.value[r].row
		for (let c = s.cMin; c <= s.cMax; c++) {
			cells++
			const v = row[props.columns[c].key]
			if (v !== "" && v != null && (!Array.isArray(v) || v.length)) {
				nonEmpty++
				const n = Number(v)
				if (props.columns[c].type === "number" && Number.isFinite(n)) nums.push(n)
			}
		}
	}
	if (!nums.length) return { cells, nonEmpty }
	const sum = nums.reduce((a, b) => a + b, 0)
	return {
		cells,
		nonEmpty,
		sum,
		avg: Math.round((sum / nums.length) * 100) / 100,
		min: Math.min(...nums),
		max: Math.max(...nums),
	}
})

/* ---------- Сохранение ---------- */
function saveAll() {
	if (editing.value) commitEdit()
	const updates = []
	const creates = []
	const deletes = [...deletedIds.value]
	for (const r of draft.value) {
		if (isNewRow(r)) creates.push(cloneRow(r))
		else if (!isDeletedRow(r) && isRowDirty(r)) updates.push(cloneRow(r))
	}
	emit("save", { updates, creates, deletes })
}

function colLetter(i) {
	let s = ""
	let n = i
	while (n >= 0) {
		s = String.fromCharCode(65 + (n % 26)) + s
		n = Math.floor(n / 26) - 1
	}
	return s
}

function onWheel(e) {
	if (e.shiftKey && scrollEl.value && scrollEl.value.scrollWidth > scrollEl.value.clientWidth) {
		e.preventDefault()
		scrollEl.value.scrollLeft += e.deltaY
	}
}
function onDocDown(e) {
	if (editing.value && root.value && !root.value.contains(e.target)) commitEdit()
	if (ctxMenu.value && !e.target.closest?.(".k-grid__ctx")) ctxMenu.value = null
	if (filterMenu.value && !e.target.closest?.(".k-grid__fpop") && !e.target.closest?.(".k-grid__fbtn")) filterMenu.value = null
}
function onBeforeUnload(e) {
	if (dirtySummary.value.total > 0) {
		e.preventDefault()
		e.returnValue = ""
	}
}
watch(() => props.rows, initFromProps, { immediate: true })

onMounted(() => {
	focusGrid()
	document.addEventListener("pointerdown", onDocDown)
	window.addEventListener("beforeunload", onBeforeUnload)
	if (scrollEl.value && typeof ResizeObserver !== "undefined") {
		viewportH.value = scrollEl.value.clientHeight || 560
		scrollRo = new ResizeObserver(() => {
			if (scrollEl.value) viewportH.value = scrollEl.value.clientHeight || 560
		})
		scrollRo.observe(scrollEl.value)
	}
})
onUnmounted(() => {
	document.removeEventListener("pointerdown", onDocDown)
	document.removeEventListener("pointermove", onFillMove)
	document.removeEventListener("pointermove", onSelMove)
	cancelAnimationFrame(fillScrollRaf)
	cancelAnimationFrame(selDragRaf)
	scrollRo?.disconnect()
	window.removeEventListener("beforeunload", onBeforeUnload)
})
</script>

<template>
	<div
		ref="root"
		class="k-grid"
		:class="{ 'is-embedded': embedded }"
		tabindex="0"
		@keydown="onKeyDown"
		@copy="onCopy"
		@cut="onCut"
		@paste="onPaste"
	>
		<textarea ref="keyboardInput" class="k-grid__keyboard" tabindex="-1"
			aria-label="Клавиатурный ввод таблицы" :value="''" @input="$event.target.value = ''" />
		<!-- Панель инструментов -->
		<div class="k-grid__bar">
			<div class="k-grid__tools">
				<Button size="sm" :aria-expanded="showPaste" @click="showPaste ? closePaste() : openPaste()">Вставить</Button>
				<Button size="sm" icon="rotate-ccw" :disabled="!undoStack.length" title="Отменить (Ctrl+Z)" @click="undo" />
				<Button size="sm" icon="rotate-cw" :disabled="!redoStack.length" title="Повторить (Ctrl+Y)" @click="redo" />
				<Button size="sm" icon="search" :variant="findOpen ? 'brand' : 'default'" title="Найти и заменить (Ctrl+H)" @click="findOpen ? closeFind() : openFind()">Замена</Button>
				<Button v-if="allowAdd" size="sm" icon="plus" title="Добавить пустую строку" @click="addRow()">Строка</Button>
				<Button v-if="allowAdd" size="sm" icon="copy" :disabled="!normSel" title="Дублировать выделенные строки (с автоувеличением номера)" @click="duplicateSelected">Дублировать</Button>
				<Button size="sm" icon="arrow-down" :disabled="!normSel || realRowCount < 2" title="Заполнить вниз (Ctrl+D) или всю колонку" @click="normSel && normSel.rMax > normSel.rMin ? fillDownSelection() : fillEntireColumn()">
					{{ normSel && normSel.rMax > normSel.rMin ? "Вниз" : "Всю колонку" }}
				</Button>
				<Button size="sm" icon="trending-up" :disabled="!normSel || normSel.rMax <= normSel.rMin" title="Продолжить числовой ряд (1, 2, 3…)" @click="fillSeriesSelection">Ряд</Button>
				<Button v-if="allowDelete" size="sm" icon="trash" :disabled="!normSel" title="Пометить выбранные строки на удаление" @click="toggleDeleteSelected">Удалить</Button>
				<Button v-if="exportable" size="sm" icon="download" @click="emit('export')">Excel (.xlsx)</Button>
				<button v-if="activeFilterCount || colSort.key" type="button" class="k-grid__fchip" @click="clearAllFilters">
					<span>Показано {{ realRowCount }} из {{ draft.length }}</span>
					<Icon name="x" size="0.85em" />
				</button>
				<div v-if="lastFill" class="k-grid__afopt" title="Параметры последнего автозаполнения">
					<button type="button" :class="{ on: lastFill.mode === 'copy' }" @click="switchLastFill('copy')">Копировать</button>
					<button type="button" :class="{ on: lastFill.mode === 'series' }" @click="switchLastFill('series')">Ряд (1, 2, 3…)</button>
				</div>
			</div>
			<div v-if="!embedded" class="k-grid__save">
				<span v-if="dirtySummary.total" class="k-grid__dirty-info">
					<template v-if="dirtySummary.updated">изменено: {{ dirtySummary.updated }}</template>
					<template v-if="dirtySummary.created"><template v-if="dirtySummary.updated"> · </template>новых: {{ dirtySummary.created }}</template>
					<template v-if="dirtySummary.deleted"><template v-if="dirtySummary.updated || dirtySummary.created"> · </template>удалить: {{ dirtySummary.deleted }}</template>
				</span>
				<Button v-if="dirtySummary.total" size="sm" variant="ghost" :disabled="saving" @click="initFromProps">Сбросить</Button>
				<Button size="sm" variant="primary" icon="check" :disabled="!dirtySummary.total" :loading="saving" @click="saveAll">
					Сохранить{{ dirtySummary.total ? ` (${dirtySummary.total})` : "" }}
				</Button>
			</div>
		</div>

		<div v-if="showPaste" class="k-grid__paste">
			<label>
				Скопируйте диапазон в Excel и нажмите Ctrl+V здесь.
				<textarea ref="pasteInput" v-model="pastedText" rows="2" placeholder="Данные из Excel"
					@keydown.esc.stop.prevent="closePaste" />
			</label>
			<Button size="sm" :disabled="!pastedText.trim()" @click="applyPastedText">Вставить данные</Button>
			<Button size="sm" variant="ghost" @click="closePaste">Закрыть</Button>
		</div>

		<!-- Строка формул как в Excel -->
		<div class="k-grid__fx">
			<span class="k-grid__addr" title="Выделенный диапазон">{{ activeAddress }}</span>
			<span class="k-grid__fx-ic">fx</span>
			<input
				:value="formulaText"
				class="k-grid__fx-in"
				:disabled="activeColReadonly"
				placeholder="Значение или формула, например =(2+1)*2"
				@input="formulaDraft = $event.target.value"
				@blur="commitFormula"
				@keydown.enter.prevent="commitFormula(); focusGrid()"
				@keydown.esc.prevent="formulaDraft = null; focusGrid()"
			/>
		</div>

		<!-- Панель ошибок прямо сверху: сразу видно точную причину -->
		<div
			v-if="errorEntries.length"
			class="k-grid__errbar"
			role="alert"
			@mouseenter="errHovered = true; clearTimeout(errTimer)"
			@mouseleave="errHovered = false; startErrTimer()"
		>
			<Icon name="alert-triangle" size="0.95rem" class="k-grid__err-ic" />
			<div class="k-grid__errbar-text">
				<template v-if="activeRowError">
					<b>Строка {{ activeRowError.rowNum }}:</b> {{ activeRowError.msg }}
					<span v-if="errorEntries.length > 1" class="k-grid__errbar-cnt"> (ещё {{ errorEntries.length - 1 }})</span>
				</template>
				<template v-else>
					<b>Ошибки ({{ errorEntries.length }}):</b> {{ errorEntries[0][1] }}
				</template>
			</div>
			<Button v-if="errorEntries.length > 1" size="sm" variant="ghost" @click="jumpNextError">Следующая</Button>
			<button type="button" class="k-grid__errbar-x" title="Скрыть подсветку ошибок" @click="clearErrors">
				<Icon name="x" size="0.9rem" />
			</button>
		</div>

		<!-- Поиск и замена (Ctrl+H) -->
		<div v-if="findOpen" class="k-grid__find" @keydown.stop="e => e.key === 'Escape' && closeFind()">
			<Input ref="findInput" v-model="findText" placeholder="Найти…" style="width: 12rem" @keydown.enter="replaceAll" />
			<Input v-model="replaceText" placeholder="Заменить на…" style="width: 12rem" @keydown.enter="replaceAll" />
			<label class="k-grid__chk"><input v-model="findOnlySel" type="checkbox" /> Только в выделении</label>
			<Button size="sm" variant="primary" :disabled="!findText" @click="replaceAll">Заменить все</Button>
			<Button size="sm" variant="ghost" icon="x" @click="closeFind" />
		</div>

		<!-- Таблица -->
		<div ref="scrollEl" class="k-grid__scroll" @wheel="onWheel" @scroll.passive="onScroll">
			<table class="k-grid__tbl">
				<thead>
					<tr>
						<th class="k-grid__corner" title="Выделить всё (Ctrl+A)" @click="selectAll">#</th>
						<th
							v-for="(c, ci) in columns"
							:key="c.key"
							:class="{ 'is-col-sel': isColInSel(ci) }"
							:style="{ width: colWidths[c.key] || c.width, minWidth: c.minWidth || '110px' }"
							@click="selectCol(ci, $event)"
						>
							<div class="k-grid__th-in">
								<span class="k-grid__col-let">{{ colLetter(ci) }}</span>
								<span class="k-grid__col-lbl">{{ c.label }}</span>
								<button
									type="button"
									class="k-grid__fbtn"
									:class="{ on: hasColFilter(c.key) || colSort.key === c.key }"
									:title="hasColFilter(c.key) ? 'Фильтр активен' : 'Фильтр и сортировка'"
									@click="openFilterMenu(c, ci, $event)"
								>
									<Icon :name="colSort.key === c.key ? (colSort.dir > 0 ? 'chevron-up' : 'chevron-down') : 'chevron-down'" size="0.85em" />
								</button>
							</div>
							<span
								class="k-grid__resizer"
								title="Потяните для изменения ширины (двойной клик — автоподбор)"
								@pointerdown="startResize(c, $event)"
								@dblclick.stop="autoFitCol(c)"
							/>
						</th>
					</tr>
				</thead>
				<tbody ref="tbodyEl">
					<tr v-if="topPad > 0" class="k-grid__spacer" aria-hidden="true"><td :colspan="columns.length + 1" :style="{ height: topPad + 'px', padding: 0, border: 'none' }" /></tr>
					<tr
						v-for="({ row, spare, ri }) in visibleSlice"
						:key="rowIdOf(row)"
						:class="{
							'is-spare': spare,
							'is-new': isNewRow(row),
							'is-del': isDeletedRow(row),
							'is-err': Boolean(localErrors[rowIdOf(row)]),
						}"
					>
						<td
							class="k-grid__rn"
							:class="{ 'is-row-sel': isRowInSel(ri) }"
							:title="localErrors[rowIdOf(row)] || 'Клик — выделить строку'"
							@click="selectRow(ri, $event)"
							@contextmenu="onCellContext(ri, 0, $event)"
						>
							<Icon v-if="localErrors[rowIdOf(row)]" name="alert-triangle" size="0.85rem" class="k-grid__err-ic" />
							<span v-else-if="isNewRow(row)" class="k-grid__new-ic">+</span>
							<span v-else>{{ ri + 1 }}</span>
						</td>
						<td
							v-for="(col, ci) in columns"
							:key="col.key"
							class="k-grid__cell"
							:title="isCellError(row, col) ? localErrors[rowIdOf(row)] : undefined"
							:class="{
								'is-sel': inSel(ri, ci),
								'is-sel-t': inSel(ri, ci) && ri === normSel.rMin,
								'is-sel-b': inSel(ri, ci) && ri === normSel.rMax,
								'is-sel-l': inSel(ri, ci) && ci === normSel.cMin,
								'is-sel-r': inSel(ri, ci) && ci === normSel.cMax,
								'is-act': isActive(ri, ci),
								'is-copy': inCopied(ri, ci),
								'is-fill': inFill(ri, ci),
								'is-dirty': isCellDirty(row, col),
								'is-cell-err': isCellError(row, col),
								'is-ro': isColReadonly(col, row),
								'is-num': col.type === 'number',
							}"
							@pointerdown="onCellDown(ri, ci, $event)"
							@pointerenter="onCellEnter(ri, ci, $event)"
							@dblclick="startEdit(ri, ci)"
							@contextmenu="onCellContext(ri, ci, $event)"
						>
							<template v-if="editing && editing.r === ri && editing.c === ci">
								<select
									v-if="col.type === 'select'"
									ref="editInput"
									v-model="editing.value"
									class="k-grid__ed"
									@change="commitEdit"
									@blur="commitEdit"
								>
									<option v-for="o in col.options || []" :key="o.value" :value="o.value">{{ o.label }}</option>
								</select>
								<div v-else-if="col.type === 'multiselect'" class="k-grid__ms-wrap" @pointerdown.stop>
									<div class="k-grid__val">{{ displayCell(row, col) || "—" }}</div>
									<div class="k-grid__ms-pop">
										<label v-for="o in col.options || []" :key="o.value" class="k-grid__ms-opt">
											<input
												type="checkbox"
												:checked="(editing.value || []).some(x => String(x) === String(o.value))"
												@change="toggleMulti(o.value)"
											/>
											<span>{{ o.label }}</span>
										</label>
										<div class="k-grid__ms-foot">
											<Button size="sm" variant="primary" @click="commitEdit">Готово</Button>
										</div>
									</div>
								</div>
								<input
									v-else
									ref="editInput"
									v-model="editing.value"
									:type="col.type === 'number' ? 'text' : 'text'"
									:inputmode="col.type === 'number' ? 'decimal' : undefined"
									class="k-grid__ed"
									@blur="commitEdit"
								/>
							</template>
							<div v-else class="k-grid__val" :title="displayCell(row, col)">
								{{ displayCell(row, col) }}
							</div>

							<!-- Живая подсказка значения при протяжке (как в Excel) -->
							<span v-if="isFillTipCell(ri, ci)" class="k-grid__ftip">{{ fillTipValue }}</span>

							<!-- Маркер заполнения (Fill Handle) -->
							<span
								v-if="isFillCorner(ri, ci)"
								class="k-grid__handle"
								title="Потяните для заполнения (1, 2, 3 → 4, 5…; Ctrl — переключить ряд/копию; двойной клик — до конца)"
								@pointerdown="startFill"
								@dblclick.stop="fillToBottom"
							/>
						</td>
					</tr>
					<tr v-if="botPad > 0" class="k-grid__spacer" aria-hidden="true"><td :colspan="columns.length + 1" :style="{ height: botPad + 'px', padding: 0, border: 'none' }" /></tr>
				</tbody>
			</table>
		</div>

		<!-- Меню автофильтра Excel -->
		<Teleport to="body">
			<div
				v-if="filterMenu"
				class="k-grid__fpop"
				:style="{ left: filterMenu.left + 'px', top: filterMenu.top + 'px' }"
				@keydown.esc="filterMenu = null"
			>
				<div class="k-grid__fsort">
					<button type="button" :class="{ on: colSort.key === filterMenu.col.key && colSort.dir === 1 }" @click="sortByCol(filterMenu.col.key, 1)">
						<Icon name="chevron-up" size="0.9em" /> По возрастанию (А → Я)
					</button>
					<button type="button" :class="{ on: colSort.key === filterMenu.col.key && colSort.dir === -1 }" @click="sortByCol(filterMenu.col.key, -1)">
						<Icon name="chevron-down" size="0.9em" /> По убыванию (Я → А)
					</button>
				</div>
				<input ref="filterSearchEl" v-model="filterMenu.search" class="k-grid__fsearch" placeholder="Поиск значений…" />
				<div class="k-grid__fquick">
					<button type="button" @click="filterSelectAll(true)">Выбрать все</button>
					<button type="button" @click="filterSelectAll(false)">Снять все</button>
				</div>
				<div class="k-grid__flist">
					<label v-for="o in filterOptions" :key="o.value" class="k-grid__fopt">
						<input type="checkbox" :checked="filterMenu.selected.has(o.value)" @change="toggleFilterVal(o.value)" />
						<span class="k-grid__fopt-lbl">{{ o.label }}</span>
						<span class="k-grid__fopt-cnt">{{ o.count }}</span>
					</label>
				</div>
				<div class="k-grid__ffoot">
					<Button v-if="hasColFilter(filterMenu.col.key)" size="sm" variant="ghost" @click="clearColFilter(filterMenu.col.key)">Сбросить</Button>
					<span class="k-grid__grow" />
					<Button size="sm" variant="primary" @click="applyFilterMenu">Применить</Button>
				</div>
			</div>

			<!-- Контекстное меню по правому клику -->
			<div
				v-if="ctxMenu"
				class="k-grid__ctx"
				:style="{ left: ctxMenu.left + 'px', top: ctxMenu.top + 'px' }"
			>
				<button type="button" @click="runCtx(copyViaMenu)"><Icon name="copy" size="0.9em" /> Копировать <kbd>Ctrl+C</kbd></button>
				<button type="button" @click="runCtx(clearSelection)"><Icon name="x" size="0.9em" /> Очистить ячейки <kbd>Del</kbd></button>
				<div class="k-grid__ctx-sep" />
				<button type="button" :disabled="!normSel || normSel.rMax <= normSel.rMin" @click="runCtx(fillDownSelection)"><Icon name="arrow-down" size="0.9em" /> Заполнить вниз <kbd>Ctrl+D</kbd></button>
				<button type="button" :disabled="!normSel || realRowCount < 2" @click="runCtx(fillEntireColumn)"><Icon name="arrow-down" size="0.9em" /> На всю колонку</button>
				<button type="button" :disabled="!normSel || normSel.rMax <= normSel.rMin" @click="runCtx(fillSeriesSelection)"><Icon name="trending-up" size="0.9em" /> Продолжить ряд (1, 2, 3…)</button>
				<template v-if="allowAdd">
					<div class="k-grid__ctx-sep" />
					<button type="button" @click="runCtx(duplicateSelected)"><Icon name="copy" size="0.9em" /> Дублировать строки</button>
					<button type="button" @click="runCtx(() => addRow(normSel?.rMax))"><Icon name="plus" size="0.9em" /> Вставить строку ниже</button>
				</template>
				<template v-if="allowDelete">
					<div class="k-grid__ctx-sep" />
					<button type="button" class="danger" @click="runCtx(toggleDeleteSelected)"><Icon name="trash" size="0.9em" /> Удалить / вернуть строки</button>
				</template>
			</div>
		</Teleport>

		<!-- Сообщения об ошибках перенесены в верхнюю панель -->

		<!-- Строка состояния как в Excel -->
		<div class="k-grid__foot">
			<span class="k-grid__hint">
				1, 2, 3 + уголок → ряд · Ctrl+уголок → серия/копия · Ctrl+D вниз · ПКМ — меню · ▾ фильтры · Ctrl+S сохранить
			</span>
			<span class="k-grid__grow" />
			<span v-if="stats && stats.cells > 1" class="k-grid__stats">
				<span>Ячеек: <b>{{ stats.cells }}</b></span>
				<template v-if="stats.sum !== undefined">
					<span>Сумма: <b>{{ stats.sum }}</b></span>
					<span>Среднее: <b>{{ stats.avg }}</b></span>
				</template>
			</span>
		</div>
	</div>
</template>

<style scoped>
.k-grid {
	display: flex;
	flex-direction: column;
	background: var(--color-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-xl);
	box-shadow: var(--shadow-card);
	overflow: hidden;
	outline: none;
}
.k-grid__bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-sm);
	flex-wrap: wrap;
	padding: var(--gap-sm) var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	background: var(--surface-2);
}
.k-grid__tools,
.k-grid__save {
	display: flex;
	align-items: center;
	gap: var(--gap-xs);
	flex-wrap: wrap;
}
.k-grid__fchip {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: var(--control-h-sm);
	padding: 0 10px;
	border-radius: var(--radius-max);
	border: 1px solid color-mix(in srgb, var(--color-brand) 40%, transparent);
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
}
.k-grid__dirty-info {
	font-size: var(--font-size-xs);
	color: var(--color-brand-text);
	font-weight: 600;
	margin-right: var(--gap-xs);
}
.k-grid__fx {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 4px var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	background: var(--color-raised-bg);
}
.k-grid__addr {
	min-width: 56px;
	text-align: center;
	font-family: var(--font-mono);
	font-size: var(--font-size-xs);
	font-weight: 700;
	color: var(--color-contrast);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-xs);
	padding: 2px 6px;
}
.k-grid__fx-ic {
	font-family: Georgia, serif;
	font-style: italic;
	font-weight: 700;
	font-size: var(--font-size-sm);
	color: var(--color-secondary);
	user-select: none;
}
.k-grid__fx-in {
	flex: 1;
	min-width: 0;
	height: 26px;
	padding: 0 8px;
	border: 1px solid transparent;
	border-radius: var(--radius-xs);
	background: transparent;
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-sm);
}
.k-grid__fx-in:focus {
	outline: none;
	background: var(--color-bg);
	border-color: var(--color-brand);
}
.k-grid__fx-in:disabled {
	opacity: 0.55;
}
.k-grid__find {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	flex-wrap: wrap;
	padding: var(--gap-xs) var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	background: color-mix(in srgb, var(--color-brand) 6%, var(--color-bg));
}
.k-grid__chk {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	cursor: pointer;
	user-select: none;
}
.k-grid__keyboard {
	position: absolute;
	width: 1px;
	height: 1px;
	opacity: 0;
	pointer-events: none;
}
.k-grid__paste {
	display: flex;
	align-items: end;
	flex-wrap: wrap;
	gap: var(--gap-sm);
	padding: var(--gap-sm);
	background: var(--surface-2);
}
.k-grid__paste label {
	flex: 1 1 240px;
	font-size: var(--font-size-sm);
}
.k-grid__paste textarea {
	display: block;
	width: 100%;
	margin-top: var(--gap-xs);
	padding: var(--gap-xs);
	border: 1px solid var(--color-gray);
	border-radius: var(--radius-sm);
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
}
.k-grid__scroll {
	overflow: auto;
	max-height: 66vh;
	position: relative;
	scrollbar-width: auto;
	scrollbar-color: var(--color-gray) var(--surface-2);
}
.k-grid__scroll::-webkit-scrollbar {
	width: 14px;
	height: 14px;
}
.k-grid__scroll::-webkit-scrollbar-track {
	background: var(--surface-2);
}
.k-grid__scroll::-webkit-scrollbar-thumb {
	background: var(--color-gray);
	border: 2px solid var(--surface-2);
	border-radius: 8px;
}
.k-grid.is-embedded .k-grid__scroll {
	max-height: 36vh;
}
.k-grid__tbl {
	width: 100%;
	border-collapse: collapse;
	table-layout: fixed;
	font-size: var(--font-size-sm);
	user-select: none;
}
.k-grid__tbl th {
	position: sticky;
	top: 0;
	z-index: 3;
	background: var(--surface-2);
	color: var(--color-secondary);
	font-size: var(--font-size-xs);
	font-weight: 700;
	text-align: left;
	padding: 0;
	border-right: 1px solid var(--color-divider);
	border-bottom: 1px solid var(--color-divider);
	cursor: pointer;
	white-space: nowrap;
}
.k-grid__th-in {
	display: flex;
	align-items: center;
	gap: 4px;
	padding: 6px 6px 6px 8px;
}
.k-grid__col-let {
	font-family: var(--font-mono);
	font-size: 0.68rem;
	opacity: 0.55;
}
.k-grid__col-lbl {
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
}
.k-grid__fbtn {
	display: inline-grid;
	place-items: center;
	width: 20px;
	height: 20px;
	border: none;
	border-radius: var(--radius-xs);
	background: transparent;
	color: var(--color-secondary);
	cursor: pointer;
	flex-shrink: 0;
}
.k-grid__fbtn:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.k-grid__fbtn.on {
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
}
.k-grid__resizer {
	position: absolute;
	top: 0;
	right: -3px;
	bottom: 0;
	width: 6px;
	cursor: col-resize;
	z-index: 5;
}
.k-grid__resizer:hover {
	background: color-mix(in srgb, var(--color-brand) 45%, transparent);
}
.k-grid__corner {
	position: sticky;
	left: 0;
	z-index: 4 !important;
	width: 44px;
	min-width: 44px !important;
	text-align: center !important;
	padding: 6px !important;
}
.k-grid__rn {
	position: sticky;
	left: 0;
	z-index: 2;
	width: 44px;
	text-align: center;
	font-size: var(--font-size-xs);
	font-variant-numeric: tabular-nums;
	color: var(--color-secondary);
	background: var(--surface-2);
	border-right: 1px solid var(--color-divider);
	border-bottom: 1px solid var(--color-divider);
	cursor: pointer;
}
.k-grid__rn:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.k-grid__new-ic {
	color: var(--color-green);
	font-weight: 800;
}
.k-grid__err-ic {
	color: var(--color-red);
}
.k-grid__cell {
	position: relative;
	height: 32px;
	padding: 0;
	border-right: 1px solid var(--color-divider);
	border-bottom: 1px solid var(--color-divider);
	background: var(--color-raised-bg);
	color: var(--color-contrast);
	cursor: cell;
	vertical-align: middle;
}
.k-grid__cell.is-ro {
	color: var(--color-secondary);
	background: color-mix(in srgb, var(--color-bg) 55%, var(--color-raised-bg));
	cursor: default;
}
.k-grid__cell.is-num .k-grid__val {
	text-align: right;
	font-variant-numeric: tabular-nums;
}
.k-grid__cell.is-dirty {
	background: color-mix(in srgb, var(--color-orange) 12%, var(--color-raised-bg));
}
.k-grid__cell.is-sel {
	background: color-mix(in srgb, var(--color-brand) 11%, var(--color-raised-bg));
}
.k-grid__cell.is-sel.is-act {
	background: var(--color-raised-bg);
}
.k-grid__cell.is-sel-t {
	border-top: 2px solid var(--color-brand);
}
.k-grid__cell.is-sel-b {
	border-bottom: 2px solid var(--color-brand);
}
.k-grid__cell.is-sel-l {
	border-left: 2px solid var(--color-brand);
}
.k-grid__cell.is-sel-r {
	border-right: 2px solid var(--color-brand);
}
.k-grid__cell.is-copy {
	outline: 1.5px dashed var(--color-brand);
	outline-offset: -2px;
}
.k-grid__cell.is-fill {
	outline: 1.5px dashed var(--color-brand);
	outline-offset: -1px;
	background: color-mix(in srgb, var(--color-brand) 9%, var(--color-raised-bg));
}
.k-grid__cell.is-act {
	box-shadow: inset 0 0 0 2px var(--color-brand);
	z-index: 1;
}
.k-grid__tbl th.is-col-sel {
	background: color-mix(in srgb, var(--color-brand) 14%, var(--surface-2));
	color: var(--color-brand-text);
	border-bottom-color: var(--color-brand);
}
.k-grid__rn.is-row-sel {
	background: color-mix(in srgb, var(--color-brand) 14%, var(--surface-2));
	color: var(--color-brand-text);
	font-weight: 700;
	border-right-color: var(--color-brand);
}
.k-grid__afopt {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 2px;
	border-radius: var(--radius-md);
	background: var(--color-bg);
	border: 1px solid color-mix(in srgb, var(--color-brand) 40%, var(--color-divider));
}
.k-grid__afopt button {
	height: 22px;
	padding: 0 8px;
	border: none;
	border-radius: var(--radius-xs);
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 600;
	cursor: pointer;
}
.k-grid__afopt button.on {
	background: var(--color-brand);
	color: var(--color-accent-contrast);
}
tr.is-spare .k-grid__rn {
	opacity: 0.45;
}
tr.is-spare .k-grid__cell {
	background: color-mix(in srgb, var(--color-bg) 35%, var(--color-raised-bg));
}
tr.is-new .k-grid__rn {
	box-shadow: inset 3px 0 0 var(--color-green);
}
tr.is-del td {
	text-decoration: line-through;
	opacity: 0.55;
	background: color-mix(in srgb, var(--color-red) 10%, var(--color-raised-bg)) !important;
}
tr.is-err td.k-grid__rn {
	background: color-mix(in srgb, var(--color-red) 16%, var(--surface-2)) !important;
	box-shadow: inset 3px 0 0 var(--color-red);
}
tr.is-err td {
	background: color-mix(in srgb, var(--color-red) 4%, var(--color-raised-bg));
}
.k-grid__val {
	padding: 4px 8px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	line-height: 22px;
}
.k-grid__ed {
	width: 100%;
	height: 100%;
	padding: 0 7px;
	border: none;
	outline: none;
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-sm);
	box-sizing: border-box;
}
.k-grid__handle {
	position: absolute;
	right: -4px;
	bottom: -4px;
	width: 9px;
	height: 9px;
	background: var(--color-brand);
	border: 1.5px solid var(--color-raised-bg);
	border-radius: 1px;
	cursor: crosshair;
	z-index: 4;
}
.k-grid__ftip {
	position: absolute;
	right: 4px;
	bottom: -24px;
	z-index: 10;
	padding: 2px 7px;
	border-radius: var(--radius-xs);
	background: var(--color-brand);
	color: var(--color-accent-contrast);
	font-size: var(--font-size-xs);
	font-weight: 700;
	white-space: nowrap;
	box-shadow: var(--shadow-floating);
	pointer-events: none;
}
.k-grid__ms-wrap {
	position: relative;
}
.k-grid__ms-pop {
	position: absolute;
	left: 0;
	top: 100%;
	z-index: 20;
	min-width: 210px;
	max-height: 240px;
	overflow: auto;
	padding: var(--gap-sm);
	background: var(--color-super-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-lg);
	box-shadow: var(--shadow-floating);
	display: grid;
	gap: 4px;
}
.k-grid__ms-opt {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: var(--font-size-sm);
	cursor: pointer;
	padding: 2px 4px;
	border-radius: var(--radius-sm);
}
.k-grid__ms-opt:hover {
	background: var(--color-button-bg);
}
.k-grid__ms-foot {
	display: flex;
	justify-content: flex-end;
	padding-top: 6px;
	margin-top: 4px;
	border-top: 1px solid var(--color-divider);
}
.k-grid__fpop {
	position: fixed;
	z-index: var(--z-popover);
	width: 256px;
	padding: 10px;
	background: var(--color-super-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-lg);
	box-shadow: 0 14px 36px rgba(0, 0, 0, 0.25), var(--shadow-floating);
	display: grid;
	gap: 8px;
}
.k-grid__fsort {
	display: grid;
	gap: 2px;
	padding-bottom: 6px;
	border-bottom: 1px solid var(--color-divider);
}
.k-grid__fsort button {
	display: flex;
	align-items: center;
	gap: 6px;
	padding: 5px 8px;
	border: none;
	border-radius: var(--radius-sm);
	background: transparent;
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-xs);
	cursor: pointer;
	text-align: left;
}
.k-grid__fsort button:hover,
.k-grid__fsort button.on {
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
}
.k-grid__fsearch {
	height: 30px;
	padding: 0 8px;
	border-radius: var(--radius-sm);
	border: 1px solid var(--color-button-border);
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-xs);
}
.k-grid__fsearch:focus {
	outline: none;
	border-color: var(--color-brand);
}
.k-grid__fquick {
	display: flex;
	gap: 8px;
	font-size: var(--font-size-xs);
}
.k-grid__fquick button {
	border: none;
	background: transparent;
	color: var(--color-brand-text);
	font: inherit;
	font-weight: 600;
	cursor: pointer;
	padding: 0;
}
.k-grid__flist {
	max-height: 180px;
	overflow: auto;
	display: grid;
	gap: 2px;
}
.k-grid__fopt {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 3px 4px;
	border-radius: var(--radius-xs);
	font-size: var(--font-size-xs);
	color: var(--color-contrast);
	cursor: pointer;
}
.k-grid__fopt:hover {
	background: var(--color-button-bg);
}
.k-grid__fopt-lbl {
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.k-grid__fopt-cnt {
	color: var(--color-secondary);
	font-variant-numeric: tabular-nums;
}
.k-grid__ffoot {
	display: flex;
	align-items: center;
	gap: 6px;
	padding-top: 6px;
	border-top: 1px solid var(--color-divider);
}
.k-grid__ctx {
	position: fixed;
	z-index: var(--z-popover);
	min-width: 215px;
	padding: 6px;
	background: var(--color-super-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-lg);
	box-shadow: 0 14px 36px rgba(0, 0, 0, 0.25), var(--shadow-floating);
	display: grid;
	gap: 2px;
}
.k-grid__ctx button {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 10px;
	border: none;
	border-radius: var(--radius-sm);
	background: transparent;
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-xs);
	cursor: pointer;
	text-align: left;
}
.k-grid__ctx button:hover:not(:disabled) {
	background: var(--color-button-bg);
}
.k-grid__ctx button:disabled {
	opacity: 0.4;
	cursor: default;
}
.k-grid__ctx button.danger {
	color: var(--color-red);
}
.k-grid__ctx button.danger:hover {
	background: var(--color-red-bg);
}
.k-grid__ctx kbd {
	margin-left: auto;
	font-family: var(--font-mono);
	font-size: 0.68rem;
	color: var(--color-secondary);
}
.k-grid__ctx-sep {
	height: 1px;
	background: var(--color-divider);
	margin: 3px 4px;
}
.k-grid__errbar {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 7px 12px;
	background: color-mix(in srgb, var(--color-red) 10%, var(--color-raised-bg));
	border-bottom: 1px solid color-mix(in srgb, var(--color-red) 35%, var(--color-divider));
	font-size: var(--font-size-xs);
	color: var(--color-contrast);
}
.k-grid__errbar-text {
	flex: 1;
	min-width: 0;
	line-height: 1.35;
}
.k-grid__errbar-cnt {
	color: var(--color-secondary);
}
.k-grid__errbar-x {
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
.k-grid__errbar-x:hover {
	background: color-mix(in srgb, var(--color-red) 14%, transparent);
	color: var(--color-red);
}
.k-grid__cell.is-cell-err {
	background: color-mix(in srgb, var(--color-red) 14%, transparent) !important;
	box-shadow: inset 0 0 0 1.5px var(--color-red);
}
.k-grid__errors {
	display: grid;
	gap: 4px;
	padding: var(--gap-sm) var(--gap-md);
	border-top: 1px solid var(--color-divider);
	background: color-mix(in srgb, var(--color-red) 10%, var(--color-bg));
	color: var(--color-red);
	font-size: var(--font-size-xs);
}
.k-grid__err-line {
	display: flex;
	align-items: center;
	gap: 6px;
}
.k-grid__foot {
	display: flex;
	align-items: center;
	gap: var(--gap-md);
	flex-wrap: wrap;
	padding: 6px var(--gap-md);
	border-top: 1px solid var(--color-divider);
	background: var(--surface-2);
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
}
.k-grid__grow {
	flex: 1;
}
.k-grid__stats {
	display: flex;
	align-items: center;
	gap: var(--gap-md);
	font-variant-numeric: tabular-nums;
}
.k-grid__stats b {
	color: var(--color-contrast);
}
</style>

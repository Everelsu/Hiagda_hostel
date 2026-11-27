<script setup>
import { ref, computed, watch, nextTick, onUnmounted } from "vue"
import Icon from "@/components/Icon.vue"
import EmptyState from "./EmptyState.vue"
import Modal from "@/components/Modal.vue"
import Input from "./Input.vue"
import Button from "./Button.vue"

const props = defineProps({
	columns: { type: Array, default: () => [] },
	rows: { type: Array, default: () => [] },
	rowKey: { type: String, default: "id" },
	loading: { type: Boolean, default: false },
	emptyTitle: { type: String, default: "Ничего не найдено" },
	emptyText: { type: String, default: "" },
	emptyIcon: { type: String, default: "info" },
	// Постраничный вывод: сотни строк не рендерим разом. 0 — без страниц.
	pageSize: { type: Number, default: 0 },
	// Чекбоксы с выделением по зажатию (drag-paint) и Shift+клик
	selectable: { type: Boolean, default: false },
})
defineEmits(["row-click"])

const selected = defineModel("selected", { type: Array, default: () => [] })
const sortKey = defineModel("sortKey", { type: String, default: "" })
const sortDir = defineModel("sortDir", { type: Number, default: 1 })

const selectedSet = computed(() => new Set(selected.value))
const allPageSelected = computed(() => visible.value.length > 0 && visible.value.every((r) => selectedSet.value.has(r[props.rowKey])))

let paintVal = null
let lastKey = null
function setKeySel(key, on) {
	const has = selectedSet.value.has(key)
	if (has === on) return
	if (on) selected.value = [...selected.value, key]
	else selected.value = selected.value.filter((k) => k !== key)
}
function onChkDown(key, e) {
	e.preventDefault()
	e.stopPropagation()
	if (e.shiftKey && lastKey != null) {
		const list = sorted.value
		const a = list.findIndex((r) => r[props.rowKey] === lastKey)
		const b = list.findIndex((r) => r[props.rowKey] === key)
		if (a >= 0 && b >= 0) {
			const [from, to] = a < b ? [a, b] : [b, a]
			const next = new Set(selected.value)
			for (let i = from; i <= to; i++) next.add(list[i][props.rowKey])
			selected.value = [...next]
			lastKey = key
			return
		}
	}
	paintVal = !selectedSet.value.has(key)
	setKeySel(key, paintVal)
	lastKey = key
	document.addEventListener("pointerup", stopPaint, { once: true })
}
function onChkEnter(key) {
	if (paintVal === null) return
	setKeySel(key, paintVal)
	lastKey = key
}
function stopPaint() {
	paintVal = null
}
function togglePageSel() {
	const keys = visible.value.map((r) => r[props.rowKey])
	if (allPageSelected.value) {
		const drop = new Set(keys)
		selected.value = selected.value.filter((k) => !drop.has(k))
	} else {
		selected.value = [...new Set([...selected.value, ...keys])]
	}
}
onUnmounted(() => document.removeEventListener("pointerup", stopPaint))

function toggleSort(col) {
	if (!col.sortable) return
	if (sortKey.value === col.key) sortDir.value *= -1
	else {
		sortKey.value = col.key
		sortDir.value = 1
	}
}

const page = ref(0)
const curPageSize = ref(props.pageSize)
watch(() => props.pageSize, (v) => (curPageSize.value = v))
const jumpOpen = ref(false)
const jumpTo = ref(1)
const jumpInput = ref(null)
async function openJump() {
	jumpTo.value = page.value + 1
	jumpOpen.value = true
	await nextTick()
	jumpInput.value?.focus()
	jumpInput.value?.select()
}
function jump() {
	const n = Number(jumpTo.value)
	if (!Number.isInteger(n) || n < 1 || n > pages.value) return jumpInput.value?.focus()
	page.value = n - 1
	jumpOpen.value = false
}
const pages = computed(() => (curPageSize.value ? Math.max(1, Math.ceil(sorted.value.length / curPageSize.value)) : 1))
const visible = computed(() => (curPageSize.value ? sorted.value.slice(page.value * curPageSize.value, (page.value + 1) * curPageSize.value) : sorted.value))
// Новый фильтр, поиск, сортировка или размер страницы — снова с первой страницы
watch([() => props.rows, sortKey, sortDir, curPageSize], () => (page.value = 0))
const pageNums = computed(() => {
	const n = pages.value
	const c = page.value
	const set = new Set([0, n - 1, c - 1, c, c + 1].filter((i) => i >= 0 && i < n))
	const out = []
	let prev = -1
	for (const i of [...set].sort((a, b) => a - b)) {
		if (i - prev > 1) out.push("…" + i)
		out.push(i)
		prev = i
	}
	return out
})

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })
function compareVal(av, bv) {
	if (av == null || av === "") return bv == null || bv === "" ? 0 : 1
	if (bv == null || bv === "") return -1
	if (typeof av === "number" && typeof bv === "number") return av - bv
	return collator.compare(String(av), String(bv))
}

const sorted = computed(() => {
	if (!sortKey.value) return props.rows
	const k = sortKey.value
	const d = sortDir.value
	const col = props.columns.find((c) => c.key === k)
	return [...props.rows].sort((a, b) => {
		if (col?.sortBy) return col.sortBy(a, b) * d
		const av = a[k]
		const bv = b[k]
		if ((av == null || av === "") && (bv == null || bv === "")) return 0
		if (av == null || av === "") return 1
		if (bv == null || bv === "") return -1
		return compareVal(av, bv) * d
	})
})
const wrapEl = ref(null)
function onWheel(e) {
	if (e.shiftKey && wrapEl.value && wrapEl.value.scrollWidth > wrapEl.value.clientWidth) {
		e.preventDefault()
		wrapEl.value.scrollLeft += e.deltaY
	}
}
</script>

<template>
	<div ref="wrapEl" class="k-table-wrap" @wheel="onWheel">
		<div v-if="pageSize && sorted.length > 25" class="k-pager k-pager--top">
			<button type="button" class="k-pager__info k-pager__info--btn" title="Перейти к нужной странице" @click="openJump">
				{{ page * curPageSize + 1 }}–{{ Math.min((page + 1) * curPageSize, sorted.length) }} из {{ sorted.length }}
			</button>
			<div class="k-pager__sizes" role="group" aria-label="Строк на странице">
				<button v-for="n in [25, 50, 100]" :key="'t' + n" type="button" class="k-pager__sz" :class="{ on: curPageSize === n }" :title="`Показывать по ${n}`" @click="curPageSize = n">{{ n }}</button>
			</div>
			<span class="k-pager__grow" />
			<template v-if="pages > 1">
				<button type="button" class="k-pager__btn" :disabled="page === 0" aria-label="Назад" @click="page--"><Icon name="chevron-left" /></button>
				<template v-for="p in pageNums" :key="'t' + p">
					<button v-if="typeof p === 'string'" type="button" class="k-pager__btn" aria-label="Перейти к странице" aria-haspopup="dialog" @click="openJump">…</button>
					<button v-else type="button" class="k-pager__btn" :class="{ on: p === page }" :aria-current="p === page ? 'page' : undefined" @click="page = p">{{ p + 1 }}</button>
				</template>
				<button type="button" class="k-pager__btn" :disabled="page >= pages - 1" aria-label="Вперёд" @click="page++"><Icon name="chevron-right" /></button>
			</template>
		</div>
		<table class="k-table">
			<thead>
				<tr>
					<th v-if="selectable" class="k-table__sel-col">
						<div class="k-chk-hit" :title="allPageSelected ? 'Снять выделение на странице' : 'Выделить страницу'" @click.stop="togglePageSel">
							<span class="k-chk" :class="{ on: allPageSelected }">
								<Icon v-if="allPageSelected" name="check" size="0.8rem" />
							</span>
						</div>
					</th>
					<th
						v-for="c in columns"
						:key="c.key"
						:style="{ textAlign: c.align || 'left', width: c.width }"
						:class="{ sortable: c.sortable }"
						@click="toggleSort(c)"
					>
						<span class="k-th">
							{{ c.label }}
							<Icon
								v-if="c.sortable"
								:name="sortKey === c.key && sortDir < 0 ? 'chevron-down' : 'chevron-up'"
								size="0.85em"
								class="k-th__sort"
								:class="{ active: sortKey === c.key }"
							/>
						</span>
					</th>
					<th v-if="$slots.actions" class="k-table__actions-col" />
				</tr>
			</thead>
			<tbody v-if="loading">
				<tr v-for="n in 6" :key="n" class="k-table__skelrow">
					<td v-if="selectable"><span class="k-table__skel" /></td>
					<td v-for="c in columns" :key="c.key"><span class="k-table__skel" /></td>
					<td v-if="$slots.actions"><span class="k-table__skel" /></td>
				</tr>
			</tbody>
			<tbody v-else>
				<tr
					v-for="row in visible"
					:key="row[rowKey]"
					:class="{ 'is-checked': selectable && selectedSet.has(row[rowKey]) }"
					tabindex="0"
					@click="$emit('row-click', row)"
					@keydown.enter.self="$emit('row-click', row)"
				>
					<td v-if="selectable" class="k-table__sel-cell" @click.stop>
						<div
							class="k-chk-hit"
							title="Зажмите и проведите, чтобы выделить несколько (или Shift+клик)"
							@pointerdown="onChkDown(row[rowKey], $event)"
							@pointerenter="onChkEnter(row[rowKey])"
						>
							<span class="k-chk" :class="{ on: selectedSet.has(row[rowKey]) }">
								<Icon v-if="selectedSet.has(row[rowKey])" name="check" size="0.8rem" />
							</span>
						</div>
					</td>
					<td v-for="c in columns" :key="c.key" :style="{ textAlign: c.align || 'left' }">
						<slot :name="'cell-' + c.key" :row="row" :value="row[c.key]">{{ row[c.key] }}</slot>
					</td>
					<td v-if="$slots.actions" class="k-table__actions" @click.stop>
						<slot name="actions" :row="row" />
					</td>
				</tr>
			</tbody>
		</table>
		<EmptyState v-if="!loading && !sorted.length" :icon="emptyIcon" :title="emptyTitle" :text="emptyText" />
		<div v-if="pageSize && pages > 1" class="k-pager">
			<button type="button" class="k-pager__info k-pager__info--btn" title="Перейти к нужной странице" @click="openJump">
				{{ page * curPageSize + 1 }}–{{ Math.min((page + 1) * curPageSize, sorted.length) }} из {{ sorted.length }}
			</button>
			<div class="k-pager__sizes" role="group" aria-label="Строк на странице">
				<button v-for="n in [25, 50, 100]" :key="'b' + n" type="button" class="k-pager__sz" :class="{ on: curPageSize === n }" :title="`Показывать по ${n}`" @click="curPageSize = n">{{ n }}</button>
			</div>
			<span class="k-pager__grow" />
			<button type="button" class="k-pager__btn" :disabled="page === 0" aria-label="Назад" @click="page--"><Icon name="chevron-left" /></button>
			<template v-for="p in pageNums" :key="p">
				<button v-if="typeof p === 'string'" type="button" class="k-pager__btn" aria-label="Перейти к странице" aria-haspopup="dialog" @click="openJump">…</button>
				<button v-else type="button" class="k-pager__btn" :class="{ on: p === page }" :aria-current="p === page ? 'page' : undefined" @click="page = p">{{ p + 1 }}</button>
			</template>
			<button type="button" class="k-pager__btn" :disabled="page >= pages - 1" aria-label="Вперёд" @click="page++"><Icon name="chevron-right" /></button>
		</div>
		<Teleport to="body">
			<Modal v-if="jumpOpen" title="Перейти к странице" role="dialog" aria-modal="true" aria-label="Перейти к странице" @close="jumpOpen = false">
				<form @submit.prevent="jump">
					<label class="k-pager__field"><span>Номер страницы от 1 до {{ pages }}</span><Input ref="jumpInput" v-model="jumpTo" type="number" min="1" :max="pages" step="1" required /></label>
					<div class="k-pager__jump-actions"><Button variant="ghost" @click="jumpOpen = false">Отмена</Button><Button type="submit" variant="primary">Перейти</Button></div>
				</form>
			</Modal>
		</Teleport>
	</div>
</template>

<style scoped>
.k-table-wrap {
	background: var(--color-raised-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-xl);
	box-shadow: var(--shadow-card);
	overflow-x: auto;
}
.k-table {
	width: 100%;
	border-collapse: collapse;
	font-size: var(--font-size-sm);
}
.k-table th {
	position: sticky;
	top: 0;
	background: var(--surface-2);
	color: var(--color-secondary);
	font-size: var(--font-size-xs);
	text-transform: uppercase;
	letter-spacing: 0.03em;
	font-weight: var(--font-weight-bold);
	padding: var(--gap-sm) var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	white-space: nowrap;
	z-index: 1;
}
.k-table th.sortable {
	cursor: pointer;
	user-select: none;
}
.k-table th.sortable:hover {
	color: var(--color-contrast);
}
.k-th {
	display: inline-flex;
	align-items: center;
	gap: 4px;
}
.k-th__sort {
	opacity: 0.22;
	transition: opacity var(--speed-fast);
}
.k-table th.sortable:hover .k-th__sort {
	opacity: 0.6;
}
.k-th__sort.active {
	opacity: 1;
	color: var(--color-brand-text);
}
.k-table td {
	padding: var(--gap-sm) var(--gap-md);
	border-bottom: 1px solid var(--color-divider);
	color: var(--color-base);
	vertical-align: middle;
}
.k-table tbody tr:last-child td {
	border-bottom: none;
}
.k-table tbody tr:hover td,
.k-table tbody tr:focus-visible td {
	background: var(--color-bg);
}
.k-table tbody tr:focus-visible {
	outline: 2px solid var(--color-brand);
	outline-offset: -2px;
}
.k-table__actions {
	text-align: right;
	white-space: nowrap;
}
.k-table__actions-col {
	width: 1%;
}
.k-table__sel-col,
.k-table__sel-cell {
	width: 40px;
	padding: 0 6px !important;
	text-align: center;
}
.k-table tbody tr.is-checked td {
	background: color-mix(in srgb, var(--color-brand) 7%, var(--color-raised-bg));
}
.k-chk-hit {
	display: inline-grid;
	place-items: center;
	width: 30px;
	height: 30px;
	cursor: pointer;
	user-select: none;
	touch-action: none;
}
.k-chk {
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
.k-chk-hit:hover .k-chk {
	border-color: var(--color-brand);
}
.k-chk.on {
	background: var(--color-brand);
	border-color: var(--color-brand);
}
.k-chk-hit:active .k-chk {
	transform: scale(0.9);
}
.k-table__skel {
	display: block;
	height: 0.9rem;
	border-radius: var(--radius-sm);
	background: var(--color-button-bg);
	animation: k-shimmer 1.4s ease infinite;
	background: linear-gradient(90deg, var(--color-button-bg) 25%, var(--color-divider) 37%, var(--color-button-bg) 63%);
	background-size: 400% 100%;
}
.k-pager {
	display: flex;
	align-items: center;
	gap: 4px;
	padding: var(--gap-sm) var(--gap-md);
	border-top: 1px solid var(--color-divider);
	font-size: var(--font-size-sm);
	position: sticky;
	left: 0;
}
.k-pager--top {
	border-top: none;
	border-bottom: 1px solid var(--color-divider);
	background: color-mix(in srgb, var(--surface-2) 55%, var(--color-raised-bg));
}
.k-pager__sizes {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	margin-left: 8px;
	padding: 2px;
	border-radius: var(--radius-sm);
	background: var(--color-button-bg);
	border: 1px solid var(--color-divider);
	flex-shrink: 0;
}
.k-pager__sz {
	height: 1.5rem;
	padding: 0 7px;
	border: none;
	border-radius: calc(var(--radius-sm) - 2px);
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: var(--font-weight-bold);
	font-variant-numeric: tabular-nums;
	cursor: pointer;
	transition: background 0.12s, color 0.12s;
}
.k-pager__sz:hover {
	color: var(--color-contrast);
}
.k-pager__sz.on {
	background: var(--color-raised-bg);
	color: var(--color-brand-text);
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.k-pager__info {
	color: var(--color-secondary);
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
	flex-shrink: 0;
}
.k-pager__info--btn {
	border: none;
	background: transparent;
	font: inherit;
	padding: 2px 6px;
	margin-left: -6px;
	border-radius: var(--radius-sm);
	cursor: pointer;
}
.k-pager__info--btn:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.k-pager__grow {
	flex: 1;
}
.k-pager__btn {
	min-width: 2rem;
	height: 2rem;
	padding: 0 6px;
	display: inline-grid;
	place-items: center;
	border: none;
	border-radius: var(--radius-sm);
	background: transparent;
	color: var(--color-base);
	font: inherit;
	font-variant-numeric: tabular-nums;
	cursor: pointer;
}
.k-pager__btn:hover:not(:disabled) {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.k-pager__btn.on {
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
	font-weight: var(--font-weight-bold);
}
.k-pager__btn:disabled {
	opacity: 0.35;
	cursor: default;
}
.k-pager__field { display: grid; gap: var(--gap-sm); }
.k-pager__jump-actions { display: flex; justify-content: flex-end; gap: var(--gap-sm); margin-top: var(--gap-lg); }
@keyframes k-shimmer {
	0% {
		background-position: 100% 50%;
	}
	100% {
		background-position: 0 50%;
	}
}
</style>

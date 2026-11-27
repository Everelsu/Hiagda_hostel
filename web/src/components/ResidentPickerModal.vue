<script setup>
/**
 * Выбор вахтовика из полного списка с фильтрами (Не живут / Все / Проживают,
 * организация, подразделение, быстрый алфавит) — когда комендант не помнит ФИО
 * или хочет посмотреть, кого ещё нужно заселить.
 */
import { ref, computed, watch, onMounted } from "vue"
import { api, post } from "@/api/client"
import { toast } from "@/toast"
import Modal from "@/components/Modal.vue"
import Icon from "@/components/Icon.vue"
import { Input, Select, Button, Avatar, Chip, SegmentedControl, EmptyState, Skeleton } from "@/ui"

const props = defineProps({
	residents: { type: Array, default: null },
	initialQuery: { type: String, default: "" },
})
const emit = defineEmits(["select", "created", "close"])

const list = ref(props.residents ? [...props.residents] : [])
const loading = ref(!props.residents)
const query = ref(props.initialQuery || "")
const stayFilter = ref("free") // free | all | living
const company = ref("")
const department = ref("")
const letter = ref("")
const limit = ref(60)
const creating = ref(false)

const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е")
const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })

onMounted(async () => {
	if (!props.residents) {
		try {
			list.value = await api("/residents")
		} finally {
			loading.value = false
		}
	}
	// Если все уже заселены (свободных 0), сразу показываем «Все», чтобы список не был пустым
	if (list.value.length > 0 && !list.value.some((r) => !r.stay_place)) {
		stayFilter.value = "all"
	}
})

watch([query, stayFilter, company, department, letter], () => {
	limit.value = 60
})

const freeCount = computed(() => list.value.filter((r) => !r.stay_place).length)
const livingCount = computed(() => list.value.length - freeCount.value)
const stayOptions = computed(() => [
	{ value: "free", label: "Не живут", count: freeCount.value },
	{ value: "all", label: "Все", count: list.value.length },
	{ value: "living", label: "Проживают", count: livingCount.value },
])

const companies = computed(() => [...new Set(list.value.map((r) => r.company).filter(Boolean))].sort((a, b) => collator.compare(a, b)))
const departments = computed(() => {
	const base = company.value ? list.value.filter((r) => r.company === company.value) : list.value
	return [...new Set(base.map((r) => r.department).filter(Boolean))].sort((a, b) => collator.compare(a, b))
})
watch(company, () => {
	if (department.value && !departments.value.includes(department.value)) department.value = ""
})

// Базовая фильтрация без учёта буквы — нужна, чтобы подсветить доступные буквы алфавита
const baseFiltered = computed(() => {
	const q = norm(query.value.trim())
	return list.value.filter((r) => {
		if (stayFilter.value === "free" && r.stay_place) return false
		if (stayFilter.value === "living" && !r.stay_place) return false
		if (company.value && r.company !== company.value) return false
		if (department.value && r.department !== department.value) return false
		if (!q) return true
		return [r.full_name, r.tab_number, r.company, r.department, r.position].filter(Boolean).some((v) => norm(v).includes(q))
	})
})

const availableLetters = computed(() => {
	const set = new Set()
	for (const r of baseFiltered.value) {
		const ch = String(r.full_name || "").trim().charAt(0).toUpperCase().replace("Ё", "Е")
		if (ch) set.add(ch)
	}
	return [...set].sort((a, b) => collator.compare(a, b))
})
watch(availableLetters, (ls) => {
	if (letter.value && !ls.includes(letter.value)) letter.value = ""
})

const filtered = computed(() => {
	if (!letter.value) return baseFiltered.value
	return baseFiltered.value.filter((r) => String(r.full_name || "").trim().charAt(0).toUpperCase().replace("Ё", "Е") === letter.value)
})

const visible = computed(() => filtered.value.slice(0, limit.value))
const hasFilters = computed(() => !!(query.value.trim() || company.value || department.value || letter.value))

function resetFilters() {
	query.value = ""
	company.value = ""
	department.value = ""
	letter.value = ""
}

const canCreate = computed(() => {
	const q = query.value.trim()
	return q.length >= 2 && !list.value.some((r) => norm(r.full_name.trim()) === norm(q))
})

async function createAndPick() {
	const full_name = query.value.trim()
	if (!full_name) return
	creating.value = true
	try {
		const res = await post("/residents", { full_name })
		const created = { id: res.id, full_name, company: company.value || null, department: department.value || null }
		emit("created", created)
		emit("select", created)
		toast.success("Профиль создан")
	} catch (e) {
		toast.error(e.message)
	} finally {
		creating.value = false
	}
}

const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) : "")
</script>

<template>
	<Modal title="Выбрать вахтовика" wide @close="emit('close')">
		<div class="rp-top">
			<div class="rp-row">
				<Input v-model="query" clearable placeholder="Поиск по ФИО, таб. №, организации, должности…" class="rp-search" />
				<SegmentedControl v-model="stayFilter" :options="stayOptions" />
			</div>
			<div class="rp-row">
				<Select v-if="companies.length > 1" v-model="company" style="width: auto" title="Организация">
					<option value="">Все организации</option>
					<option v-for="c in companies" :key="c" :value="c">{{ c }}</option>
				</Select>
				<Select v-if="departments.length > 1" v-model="department" style="width: auto" title="Подразделение">
					<option value="">Все подразделения</option>
					<option v-for="d in departments" :key="d" :value="d">{{ d }}</option>
				</Select>
				<Button v-if="hasFilters" size="sm" variant="ghost" icon="x" @click="resetFilters">Сбросить</Button>
				<span class="rp-count muted">Найдено: <b class="contrast">{{ filtered.length }}</b></span>
			</div>
			<div v-if="availableLetters.length > 4" class="rp-alpha" role="group" aria-label="Фильтр по первой букве фамилии">
				<button type="button" class="rp-let" :class="{ on: !letter }" @click="letter = ''">Все</button>
				<button
					v-for="ch in availableLetters"
					:key="ch"
					type="button"
					class="rp-let"
					:class="{ on: letter === ch }"
					@click="letter = letter === ch ? '' : ch"
				>
					{{ ch }}
				</button>
			</div>
		</div>

		<Skeleton v-if="loading" variant="card" :count="3" />
		<div v-else-if="!filtered.length" class="rp-empty">
			<EmptyState icon="users" title="Никого не найдено" :text="stayFilter === 'free' && list.length ? 'Среди тех, кто сейчас не живёт, совпадений нет. Попробуйте переключиться на «Все».' : 'Попробуйте изменить поиск или фильтры.'">
				<div class="rp-empty-acts">
					<Button v-if="stayFilter !== 'all'" size="sm" @click="stayFilter = 'all'">Показать всех ({{ list.length }})</Button>
					<Button v-if="canCreate" size="sm" variant="primary" icon="plus" :loading="creating" @click="createAndPick">Создать «{{ query.trim() }}»</Button>
				</div>
			</EmptyState>
		</div>
		<div v-else class="rp-list">
			<button v-for="r in visible" :key="r.id" type="button" class="rp-item" @click="emit('select', r)">
				<Avatar :src="r.photo" :name="r.full_name" size="2.25rem" />
				<div class="rp-info">
					<div class="rp-name-row">
						<span class="rp-name">{{ r.full_name }}</span>
						<span v-if="r.tab_number" class="rp-tab">{{ r.tab_number }}</span>
					</div>
					<div class="rp-sub">
						{{ [r.position, r.department, r.company].filter(Boolean).join(" · ") || "Без организации" }}
					</div>
				</div>
				<div class="rp-right">
					<div v-if="r.stay_place" class="rp-stay">
						<Chip color="var(--color-orange)" dot>{{ r.stay_place }}</Chip>
						<span v-if="r.stay_to" class="rp-stay-to">до {{ fmtDate(r.stay_to) }}</span>
					</div>
					<Chip v-else color="var(--color-green)" dot>не живёт</Chip>
				</div>
			</button>

			<button v-if="filtered.length > visible.length" type="button" class="rp-more" @click="limit += 80">
				Показать ещё {{ Math.min(80, filtered.length - visible.length) }} из {{ filtered.length - visible.length }} оставшихся
			</button>
			<button v-if="canCreate" type="button" class="rp-create" :disabled="creating" @click="createAndPick">
				<Icon name="plus" size="0.95rem" /> Создать новый профиль «{{ query.trim() }}»
			</button>
		</div>

		<template #foot>
			<span class="muted" style="font-size: var(--font-size-xs); margin-right: auto">Нажмите на человека, чтобы выбрать его для заселения</span>
			<Button variant="ghost" @click="emit('close')">Закрыть</Button>
		</template>
	</Modal>
</template>

<style scoped>
.rp-top {
	display: grid;
	gap: var(--gap-sm);
}
.rp-row {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	flex-wrap: wrap;
}
.rp-search {
	flex: 1;
	min-width: 14rem;
}
.rp-count {
	margin-left: auto;
	font-size: var(--font-size-xs);
	white-space: nowrap;
}
.rp-alpha {
	display: flex;
	flex-wrap: wrap;
	gap: 3px;
	padding: 4px;
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
}
.rp-let {
	min-width: 1.7rem;
	height: 1.65rem;
	padding: 0 5px;
	border: none;
	border-radius: var(--radius-sm);
	background: transparent;
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
	transition: background 0.12s, color 0.12s;
}
.rp-let:hover {
	background: var(--color-button-bg);
	color: var(--color-contrast);
}
.rp-let.on {
	background: var(--color-brand);
	color: #fff;
}
.rp-list {
	display: grid;
	gap: 4px;
	max-height: 52vh;
	overflow-y: auto;
	padding-right: 2px;
}
.rp-item {
	display: flex;
	align-items: center;
	gap: var(--gap-md);
	width: 100%;
	padding: 8px 12px;
	border: 1px solid var(--color-divider);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
	transition: border-color 0.12s, background 0.12s, transform 0.1s;
}
.rp-item:hover {
	border-color: var(--color-brand);
	background: color-mix(in srgb, var(--color-brand) 6%, var(--color-raised-bg));
}
.rp-item:active {
	transform: scale(0.99);
}
.rp-info {
	min-width: 0;
	flex: 1;
}
.rp-name-row {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.rp-name {
	font-weight: 700;
	color: var(--color-contrast);
	font-size: var(--font-size-sm);
}
.rp-tab {
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 11px;
	padding: 1px 6px;
	border-radius: var(--radius-sm);
	background: var(--color-button-bg);
	color: var(--color-secondary);
}
.rp-sub {
	margin-top: 2px;
	font-size: var(--font-size-xs);
	color: var(--color-secondary);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.rp-right {
	flex-shrink: 0;
	text-align: right;
}
.rp-stay {
	display: grid;
	justify-items: end;
	gap: 2px;
}
.rp-stay-to {
	font-size: 11px;
	color: var(--color-secondary);
}
.rp-more,
.rp-create {
	width: 100%;
	padding: 10px 12px;
	margin-top: 4px;
	border: 1px dashed var(--color-button-border);
	border-radius: var(--radius-md);
	background: transparent;
	color: var(--color-brand-text);
	font: inherit;
	font-size: var(--font-size-sm);
	font-weight: 700;
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
}
.rp-more:hover,
.rp-create:hover {
	background: var(--color-brand-highlight);
	border-color: var(--color-brand);
}
.rp-empty-acts {
	display: flex;
	gap: var(--gap-sm);
	justify-content: center;
	flex-wrap: wrap;
}
</style>

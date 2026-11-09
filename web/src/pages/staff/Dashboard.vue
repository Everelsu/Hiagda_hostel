<script setup>
import { ref, computed, onMounted, onUnmounted } from "vue"
import { api } from "@/api/client"
import { useAuthStore } from "@/stores/auth"
import { onRealtime } from "@/realtime"
import { Card, Skeleton, EmptyState, Button, IconButton, MeterBar } from "@/ui"
import Icon from "@/components/Icon.vue"

const auth = useAuthStore()
const d = ref(null)
const loading = ref(false)
const error = ref("")
const updated = ref("")
let timer, refreshTimer
async function load() {
	if (loading.value) return
	loading.value = true
	try {
		d.value = await api("/dashboard")
		updated.value = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
		error.value = ""
	} catch (e) { error.value = e.message }
	finally { loading.value = false }
}
const refresh = () => {
	clearTimeout(refreshTimer)
	if (document.visibilityState === "visible") refreshTimer = setTimeout(load, 500)
}
const stopRealtime = onRealtime((e) => {
	if (["rack:changed", "issues:changed"].includes(e.type)) refresh()
})
onMounted(() => {
	load()
	timer = setInterval(refresh, 60000)
	document.addEventListener("visibilitychange", refresh)
})
onUnmounted(() => {
	clearInterval(timer)
	clearTimeout(refreshTimer)
	document.removeEventListener("visibilitychange", refresh)
	stopRealtime()
})
const dateLine = computed(() => d.value ? new Date(`${d.value.date}T00:00:00`).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" }) : "")
const hotels = computed(() => [...(d.value?.hotels || [])].sort((a,b) => a.free-b.free || a.name.localeCompare(b.name,"ru")))
const moves = computed(() => d.value ? [
	{ key: "arrivals", title: "Ожидают заселения", count: d.value.totals.checkins, rows: d.value.arrivals, empty: "Все заезды на сегодня обработаны" },
	{ key: "departures", title: "Ожидают выселения", count: d.value.totals.checkouts, rows: d.value.departures, empty: "Все выезды на сегодня обработаны" },
] : [])
const attention = computed(() => {
	const a = d.value?.attention
	if (!a) return []
	return [
		{ key: "overdue", n: a.overdueCount, title: "Просроченные выезды", hint: "Выезд не отмечен, дата уже прошла", rows: a.overdue, to: "/app/history?attention=overdue" },
		{ key: "noshow", n: a.noshowCount, title: "Не отмечен заезд", hint: "Уточните, приехал ли сотрудник", rows: a.noshow, to: "/app/history?attention=noshow" },
		{ key: "issues", n: a.issuesNew, title: "Новые заявки на ремонт", hint: "Ожидают принятия в работу", to: "/app/issues" },
	].filter((x) => x.n > 0)
})
const rackLink = (r) => ({ path: "/app/rack", query: { hotel_id: r.hotel_id ?? r.id, from: d.value.date } })
const place = (r) => `${r.hotel_name} · № ${r.room_number} · ${r.bed_label}`
</script>

<template>
	<div class="dash">
		<header class="dash-head">
			<div><h1>Сегодня</h1><p class="muted date">{{ dateLine }}</p></div>
			<div class="actions">
				<span v-if="updated && !error" class="updated muted">Обновлено в {{ updated }}</span>
				<IconButton icon="rotate-cw" label="Обновить сводку" :disabled="loading" @click="load" />
				<Button v-if="d?.totals.beds" icon="search" to="/app/rack?tab=free">Найти место</Button>
				<Button v-if="d?.totals.beds" variant="primary" icon="calendar" to="/app/rack">Бронирование</Button>
			</div>
		</header>
		<Card v-if="error" class="error" role="alert">
			<b>Не удалось обновить сводку</b><p>{{ error }}<template v-if="updated">. Показаны данные на {{ updated }}.</template></p>
			<Button @click="load">Повторить</Button>
		</Card>
		<template v-if="!d && !error"><Skeleton variant="card" /><Skeleton variant="card" /></template>
		<Card v-if="d && !d.totals.beds">
			<EmptyState icon="building" title="Номерной фонд ещё не настроен" :text="auth.can('editor') ? 'Добавьте гостиницу и номера. Здесь появятся свободные места и задачи на сегодня.' : 'Администратор должен добавить гостиницу и номера.'">
				<Button v-if="auth.can('editor')" variant="primary" icon="plus" to="/app/hotels">{{ d.totals.hotels ? "Добавить номера" : "Добавить гостиницу" }}</Button>
			</EmptyState>
		</Card>
		<template v-else-if="d">
			<Card pad="md" class="summary">
				<div class="stat"><span>Доступно мест</span><b :class="{ danger: d.totals.free === 0 }">{{ d.totals.free }}</b><small>из {{ d.totals.beds }} всего</small></div>
				<div class="stat"><span>Занято по броням</span><b>{{ d.totals.occupied }}</b><small>{{ d.totals.load }}% номерного фонда</small></div>
				<div class="stat"><span>Ожидают заезда</span><b>{{ d.totals.checkins }}</b><small>сегодня</small></div>
				<div class="stat"><span>Ожидают выезда</span><b>{{ d.totals.checkouts }}</b><small>сегодня</small></div>
			</Card>
			<Card v-if="attention.length" pad="md" class="attention">
				<h2>Требует внимания</h2>
				<div class="attention-grid">
					<div v-for="a in attention" :key="a.key" class="attention-group">
						<router-link :to="a.to" class="attention-title"><b class="danger">{{ a.n }}</b><span>{{ a.title }}</span><Icon name="chevron-right" size="1rem" /></router-link>
						<p class="muted hint">{{ a.hint }}</p>
						<router-link v-for="r in a.rows?.slice(0, 1)" :key="r.id" :to="rackLink(r)" class="person"><span>{{ r.resident_name || "Без карточки" }}</span><small class="muted">{{ place(r) }}</small></router-link>
					</div>
				</div>
			</Card>
			<p v-else class="calm"><Icon name="check" size="1rem" /> Просроченных заездов, выездов и новых заявок нет</p>
			<div class="movement-grid">
				<Card v-for="group in moves" :key="group.key" pad="md">
					<div class="section-head"><h2>{{ group.title }}</h2><span class="muted">{{ group.count }}</span></div>
					<p v-if="!group.count" class="muted zero">{{ group.empty }}</p>
					<router-link v-for="r in group.rows.slice(0, 3)" :key="r.id" :to="rackLink(r)" class="movement"><span class="person"><b>{{ r.resident_name || "Без карточки" }}</b><small class="muted">{{ place(r) }}</small></span><Icon name="chevron-right" size="1rem" /></router-link>
					<router-link v-if="group.count" :to="{ path: '/app/history', query: { tab: 'moves', date: d.date } }" class="more">Все заезды и выезды за сегодня →</router-link>
				</Card>
			</div>
			<Card pad="md">
				<div class="section-head"><h2>Места по гостиницам</h2><span v-if="d.totals.unavailable" class="muted repair">На ремонте: {{ d.attention.repair }} номеров · {{ d.totals.unavailable }} мест недоступно</span></div>
				<div class="hotel-table">
					<div class="hotel header-row muted"><span>Гостиница</span><span class="hotel-bar">Занято</span><span>Свободно</span><span>Всего мест</span></div>
					<router-link v-for="h in hotels" :key="h.id" :to="rackLink(h)" class="hotel"><b>{{ h.name }}</b><MeterBar :value="h.load" class="hotel-bar" /><b :class="{ danger: h.beds && !h.free }">{{ h.free }}</b><span class="muted">{{ h.beds }}</span></router-link>
				</div>
			</Card>
		</template>
	</div>
</template>

<style scoped>
.dash { display: grid; gap: var(--gap-lg); }
.dash :deep(.k-card) { box-shadow: none; }
.dash-head, .section-head, .actions { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-md); flex-wrap: wrap; }
h1 { font-size: 1.5rem; margin: 0; }
h2 { font-size: 1rem; margin: 0; font-weight: var(--font-weight-bold); }
.date { margin: 3px 0 0; }
.date::first-letter { text-transform: uppercase; }
.actions { justify-content: flex-end; gap: var(--gap-sm); }
.updated, .hint, .repair, .more, .header-row { font-size: var(--font-size-sm); }
.summary { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); }
.stat { display: grid; gap: 4px; padding: 0 var(--gap-lg); border-left: 1px solid var(--color-divider); }
.stat:first-child { border-left: 0; padding-left: 0; }
.stat > span, .stat small { color: var(--color-secondary); }
.stat > b { font-size: 2rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
.stat small { font-size: var(--font-size-sm); }
.danger { color: var(--color-red); }
.attention-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); gap: var(--gap-lg); margin-top: var(--gap-md); }
.attention-title { display: flex; align-items: center; gap: var(--gap-sm); color: var(--color-contrast); font-weight: var(--font-weight-bold); }
.attention-title > b { font-size: 1.3rem; }
.hint { margin: 2px 0 var(--gap-sm); }
.person { display: grid; min-width: 0; color: var(--color-base); gap: 3px; padding: 4px 0; }
.person > * { overflow-wrap: anywhere; }
.person small { font-size: var(--font-size-sm); }
.calm { display: flex; gap: var(--gap-sm); align-items: center; margin: 0; color: var(--color-secondary); font-size: var(--font-size-sm); }
.calm :deep(svg) { color: var(--color-green); flex-shrink: 0; }
.movement-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: var(--gap-lg); align-items: start; }
.section-head { margin-bottom: var(--gap-sm); }
.movement { display: flex; justify-content: space-between; align-items: center; gap: var(--gap-sm); padding: 6px 0; border-bottom: 1px solid var(--color-divider); color: var(--color-secondary); }
.movement:hover, .hotel:hover { background: var(--color-bg); }
.more { display: inline-block; margin-top: var(--gap-md); }
.zero { margin: var(--gap-md) 0 0; }
.hotel { display: grid; grid-template-columns: minmax(160px,2fr) minmax(80px,1fr) 100px 100px; align-items: center; gap: var(--gap-lg); padding: 12px 0; border-bottom: 1px solid var(--color-divider); color: var(--color-base); }
.hotel:last-child { border-bottom: 0; }
.hotel > :nth-last-child(-n+2) { text-align: right; font-variant-numeric: tabular-nums; }
.hotel > b:first-child { overflow-wrap: anywhere; }
.error p { margin: var(--gap-sm) 0; }
@media(max-width:1000px) { .updated { display:none; } .stat { padding: 0 var(--gap-md); } }
@media(max-width:700px) {
	.summary { grid-template-columns: repeat(2,minmax(0,1fr)); gap: var(--gap-lg); }
	.stat:nth-child(3) { border-left:0; padding-left:0; }
	.stat > span { font-size: var(--font-size-sm); }
	.movement-grid { grid-template-columns:1fr; }
	.hotel { grid-template-columns:minmax(0,1fr) 65px 65px; gap: var(--gap-sm); }
	.hotel-bar { display:none; }
	.hotel-table { font-size:var(--font-size-sm); }
	.dash-head { align-items:flex-start; }
}
</style>

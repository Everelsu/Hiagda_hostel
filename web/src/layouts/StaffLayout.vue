<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { useAuthStore } from "@/stores/auth"
import { useCounters } from "@/stores/counters"
import { onRealtime } from "@/realtime"
import { STAFF_NAV } from "@/config/nav"
import { theme, toggleTheme, fontScale, setFontScale, FONT_SCALES } from "@/utils/theme"
import { toast } from "@/toast"
import Icon from "@/components/Icon.vue"
import HataBrand from "@/components/HataBrand.vue"
import CommandPalette from "@/components/CommandPalette.vue"
import FontScaleMenu from "@/components/FontScaleMenu.vue"
import Modal from "@/components/Modal.vue"
import RecoveryCodes from "@/components/RecoveryCodes.vue"
import { post } from "@/api/client"
import { IconButton, Badge, Avatar, Button, Input, Field } from "@/ui"

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const counters = useCounters()
const hotkeysOpen = ref(false)
const contentEl = ref(null)
const showTopBtn = ref(false)
function onContentScroll() {
	showTopBtn.value = (contentEl.value?.scrollTop || 0) > 400
}
function scrollToTop() {
	contentEl.value?.scrollTo({ top: 0, behavior: "smooth" })
}
function navIndex(to) {
	const i = palettePages.value.findIndex((p) => p.to === to)
	return i >= 0 && i < 9 ? i + 1 : 0
}

const recoveryOpen = ref(false)
const recoveryPassword = ref("")
const recoveryCodes = ref(null)
const recoveryError = ref("")
const recoveryBusy = ref(false)
async function generateCodes() {
	recoveryBusy.value = true
	recoveryError.value = ""
	try {
		const r = await post("/me/recovery-codes", { password: recoveryPassword.value })
		recoveryCodes.value = r.recovery_codes
		recoveryOpen.value = false
	} catch (e) { recoveryError.value = e.message }
	finally { recoveryBusy.value = false; recoveryPassword.value = "" }
}
const mobileOpen = ref(false)
const paletteOpen = ref(false)
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const ROLE_LABEL = { admin: "Администратор", editor: "Редактор", observer: "Просмотр", maintenance: "Ремонтная служба", viewer: "Вахтовик" }

// Ремонтнику показываем только его разделы, остальным — всё, кроме админских
const groups = computed(() =>
	STAFF_NAV
		.filter((g) => !g.admin || auth.can("admin"))
		.map((g) => ({ ...g, items: auth.isRepairOnly ? g.items.filter((i) => i.repair) : g.items }))
		.filter((g) => g.items.length),
)
const pageTitle = computed(() => {
	for (const g of STAFF_NAV) for (const i of g.items) if (route.path.startsWith(i.to)) return i.label
	return "Х.А.Т.А."
})
watch(
	[pageTitle, () => counters.issues],
	([title, n]) => {
		const prefix = n > 0 ? `(${n}) ` : ""
		document.title = title === "Х.А.Т.А." ? `${prefix}Х.А.Т.А.` : `${prefix}${title} — Х.А.Т.А.`
	},
	{ immediate: true },
)

const palettePages = computed(() => groups.value.flatMap((g) => g.items.map((i) => ({ ...i, group: g.heading }))))
const paletteActions = computed(() => [
	{ id: "theme", icon: theme.value === "dark" ? "sun" : "moon", label: theme.value === "dark" ? "Светлая тема" : "Тёмная тема", run: toggleTheme },
	{ id: "scale-lg", icon: "eye", label: fontScale.value === "lg" ? "Обычный размер текста (100%)" : "Крупный текст интерфейса (112%)", run: () => setFontScale(fontScale.value === "lg" ? "md" : "lg") },
	{ id: "hotkeys", icon: "command", label: "Горячие клавиши (?)", run: () => (hotkeysOpen.value = true) },
	{ id: "logout", icon: "log-out", label: "Выйти из системы", run: logout },
])

function stepFontScale(dir) {
	const idx = FONT_SCALES.findIndex((s) => s.value === fontScale.value)
	const next = FONT_SCALES[Math.max(0, Math.min(FONT_SCALES.length - 1, (idx < 0 ? 1 : idx) + dir))]
	if (next && next.value !== fontScale.value) {
		setFontScale(next.value)
		toast.info(`Размер текста: ${next.label.toLowerCase()} (${next.pct})`)
	}
}

// Глобальные горячие клавиши — работают и в русской раскладке через e.code
function onGlobalKey(e) {
	const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable
	if (((e.ctrlKey || e.metaKey) && e.code === "KeyK") || (e.code === "Slash" && !e.shiftKey && !e.ctrlKey && !e.altKey && !typing)) {
		e.preventDefault()
		paletteOpen.value = !paletteOpen.value
		return
	}
	// Alt + 1..9 — быстрый переход по разделам бокового меню
	if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) {
		const idx = Number(e.code.slice(5)) - 1
		const target = palettePages.value[idx]
		if (target) {
			e.preventDefault()
			router.push(target.to)
		}
		return
	}
	// Alt + (= / - / 0) — масштаб текста интерфейса
	if (e.altKey && !e.ctrlKey && !e.metaKey) {
		if (e.code === "Equal" || e.code === "NumpadAdd") {
			e.preventDefault()
			return stepFontScale(1)
		}
		if (e.code === "Minus" || e.code === "NumpadSubtract") {
			e.preventDefault()
			return stepFontScale(-1)
		}
		if (e.code === "Digit0" || e.code === "Numpad0") {
			e.preventDefault()
			setFontScale("md")
			return toast.info("Размер текста: обычный (100%)")
		}
	}
	// «?» — шпаргалка по клавишам (кроме календаря, где «?» открывает свою справку)
	if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "?" && !route.path.startsWith("/app/rack")) {
		e.preventDefault()
		hotkeysOpen.value = !hotkeysOpen.value
	}
}
onMounted(() => window.addEventListener("keydown", onGlobalKey))
onUnmounted(() => window.removeEventListener("keydown", onGlobalKey))

function badgeValue(item) {
	return item.badge ? counters[item.badge] : 0
}
function logout() {
	auth.requestLogout()
}

onMounted(() => counters.refresh())
watch(() => route.path, () => {
	mobileOpen.value = false
	counters.refresh()
})

// Бейдж заявок должен меняться сразу, а не только при переходе между разделами
const stopRealtime = onRealtime((event) => {
	if (event.type === "issues:changed") counters.refresh()
})
onUnmounted(stopRealtime)
</script>

<template>
	<div class="shell">
		<aside class="sidebar" :class="{ open: mobileOpen }">
			<div class="brand-mark sidebar__brand"><HataBrand /></div>
			<nav class="nav">
				<template v-for="g in groups" :key="g.heading">
					<div class="nav__heading">{{ g.heading }}</div>
					<router-link
						v-for="item in g.items"
						:key="item.to"
						:to="item.to"
						active-class="active"
						class="nav__link"
						:title="navIndex(item.to) ? `${item.label} (Alt+${navIndex(item.to)})` : item.label"
					>
						<Icon :name="item.icon" />
						<span class="nav__label">{{ item.label }}</span>
						<Badge v-if="badgeValue(item) > 0" :key="badgeValue(item)" variant="danger" class="nav__badge">{{ badgeValue(item) }}</Badge>
					</router-link>
				</template>
			</nav>
			<div class="sidebar__foot">
				<div class="user-box">
					<Avatar :name="auth.user?.full_name || auth.user?.username" size="2.1rem" />
					<div class="user-box__text">
						<div class="contrast user-box__name">{{ auth.user?.full_name || auth.user?.username }}</div>
						<div class="muted" style="font-size: var(--font-size-xs)">{{ ROLE_LABEL[auth.user?.role] }}</div>
					</div>
				</div>
				<button v-if="auth.can('admin')" class="navbtn" @click="recoveryOpen = true; recoveryError = ''; recoveryPassword = ''"><Icon name="lock" /> Коды восстановления</button>
				<button class="navbtn" @click="logout"><Icon name="log-out" /> Выход</button>
			</div>
		</aside>

		<div v-if="mobileOpen" class="scrim" @click="mobileOpen = false" />

		<div class="main">
			<header class="topbar">
				<IconButton class="topbar__burger" icon="menu" label="Меню" @click="mobileOpen = true" />
				<h2 class="topbar__title">{{ pageTitle }}</h2>
				<button type="button" class="topsearch" @click="paletteOpen = true">
					<Icon name="search" />
					<span class="topsearch__text">Поиск разделов и вахтовиков…</span>
					<kbd>{{ isMac ? "⌘" : "Ctrl" }} K</kbd>
				</button>
				<div class="spacer" />
				<Transition name="topbtn">
					<button v-if="showTopBtn" type="button" class="top-up" title="Наверх" aria-label="Наверх" @click="scrollToTop">
						<Icon name="chevron-up" size="1rem" />
						<span>Наверх</span>
					</button>
				</Transition>
				<FontScaleMenu />
				<IconButton :icon="theme === 'dark' ? 'moon' : 'sun'" :label="theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'" @click="toggleTheme" />
			</header>
			<main ref="contentEl" class="content" @scroll.passive="onContentScroll">
				<router-view v-slot="{ Component, route: r }">
					<Transition name="page" mode="out-in"><component :is="Component" :key="r.path" /></Transition>
				</router-view>
			</main>
		</div>

		<Modal v-if="recoveryOpen" title="Коды восстановления" @close="recoveryOpen = false; recoveryPassword = ''">
			<p>Будут выпущены 8 новых одноразовых кодов для вашего аккаунта. Прежние коды перестанут действовать.</p>
			<form @submit.prevent="generateCodes">
				<Field label="Текущий пароль"><Input v-model="recoveryPassword" type="password" autocomplete="current-password" /></Field>
				<p v-if="recoveryError" role="alert">{{ recoveryError }}</p>
				<Button type="submit" :disabled="recoveryBusy">{{ recoveryBusy ? "Подождите…" : "Выпустить коды" }}</Button>
			</form>
		</Modal>
		<RecoveryCodes v-if="recoveryCodes" :codes="recoveryCodes" :username="auth.user.username" @done="recoveryCodes = null" />
		<Modal v-if="hotkeysOpen" title="Горячие клавиши" @close="hotkeysOpen = false">
			<div class="hk-list">
				<div class="hk-sec">Навигация и интерфейс</div>
				<div class="hk-row"><span>Быстрый поиск разделов и вахтовиков</span><span><kbd>{{ isMac ? "⌘" : "Ctrl" }} K</kbd> или <kbd>/</kbd></span></div>
				<div class="hk-row"><span>Переход по разделам меню</span><span><kbd>Alt</kbd> + <kbd>1</kbd>…<kbd>9</kbd></span></div>
				<div class="hk-row"><span>Размер текста интерфейса</span><span><kbd>Alt</kbd> + <kbd>+</kbd> / <kbd>−</kbd> / <kbd>0</kbd></span></div>
				<div class="hk-row"><span>Эта справка</span><span><kbd>?</kbd></span></div>
				<div class="hk-sec">Окна и формы</div>
				<div class="hk-row"><span>Сохранить форму</span><span><kbd>{{ isMac ? "⌘" : "Ctrl" }}</kbd> + <kbd>Enter</kbd></span></div>
				<div class="hk-row"><span>Закрыть окно</span><span><kbd>Esc</kbd></span></div>
				<div class="hk-sec">Таблица (Excel-режим)</div>
				<div class="hk-row"><span>Копировать / вставить (совместимо с Excel)</span><span><kbd>Ctrl+C</kbd> / <kbd>Ctrl+V</kbd></span></div>
				<div class="hk-row"><span>Отменить / повторить</span><span><kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Y</kbd></span></div>
				<div class="hk-row"><span>Найти и заменить</span><span><kbd>Ctrl+H</kbd></span></div>
				<div class="hk-row"><span>Сохранить все изменения</span><span><kbd>Ctrl+S</kbd></span></div>
			</div>
		</Modal>
		<CommandPalette v-model="paletteOpen" :pages="palettePages" :actions="paletteActions" :search-residents="!auth.isRepairOnly" />
	</div>
</template>

<style scoped>
.shell {
	display: grid;
	grid-template-columns: 240px 1fr;
	height: 100vh;
	height: 100dvh;
	overflow: hidden;
}
.sidebar {
	background: var(--color-raised-bg);
	border-right: 1px solid var(--color-divider);
	padding: var(--gap-lg) var(--gap-md);
	display: flex;
	flex-direction: column;
}
.sidebar__brand {
	padding: var(--gap-sm) var(--gap-sm) var(--gap-lg);
}
.nav {
	flex: 1;
	display: flex;
	flex-direction: column;
	gap: 2px;
	overflow-y: auto;
}
.nav__heading {
	font-size: var(--font-size-xs);
	text-transform: uppercase;
	color: var(--color-secondary);
	margin: var(--gap-md) var(--gap-sm) var(--gap-xs);
	letter-spacing: 0.04em;
}
.nav__link,
.navbtn {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	text-align: left;
	padding: var(--gap-sm) var(--gap-md);
	border-radius: var(--radius-md);
	color: var(--color-base);
	font-size: var(--font-size-sm);
	font-weight: var(--font-weight-medium);
	border: none;
	background: transparent;
	cursor: pointer;
	font-family: inherit;
}
.nav__badge {
	animation: badge-pop 420ms cubic-bezier(0.3, 1.6, 0.5, 1);
}
@keyframes badge-pop {
	from {
		transform: scale(0.4);
	}
}
.nav__link,
.navbtn {
	transition: background-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out;
}
.nav__link:active,
.navbtn:active {
	transform: scale(0.98);
}
.nav__label {
	flex: 1;
}
.nav__link:hover,
.navbtn:hover {
	background: var(--color-button-bg);
}
.nav__link.active {
	background: var(--color-brand-highlight);
	color: var(--color-brand-text);
	font-weight: var(--font-weight-bold);
}
.sidebar__foot {
	display: grid;
	gap: 2px;
	border-top: 1px solid var(--color-divider);
	padding-top: var(--gap-md);
}
.user-box {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	padding: var(--gap-sm) var(--gap-sm);
	min-width: 0;
}
.user-box__text {
	min-width: 0;
}
.user-box__name {
	font-weight: 700;
	font-size: var(--font-size-sm);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.topsearch {
	display: flex;
	align-items: center;
	gap: var(--gap-sm);
	width: min(420px, 100%);
	height: var(--control-h-md);
	padding: 0 var(--gap-sm) 0 var(--gap-md);
	border: 1px solid var(--color-button-border);
	border-radius: var(--radius-md);
	background: var(--color-bg);
	color: var(--color-secondary);
	font: inherit;
	font-size: var(--font-size-sm);
	cursor: pointer;
	transition: border-color var(--speed-fast), color var(--speed-fast);
}
.topsearch:hover {
	border-color: var(--color-brand);
	color: var(--color-contrast);
}
.topsearch__text {
	flex: 1;
	text-align: left;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.topsearch kbd {
	padding: 0 6px;
	border: 1px solid var(--color-button-border);
	border-bottom-width: 2px;
	border-radius: 5px;
	font-family: inherit;
	font-size: 0.7rem;
	line-height: 1.6;
}
/* На десктопе название раздела уже крупно в шапке страницы — сверху оставляем поиск */
@media (min-width: 861px) {
	.topbar__title {
		display: none;
	}
}
.page-enter-active,
.page-leave-active {
	transition: opacity 120ms ease, transform 120ms ease;
}
.page-enter-from {
	opacity: 0;
	transform: translateY(4px);
}
.page-leave-to {
	opacity: 0;
}
.main {
	display: flex;
	flex-direction: column;
	min-width: 0;
	height: 100%;
	overflow: hidden;
}
.topbar {
	position: sticky;
	top: 0;
	z-index: var(--z-sticky);
	display: flex;
	align-items: center;
	gap: var(--gap-md);
	padding: var(--gap-sm) var(--gap-xl);
	background: var(--color-raised-bg);
	border-bottom: 1px solid var(--color-divider);
}
.topbar__title {
	font-size: var(--font-size-lg);
}
.topbar__burger {
	display: none;
}
.spacer {
	flex: 1;
}
.content {
	flex: 1;
	min-height: 0;
	padding: var(--gap-xl);
	overflow: auto;
}
.scrim {
	display: none;
}
@media (max-width: 860px) {
	.shell {
		grid-template-columns: 1fr;
	}
	.sidebar {
		position: fixed;
		top: 0;
		left: 0;
		bottom: 0;
		width: 260px;
		z-index: var(--z-drawer);
		transform: translateX(-100%);
		transition: transform var(--speed);
	}
	.sidebar.open {
		transform: translateX(0);
	}
	.scrim {
		display: block;
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-drawer) - 1);
		background: rgba(0, 0, 0, 0.5);
	}
	.topbar__burger {
		display: inline-grid;
	}
	.topsearch {
		width: auto;
		border: none;
		background: transparent;
		padding: 0 var(--gap-sm);
	}
	.topsearch__text,
	.topsearch kbd {
		display: none;
	}
	.content {
		padding: var(--gap-lg);
	}
}
.hk-list {
	display: grid;
	gap: 6px;
	font-size: var(--font-size-sm);
}
.hk-sec {
	font-size: var(--font-size-xs);
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	color: var(--color-secondary);
	margin-top: var(--gap-sm);
}
.hk-sec:first-child {
	margin-top: 0;
}
.hk-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--gap-md);
	padding: 4px 0;
	border-bottom: 1px solid var(--color-divider);
}
.hk-row:last-child {
	border-bottom: none;
}
.hk-row kbd {
	font-family: var(--font-mono);
	font-size: var(--font-size-xs);
	padding: 2px 6px;
	border-radius: var(--radius-xs);
	background: var(--color-bg);
	border: 1px solid var(--color-divider);
	color: var(--color-contrast);
}
.top-up {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	height: 2rem;
	padding: 0 10px;
	border-radius: var(--radius-max);
	border: 1px solid var(--color-divider);
	background: var(--color-bg);
	color: var(--color-contrast);
	font: inherit;
	font-size: var(--font-size-xs);
	font-weight: 700;
	cursor: pointer;
	transition: border-color 150ms ease-out, color 150ms ease-out, transform 150ms ease-out;
}
.top-up:hover {
	border-color: var(--color-brand);
	color: var(--color-brand-text);
}
.top-up:active {
	transform: scale(0.96);
}
.topbtn-enter-active,
.topbtn-leave-active {
	transition: opacity 160ms ease, transform 160ms ease;
}
.topbtn-enter-from,
.topbtn-leave-to {
	opacity: 0;
	transform: translateY(-4px);
}
</style>

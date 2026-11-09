require("./env").loadEnv()

const db = require("./db")

async function seed() {
	await db.ready
	await db.tx(async (t) => {
		// Системные состояния (Свободно / Ремонт) создаёт db.js — они не назначаются броням.
		// Здесь только статусы, которые оператор реально ставит человеку.
		if ((await t.prepare("SELECT COUNT(*) c FROM statuses WHERE kind = 'booking'").get()).c === 0) {
			const ins = t.prepare("INSERT INTO statuses (name, color, sort, kind, stage) VALUES (?,?,?,'booking',?)")
			await ins.run("Забронировано", "#5fc8ff", 1, "expected")
			await ins.run("Проживает", "#1bd96a", 2, "checked_in")
			console.log("Созданы базовые статусы брони")
		}

		if ((await t.prepare("SELECT COUNT(*) c FROM room_classes").get()).c === 0) {
			const ins = t.prepare("INSERT INTO room_classes (name) VALUES (?)")
			for (const n of ["Одноместный", "Двухместный", "Трёхместный"]) await ins.run(n)
			console.log("Созданы классы номеров")
		}

		if ((await t.prepare("SELECT COUNT(*) c FROM amenities").get()).c === 0) {
			const ins = t.prepare("INSERT INTO amenities (name, icon, scope) VALUES (?,?,?)")
			const list = [
				["Wi-Fi", "wifi", "both"],
				["Телевизор", "tv", "room"],
				["Душ", "shower", "room"],
				["Холодильник", "fridge", "room"],
				["Кондиционер", "snow", "room"],
				["Столовая", "utensils", "hotel"],
				["Прачечная", "washer", "hotel"],
				["Сушилка для одежды", "wind", "hotel"],
				["Спортзал", "dumbbell", "hotel"],
				["Комната отдыха", "sofa", "hotel"],
			]
			for (const [n, i, s] of list) await ins.run(n, i, s)
			console.log("Создан каталог удобств")
		}


	})
	console.log("Готово.")
}

seed()
	.catch((e) => {
		console.error("Не удалось заполнить базу:", e.message)
		process.exitCode = 1
	})
	.finally(() => db.close())

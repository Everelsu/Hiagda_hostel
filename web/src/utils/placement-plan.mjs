const overlaps = (a, b) => a.date_from < b.date_to && b.date_from < a.date_to

function groupBy(rows, key) {
	const groups = new Map()
	for (const row of rows) {
		const value = row[key]
		if (!groups.has(value)) groups.set(value, [])
		groups.get(value).push(row)
	}
	return groups
}

export function validPeriod(from, to) {
	const validDate = (text) => {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(text || "")) return false
		const date = new Date(text + "T00:00:00Z")
		return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text
	}
	return validDate(from) && validDate(to) && from < to
}

export function pastedDate(value) {
	const text = String(value ?? "").trim()
	const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
	return match ? `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}` : text
}

export function availability({ stays, blocks }) {
	const byBed = groupBy(stays, "bed_id")
	const byResident = groupBy(stays, "resident_id")
	const byRoom = groupBy(blocks, "room_id")
	return {
		residentBusy: row => byResident.get(row.resident.id)?.some(stay => overlaps(row, stay)),
		bedBusy: (row, bed) =>
			byBed.get(bed.bed_id)?.some(stay => overlaps(row, stay)) ||
			byRoom.get(bed.room_id)?.some(block => block.date_from < row.date_to && block.date_to >= row.date_from),
	}
}

export function makePlacementPlan(people, timeline, { hotelId, useOtherHotels, useHomeBeds, roomOrder, groupByTeam, manual }) {
	const { residentBusy, bedBusy } = availability(timeline)
	const chosenByBed = new Map()
	const chosenByPerson = new Map()
	const personKey = row => row.identity || row.resident.id || row.key
	const personReserved = row => chosenByPerson.get(personKey(row))?.some(other => overlaps(row, other))
	const blockRepeatedPerson = row => {
		row.reason = "blocked"
		row.warning = "У вахтовика уже есть назначение в этом списке на пересекающиеся даты"
	}
	const byId = new Map(timeline.beds.map(bed => [bed.bed_id, bed]))
	const hotel = Number(hotelId)
	const allowed = bed => !hotel || bed.hotel_id === hotel || useOtherHotels
	const roomBeds = groupBy(timeline.beds, "room_id")
	const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" })
	const result = people.map(person => ({ ...person, bedId: null, reason: "none", warning: "" }))
	const available = (row, bed) => !bedBusy(row, bed) && !chosenByBed.get(bed.bed_id)?.some(other => overlaps(row, other))
	const assign = (row, bed, reason) => {
		if (personReserved(row)) {
			blockRepeatedPerson(row)
			return
		}
		const key = personKey(row)
		if (!chosenByPerson.has(key)) chosenByPerson.set(key, [])
		chosenByPerson.get(key).push(row)
		row.bedId = bed.bed_id
		row.reason = reason
		if (!chosenByBed.has(bed.bed_id)) chosenByBed.set(bed.bed_id, [])
		chosenByBed.get(bed.bed_id).push(row)
	}

	for (const row of result) {
		if (row.inputError) row.warning = row.inputError
		else if (!validPeriod(row.date_from, row.date_to)) row.warning = "Проверьте даты заезда и выезда"
		else if (residentBusy(row)) row.warning = "У вахтовика уже есть размещение в этот период"
		if (row.warning) row.reason = "blocked"
	}
	for (const row of result.filter(row => row.reason !== "blocked")) {
		if (!manual.has(row.key)) continue
		const id = manual.get(row.key)
		const bed = byId.get(id)
		if (id === null) row.reason = "skipped"
		else if (bed && allowed(bed) && available(row, bed)) assign(row, bed, "manual")
		else {
			row.reason = "manual_conflict"
			row.warning = "Выбранное вручную место больше недоступно. Выберите другое или включите автоподбор."
		}
	}

	const ordered = result.filter(row => row.reason === "none").sort((a, b) =>
		a.date_from.localeCompare(b.date_from) ||
		b.date_to.localeCompare(a.date_to) ||
		(groupByTeam && (collator.compare(a.resident.company || "", b.resident.company || "") ||
			collator.compare(a.resident.department || "", b.resident.department || ""))) ||
		collator.compare(a.resident.full_name, b.resident.full_name),
	)
	const home = row => byId.get(row.resident.home_bed_id)
	// В выбранной гостинице сначала соблюдаем закрепление. За пределы гостиницы уходим
	// только при разрешённом резервном подборе и после проверки её собственных мест.
	for (const row of ordered) {
		const bed = home(row)
		if (useHomeBeds && bed && (!hotel || bed.hotel_id === hotel) && available(row, bed)) assign(row, bed, "home")
	}
	const pools = new Map()
	function poolFor(row) {
		const key = `${row.date_from}:${row.date_to}`
		if (pools.has(key)) return pools.get(key)
		const free = timeline.beds.filter(bed => allowed(bed) && !bedBusy(row, bed))
		const freeCount = groupBy(free, "room_id")
		// Внутри отеля сохраняем выбранный порядок и стабильную сортировку API.
		free.sort((a, b) => {
			if (hotel && (a.hotel_id === hotel) !== (b.hotel_id === hotel)) return a.hotel_id === hotel ? -1 : 1
			const aFree = freeCount.get(a.room_id).length
			const bFree = freeCount.get(b.room_id).length
			if (roomOrder === "dense") return aFree - bFree
			return Number(bFree === roomBeds.get(b.room_id).length) - Number(aFree === roomBeds.get(a.room_id).length)
		})
		// Ограничение кэша сохраняет память при сотнях разных периодов.
		if (pools.size < 64) pools.set(key, free)
		return free
	}
	for (const row of ordered) {
		if (row.bedId || row.reason === "blocked") continue
		if (personReserved(row)) {
			blockRepeatedPerson(row)
			continue
		}
		const fixed = useHomeBeds ? home(row) : null
		const pool = poolFor(row)
		let bed = pool.find(b => b.hotel_id === hotel && available(row, b))
		if (!bed && fixed && allowed(fixed) && available(row, fixed)) bed = fixed
		if (!bed) bed = pool.find(b => available(row, b))
		if (bed) assign(row, bed, bed === fixed ? "home" : "auto")
		if (fixed && bed !== fixed && !row.warning) {
			row.warning = !allowed(fixed) ? "Закреплённое место в другой гостинице" :
				available(row, fixed) ? "Закреплённое место в другой гостинице" : "Закреплённое место занято или номер на ремонте"
		}
		if (!bed && !row.warning) row.warning = hotel && !useOtherHotels ? "В выбранной гостинице нет места на эти даты" : "Нет места на эти даты"
	}
	return result.sort((a, b) => Number(Boolean(a.bedId)) - Number(Boolean(b.bedId)))
}

export { overlaps }

import test from "node:test"
import assert from "node:assert/strict"
import { makePlacementPlan, pastedDate, validPeriod } from "../web/src/utils/placement-plan.mjs"

const person = (id, from = "2026-12-16", to = "2026-12-20") => ({
	key: id, date_from: from, date_to: to, resident: { id, full_name: `Вахтовик ${id}`, home_bed_id: 1 },
})
const beds = [{ bed_id: 1, room_id: 1, hotel_id: 1 }, { bed_id: 2, room_id: 2, hotel_id: 2 }]
const plan = (people, options = {}, stays = [], blocks = []) => makePlacementPlan(people, { beds, stays, blocks }, {
	hotelId: 1, useHomeBeds: true, useOtherHotels: false, manual: new Map(), ...options,
})

test("общее закреплённое место учитывает периоды и выбранную гостиницу", () => {
	const people = [person(1), person(2), person(3, "2026-12-20", "2026-12-25")]
	const strict = plan(people)
	assert.equal(strict.find(row => row.key === 1).bedId, 1)
	assert.match(strict.find(row => row.key === 2).warning, /Закреплённое место занято/)
	assert.equal(strict.find(row => row.key === 2).bedId, null)
	assert.equal(strict.find(row => row.key === 3).bedId, 1)
	assert.equal(plan(people, { useOtherHotels: true }).find(row => row.key === 2).bedId, 2)
})

test("ремонт, пересечение по человеку и недоступное ручное назначение видны заранее", () => {
	const stays = [{ ...person(1), bed_id: 2, resident_id: 1 }]
	const blocks = [{ room_id: 1, date_from: "2026-12-15", date_to: "2026-12-16" }]
	const rows = plan([person(1), person(2)], { useOtherHotels: true, manual: new Map([[2, 1]]) }, stays, blocks)
	assert.match(rows.find(row => row.key === 1).warning, /уже есть размещение/)
	assert.equal(rows.find(row => row.key === 2).reason, "manual_conflict")
	assert.ok(rows.every(row => row.bedId === null))
	const secondStay = { ...person(1, "2026-12-18"), key: "later" }
	assert.equal(plan([person(1), secondStay], { useOtherHotels: true }).find(row => row.key === "later").reason, "blocked")
	assert.equal(validPeriod(pastedDate("16.12.2026"), "2026-12-20"), true)
	assert.equal(validPeriod("2026-02-31", "2026-03-05"), false)
})

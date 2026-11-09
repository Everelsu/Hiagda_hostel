const test = require("node:test")
const assert = require("node:assert/strict")
const { EventEmitter } = require("node:events")
const uploadLimit = require("../server/upload-limit")

test("загрузки: занятые слоты отклоняются, завершение и обрыв освобождают слот один раз", () => {
	const limit = uploadLimit(2)
	const request = () => {
		const res = new EventEmitter()
		res.set = () => res
		res.status = (status) => { res.statusCode = status; return res }
		res.json = () => res
		limit({}, res, () => { res.accepted = true })
		return res
	}
	const first = request(), second = request()
	assert.ok(first.accepted && second.accepted)
	assert.equal(request().statusCode, 503)
	first.emit("finish"); first.emit("close")
	assert.ok(request().accepted)
	assert.equal(request().statusCode, 503)
	second.emit("close")
	assert.ok(request().accepted)
})

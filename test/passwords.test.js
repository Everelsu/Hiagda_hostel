const test = require("node:test")
const assert = require("node:assert/strict")
const bcrypt = require("bcryptjs")
const { comparePassword, hashPassword } = require("../server/passwords")

test("проверка паролей под параллельной нагрузкой оставляет event loop свободным", async () => {
	const hash = await hashPassword("correct-password")
	assert.equal(bcrypt.compareSync("correct-password", hash), true)
	let ticks = 0
	const timer = setInterval(() => ticks++, 10)
	try {
		const results = await Promise.all(Array.from({ length: 24 }, (_,i) => comparePassword(i % 2 ? "wrong-password" : "correct-password", hash)))
		assert.deepEqual(results, Array.from({length:24}, (_,i) => i % 2 === 0))
		assert.ok(ticks > 2, "основной поток должен обрабатывать другие события во время проверки паролей")
		assert.equal(await comparePassword({},hash), false)
		assert.equal(await comparePassword("correct-password", "broken-hash"), false)
	} finally { clearInterval(timer) }
})

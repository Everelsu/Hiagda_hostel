// Ограничиваем память до Multer и декодеров, а не после загрузки всего файла.
module.exports = function uploadLimit(limit) {
	let active = 0
	return (_req, res, next) => {
		if (active >= limit) return res.set("Retry-After", "5").status(503).json({ error: "Сервер обрабатывает другие файлы. Повторите загрузку." })
		active++
		let released = false
		const release = () => { if (!released) { released = true; active-- } }
		res.once("finish", release)
		res.once("close", release)
		next()
	}
}

const unzipper = require("unzipper")

// Проверяем и заявленный, и фактический распакованный размер до передачи ExcelJS.
module.exports = async function checkXlsx(buffer) {
	const archive = await unzipper.Open.buffer(buffer)
	if (archive.files.length > 1000) throw new Error("Слишком много файлов в XLSX")
	let total = 0
	for (const file of archive.files) {
		if (file.uncompressedSize > 50 * 1024 * 1024) throw new Error("Слишком большой XLSX")
		for await (const chunk of file.stream()) {
			total += chunk.length
			if (total > 50 * 1024 * 1024) throw new Error("Слишком большой XLSX")
		}
	}
}

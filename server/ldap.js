const { readFileSync } = require("node:fs")
const { Client, EqualityFilter, PresenceFilter, InvalidCredentialsError } = require("ldapts")

function configure(env) {
	const users = new Set((env.LDAP_USERS || "").split(",").map(name => name.trim()).filter(Boolean))
	const importBase = env.LDAP_IMPORT_BASE_DN?.trim()
	if (!users.size && !importBase) return { users }

	if (!URL.canParse(env.LDAP_URL)) throw new Error("Укажите корректный LDAP_URL")
	const url = new URL(env.LDAP_URL)
	if (url.protocol !== "ldaps:" || !url.hostname || url.username || url.password ||
		(url.pathname && url.pathname !== "/") || url.search || url.hash) {
		throw new Error("LDAP_URL должен содержать только ldaps://hostname[:port]")
	}
	const attribute = env.LDAP_LOGIN_ATTRIBUTE || "uid"
	if (!/^[a-z][a-z0-9-]*$/i.test(attribute) || (users.size && !env.LDAP_BASE_DN?.trim()) ||
		!env.LDAP_BIND_DN?.trim() || !env.LDAP_BIND_PASSWORD) {
		throw new Error("Проверьте LDAP_LOGIN_ATTRIBUTE, LDAP_BASE_DN, LDAP_BIND_DN и LDAP_BIND_PASSWORD")
	}
	const options = {
		url: url.href,
		connectTimeout: 3000,
		timeout: 5000,
		tlsOptions: {
			minVersion: "TLSv1.2",
			rejectUnauthorized: true,
			servername: url.hostname,
			...(env.LDAP_CA_FILE && { ca: readFileSync(env.LDAP_CA_FILE) }),
		},
	}

	async function verify(username, password) {
		if (!users.has(username) || !password || Buffer.byteLength(password) > 1024) return false
		const client = new Client(options)
		try {
			await client.bind(env.LDAP_BIND_DN, env.LDAP_BIND_PASSWORD)
			const { searchEntries, searchReferences } = await client.search(env.LDAP_BASE_DN, {
				scope: "sub",
				filter: new EqualityFilter({ attribute, value: username }),
				attributes: ["1.1"],
				sizeLimit: 2,
			})
			if (searchReferences.length || searchEntries.length !== 1 || !searchEntries[0].dn) return false
			try {
				await client.bind(searchEntries[0].dn, password)
				return true
			} catch (error) {
				if (error instanceof InvalidCredentialsError) return false
				throw error
			}
		} finally {
			await client.unbind().catch(() => {})
		}
	}
	if (!importBase) return { users, verify }

	const attributes = {
		name: env.LDAP_IMPORT_NAME_ATTRIBUTE || "displayName",
		tab: env.LDAP_IMPORT_TAB_ATTRIBUTE || "employeeID",
		company: env.LDAP_IMPORT_COMPANY_ATTRIBUTE ?? "company",
		department: env.LDAP_IMPORT_DEPARTMENT_ATTRIBUTE ?? "department",
		position: env.LDAP_IMPORT_POSITION_ATTRIBUTE ?? "title",
		phone: env.LDAP_IMPORT_PHONE_ATTRIBUTE ?? "telephoneNumber",
	}
	if (Object.values(attributes).some(name => name && !/^[a-z][a-z0-9-]*$/i.test(name))) {
		throw new Error("Проверьте имена атрибутов LDAP_IMPORT_*_ATTRIBUTE")
	}
	async function readResidents() {
		const client = new Client(options)
		try {
			await client.bind(env.LDAP_BIND_DN, env.LDAP_BIND_PASSWORD)
			const entries = []
			const pages = client.searchPaginated(importBase, {
				scope: "sub",
				filter: new PresenceFilter({ attribute: attributes.tab }),
				attributes: [...new Set(Object.values(attributes).filter(Boolean))],
				paged: { pageSize: 200 },
				timeLimit: 5,
			})
			for await (const { searchEntries, searchReferences } of pages) {
				if (searchReferences.length) throw new Error("LDAP вернул ссылку на другой каталог")
				entries.push(...searchEntries)
				if (entries.length > 5000) throw new Error("LDAP: выберите более узкую ветку для импорта")
			}
			entries.sort((a, b) => a.dn.localeCompare(b.dn, "en"))
			return entries.map(entry => {
				const values = Object.fromEntries(Object.entries(entry).map(([key, value]) => [key.toLowerCase(), value]))
				return Object.fromEntries(Object.entries(attributes).map(([field, key]) => {
					const value = values[key.toLowerCase()]
					const text = Array.isArray(value) && value.length === 1 ? value[0] : value
					return [field, typeof text === "string" && text.length <= 512 ? text.trim() : ""]
				}))
			})
		} finally {
			await client.unbind().catch(() => {})
		}
	}
	return { users, verify, readResidents }
}

module.exports = { configure }

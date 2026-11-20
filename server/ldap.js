const { readFileSync } = require("node:fs")
const { Client, EqualityFilter, InvalidCredentialsError } = require("ldapts")

function configure(env) {
	const users = new Set((env.LDAP_USERS || "").split(",").map(name => name.trim()).filter(Boolean))
	if (!users.size) return { users }

	if (!URL.canParse(env.LDAP_URL)) throw new Error("Укажите корректный LDAP_URL")
	const url = new URL(env.LDAP_URL)
	if (url.protocol !== "ldaps:" || !url.hostname || url.username || url.password ||
		(url.pathname && url.pathname !== "/") || url.search || url.hash) {
		throw new Error("LDAP_URL должен содержать только ldaps://hostname[:port]")
	}
	const attribute = env.LDAP_LOGIN_ATTRIBUTE || "uid"
	if (!/^[a-z][a-z0-9-]*$/i.test(attribute) || !env.LDAP_BASE_DN?.trim() ||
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
	return { users, verify }
}

module.exports = { configure }

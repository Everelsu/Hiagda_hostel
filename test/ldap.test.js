const assert = require("node:assert/strict")
const { test } = require("node:test")
const { Client, InvalidCredentialsError } = require("ldapts")
const { configure } = require("../server/ldap")

const env = {
	LDAP_USERS: "ivanov",
	LDAP_URL: "ldaps://directory.example.internal",
	LDAP_BASE_DN: "dc=example,dc=internal",
	LDAP_BIND_DN: "cn=reader,dc=example,dc=internal",
	LDAP_BIND_PASSWORD: "reader-password",
	LDAP_LOGIN_ATTRIBUTE: "sAMAccountName",
}

test("LDAP is opt-in and rejects unencrypted configuration", () => {
	assert.equal(configure({}).users.size, 0)
	assert.throws(() => configure({ ...env, LDAP_URL: "ldap://directory.example.internal" }), /ldaps/)
})

test("LDAP requires a unique entry and a successful user bind", async t => {
	const dn = "cn=Ivanov,dc=example,dc=internal"
	const bind = t.mock.method(Client.prototype, "bind", async (identity, password) => {
		if (identity === dn && password !== "correct") throw new InvalidCredentialsError("invalid")
	})
	let entries = [{ dn }]
	t.mock.method(Client.prototype, "search", async (base, options) => {
		assert.equal(base, env.LDAP_BASE_DN)
		assert.equal(options.filter.attribute, "sAMAccountName")
		assert.equal(options.filter.value, "ivanov")
		return { searchEntries: entries, searchReferences: [] }
	})
	const unbind = t.mock.method(Client.prototype, "unbind", async () => {})
	const ldap = configure(env)
	assert.equal(await ldap.verify("ivanov", ""), false)
	assert.equal(await ldap.verify("other", "correct"), false)
	assert.equal(bind.mock.callCount(), 0)
	assert.equal(await ldap.verify("ivanov", "correct"), true)
	assert.deepEqual(bind.mock.calls.map(call => call.arguments), [
		[env.LDAP_BIND_DN, env.LDAP_BIND_PASSWORD], [dn, "correct"],
	])
	assert.equal(await ldap.verify("ivanov", "incorrect"), false)
	entries = [{ dn }, { dn: "cn=Duplicate,dc=example,dc=internal" }]
	assert.equal(await ldap.verify("ivanov", "correct"), false)
	assert.equal(bind.mock.callCount(), 5)
	assert.equal(unbind.mock.callCount(), 3)
	bind.mock.mockImplementation(async () => { throw new Error("directory unavailable") })
	await assert.rejects(ldap.verify("ivanov", "correct"), /directory unavailable/)
	assert.equal(unbind.mock.callCount(), 4)
})

test("LDAP profile import reads only mapped attributes from the configured branch", async t => {
	const importEnv = {
		...env, LDAP_USERS: "", LDAP_BASE_DN: undefined, LDAP_IMPORT_BASE_DN: "ou=workers,dc=example,dc=internal",
		LDAP_IMPORT_TAB_ATTRIBUTE: "employeeNumber", LDAP_IMPORT_PHONE_ATTRIBUTE: "",
	}
	const bind = t.mock.method(Client.prototype, "bind", async () => {})
	const unbind = t.mock.method(Client.prototype, "unbind", async () => {})
	let referrals = []
	t.mock.method(Client.prototype, "searchPaginated", async function* (base, options) {
		assert.equal(base, importEnv.LDAP_IMPORT_BASE_DN)
		assert.equal(options.filter.attribute, "employeeNumber")
		assert.deepEqual(options.attributes, ["displayName", "employeeNumber", "company", "department", "title"])
		yield { searchEntries: [{ dn: "cn=B", DISPLAYNAME: "Example B", EmployeeNumber: "002", department: "Geology" }], searchReferences: referrals }
		yield { searchEntries: [{ dn: "cn=A", displayName: "Example A", employeeNumber: ["001"] }], searchReferences: [] }
	})
	const ldap = configure(importEnv)
	assert.equal(ldap.users.size, 0)
	assert.deepEqual(await ldap.readResidents(), [
		{ name: "Example A", tab: "001", company: "", department: "", position: "", phone: "" },
		{ name: "Example B", tab: "002", company: "", department: "Geology", position: "", phone: "" },
	])
	assert.deepEqual(bind.mock.calls[0].arguments, [env.LDAP_BIND_DN, env.LDAP_BIND_PASSWORD])
	referrals = ["ldaps://other.example.internal"]
	await assert.rejects(ldap.readResidents(), /другой каталог/)
	assert.equal(unbind.mock.callCount(), 2)
})

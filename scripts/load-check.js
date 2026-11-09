#!/usr/bin/env node
// Запускать в отдельном контейнере с PGDATABASE=nochotel_load_test.
// Скрипт пересоздаёт ТОЛЬКО эту тестовую БД; рабочая nochotel запрещена.
require("../server/env").loadEnv()
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { fork } = require("node:child_process")
const { Client } = require("pg")
const { performance } = require("node:perf_hooks")
const bcrypt = require("bcryptjs")
const crypto = require("node:crypto")
const { WebSocket } = require("ws")
const { once } = require("node:events")
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}` }
const report = { date: new Date().toISOString(), dataset: { residents: 800, accounts: 805, hotels: 10, rooms: 250, beds: 1000, historicalBookings: 12000 }, phases: [], checks: [] }
let server, db, sampler
const sockets = []
const base = `http://127.0.0.1:${process.env.PORT || 3101}/api`
async function request(route, token, body, method = body ? "POST" : "GET") {
	const res = await fetch(base + route, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000) })
	return { status: res.status, body: await res.json() }
}
async function phase(name, concurrency, count, job) {
	console.log(`START ${name}: concurrency=${concurrency}, requests=${count}`)
	const times = [], errors = {}; let next = 0
	const started = performance.now()
	await Promise.all(Array.from({ length: concurrency }, async () => {
		while (next < count) {
			const i = next++, at = performance.now()
			try { const res = await job(i); if (res.status !== 200) errors[res.status] = (errors[res.status] || 0) + 1 }
			catch (e) { errors[e.name] = (errors[e.name] || 0) + 1 }
			times.push(performance.now() - at)
		}
	}))
	times.sort((a,b) => a-b)
	const result = { name, concurrency, requests: count, seconds: +((performance.now()-started)/1000).toFixed(2), p50_ms: Math.round(times[Math.floor(times.length*.5)]), p95_ms: Math.round(times[Math.min(times.length-1, Math.floor(times.length*.95))]), max_ms: Math.round(times.at(-1)), errors }
	report.phases.push(result); console.log(JSON.stringify(result))
}
async function run() {
	const config = process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : { host: process.env.PGHOST, user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE }
	db = new Client(config); await db.connect()
	assert.equal((await db.query("SELECT current_database() name")).rows[0].name, "nochotel_load_test", "Рабочую базу менять запрещено")
	await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
	process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex")
	process.env.BACKUP_DIR = "/tmp/nochotel-load-backups"
	process.env.UPLOADS_DIR = "/tmp/nochotel-load-uploads"
	process.env.PORT = process.env.PORT || "3101"
	const schema = require("../server/db"); await schema.ready; await schema.close()
	const password = "load-test-password"
	const hash = await bcrypt.hash(password, 10)
	await db.query("INSERT INTO hotels (id,name) SELECT n, 'Тестовая гостиница ' || n FROM generate_series(1,10) n")
	await db.query("INSERT INTO rooms (id,hotel_id,number,floor,capacity) SELECT n, ((n-1)/25)+1, n::text, ((n-1)%25)/5+1, 4 FROM generate_series(1,250) n")
	await db.query("INSERT INTO beds (id,room_id,label) SELECT n, ((n-1)/4)+1, 'Место ' || ((n-1)%4+1) FROM generate_series(1,1000) n")
	await db.query("INSERT INTO residents (id,full_name,tab_number,company) SELECT n, 'Нагрузочный сотрудник ' || n, n::text, 'Тестовая организация' FROM generate_series(1,800) n")
	await db.query("INSERT INTO users (id,username,password_hash,role,resident_id,full_name) SELECT n, 'load-'||n, $1, 'viewer', n, 'Нагрузочный сотрудник '||n FROM generate_series(1,800) n", [hash])
	await db.query("INSERT INTO users (id,username,password_hash,role,full_name) SELECT n, 'operator-'||n, $1, 'admin', 'Тестовый оператор '||n FROM generate_series(801,805) n", [hash])
	const status = (await db.query("INSERT INTO statuses (name,color,stage) VALUES ('Нагрузочная бронь','#555555','expected') RETURNING id")).rows[0].id
	await db.query(`INSERT INTO placements (bed_id,resident_id,status_id,stage,date_from,date_to)
		SELECT r,r,$1,'checked_out',to_char($2::date + (c*30-600),'YYYY-MM-DD'),to_char($2::date+(c*30-586),'YYYY-MM-DD') FROM generate_series(1,800) r CROSS JOIN generate_series(0,14) c`, [status,day(0)])
	await db.query(`INSERT INTO placements (bed_id,resident_id,status_id,stage,date_from,date_to)
		SELECT n,n,$1,CASE WHEN n BETWEEN 601 AND 700 OR n>775 THEN 'expected' ELSE 'checked_in' END,
		CASE WHEN n BETWEEN 601 AND 700 THEN $2 ELSE $3 END,
		CASE WHEN n BETWEEN 701 AND 750 THEN $2 WHEN n>750 THEN $4 ELSE $5 END FROM generate_series(1,800) n`, [status,day(0),day(-10),day(-1),day(20)])
	await db.query("INSERT INTO placements (bed_id,resident_id,status_id,stage,date_from,date_to) SELECT n,n,$1,'expected',$2,$3 FROM generate_series(1,300) n",[status,day(30),day(45)])
	await db.query("INSERT INTO room_blocks (room_id,date_from,date_to,reason) SELECT n,$1,$2,'Плановый ремонт' FROM generate_series(240,250) n", [day(-2),day(5)])
	await db.query("INSERT INTO room_issues (room_id,user_id,amenity_name,comment,status) SELECT n,n,'Электрика','Нагрузочная заявка',CASE WHEN n<=20 THEN 'Новая' ELSE 'В работе' END FROM generate_series(1,80) n")
	await db.query("INSERT INTO announcements (title,body) VALUES ('Тестовое объявление','Служебный текст для проверки нагрузки')")
	for (const table of ["users","residents","beds","rooms","hotels"]) await db.query(`SELECT setval(pg_get_serial_sequence('${table}','id'), (SELECT MAX(id) FROM ${table}))`)
	await db.query("ANALYZE")
	console.log("Dataset prepared: " + JSON.stringify(report.dataset))
	server = fork(path.join(__dirname,"../server/index.js"), [], { stdio: ["ignore","inherit","inherit","ipc"] })
	report.serverPeakRssMiB = 0
	sampler = setInterval(() => {
		try { const rss = Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${server.pid}/status`,"utf8"))?.[1] || 0); report.serverPeakRssMiB = Math.max(report.serverPeakRssMiB, Math.round(rss/1024)) } catch {}
	}, 250)
	let healthy = false
	for (let i=0;i<100;i++) { try { if ((await request("/health")).status === 200) { healthy=true; break } } catch {} await sleep(100) }
	assert.ok(healthy,"Сервер не запустился")
	const { sign } = require("../server/auth")
	const tokens = Array.from({length:800}, (_,i) => sign({id:i+1,username:`load-${i+1}`,role:"viewer",resident_id:i+1}))
	const admin = sign({id:801,username:"operator-801",role:"admin"})
	const dash = await request("/dashboard",admin)
	assert.equal(dash.status,200)
	report.dashboard = dash.body
	report.checks.push({ name:"dashboard availability matches search", passed: dash.body.totals.free === (await request(`/availability?from=${day(0)}&to=${day(1)}`,admin)).body.totals.free_beds })
	const tasks = ["/me/overview","/me/feed","/me/issues","/me/announcements"]
	await phase("resident-wave-600",600,600,(i)=>request(tasks[i%tasks.length],tokens[i%800]))
	await phase("resident-wave-800",800,800,(i)=>request(tasks[i%tasks.length],tokens[i%800]))
	const staffRoutes = ["/dashboard",`/rack?hotel_id=1&from=${day(-1)}&to=${day(29)}`,"/rooms","/residents",`/availability?from=${day(0)}&to=${day(14)}`]
	for (let i=0;i<staffRoutes.length;i++) await phase(["dashboard","rack","rooms","residents","availability"][i],5,40,()=>request(staffRoutes[i],admin))
	await phase("resident-sustained",50,4000,(i)=>request(tasks[i%tasks.length],tokens[i%800]))
	console.log("START websocket-800")
	await Promise.all(tokens.map(async (token)=>{ const ws = new WebSocket(base.replace("http:","ws:").replace("/api","/ws")+"?token="+token); sockets.push(ws); await once(ws,"message") }))
	report.checks.push({ name:"800 websocket connections", passed: sockets.every((s)=>s.readyState===WebSocket.OPEN) })
	await phase("resident-with-800-sockets",100,800,(i)=>request(tasks[i%tasks.length],tokens[i]))
	const sent = sockets.map((ws)=>new Promise((resolve)=> { const timer=setTimeout(()=>resolve(false),10000); ws.once("message",()=>{clearTimeout(timer);resolve(true)}) }))
	await request("/announcements",admin,{title:"Проверка рассылки",body:"Нагрузочный тест"})
	assert.ok((await Promise.all(sent)).every(Boolean),"Объявление не дошло до всех подключений")
	report.checks.push({name:"broadcast delivered to 800 clients",passed:true})
	for (const ws of sockets) ws.close()
	const booking = {bed_id:950,resident_id:1,status_id:status,date_from:day(60),date_to:day(65)}
	const raced = await Promise.all(Array.from({length:30},()=>request("/placements",admin,booking)))
	assert.equal(raced.filter((r)=>r.status===200).length,1)
	assert.equal(raced.filter((r)=>r.status===409).length,29)
	report.checks.push({name:"30 concurrent bookings: one winner, 29 conflicts",passed:true})
	const logins = phase("login-100",100,100,(i)=>request("/login",null,{username:`load-${i+1}`,password}))
	await sleep(100)
	await phase("api-during-login",5,50,()=>request("/health"))
	await logins
	report.checks.push({name:"health after load",passed:(await request("/health")).body.ok === true})
	assert.ok(report.checks.every((c)=>c.passed),"Проверки целостности не прошли")
	assert.ok(report.phases.every((p)=>!Object.keys(p.errors).length),"Есть ошибки HTTP под нагрузкой")
	if (process.argv.includes("--serve")) {
		fs.writeFileSync(process.env.LOAD_REPORT || "/tmp/nochotel-load-report.json",JSON.stringify(report,null,2)+"\n"); console.log("UI test server ready on " + base); await new Promise((resolve)=>process.once("SIGTERM",resolve)) }
}
run().catch((e)=>{ report.failure=e.stack; process.exitCode=1; console.error(e) }).finally(async()=>{
	clearInterval(sampler)
	for(const ws of sockets) ws.terminate()
	server?.kill()
	await db?.end().catch(()=>{})
	const file=process.env.LOAD_REPORT || "/tmp/nochotel-load-report.json"
	fs.writeFileSync(file,JSON.stringify(report,null,2)+"\n")
	console.log("Report: " + file)
})

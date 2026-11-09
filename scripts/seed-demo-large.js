#!/usr/bin/env node
// Добавляет демонстрационные данные без удаления существующих записей.
require("../server/env").loadEnv()
const assert = require("node:assert/strict")
const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const db = require("../server/db")
const { hashPassword } = require("../server/passwords")
const marker = "demo.large.v1"
const day = (offset) => {
	const d = new Date(); d.setDate(d.getDate() + offset)
	return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`
}
const surnames = ["Иванов","Петров","Сидоров","Смирнов","Кузнецов","Попов","Васильев","Соколов","Михайлов","Новиков","Фёдоров","Морозов","Волков","Алексеев","Лебедев","Семёнов","Егоров","Павлов","Козлов","Степанов","Николаев","Орлов","Андреев","Макаров","Никитин","Захаров","Зайцев","Соловьёв","Борисов","Яковлев"]
const names = ["Александр","Алексей","Андрей","Дмитрий","Сергей","Иван","Михаил","Павел","Николай","Виктор","Евгений","Максим"]
const patronymics = ["Иванович","Петрович","Сергеевич","Александрович"]
const companies = ["АО «Демо-Геология»","ООО «Демо-Энерго»","ООО «Демо-Транс»","АО «Демо-Строй»","ООО «Демо-Сервис»"]
const departments = ["Геологический участок","Ремонтная служба","Транспортный участок","Энергослужба","Строительный участок","Лаборатория"]
const positions = ["Бурильщик","Электрослесарь","Водитель","Механик","Инженер","Геолог","Лаборант","Мастер смены"]
const hotelNames = ["Северный","Таёжный","Витим","Горняк","Рассвет","Смена","Кедровый","Байкал","Сосновый","Горизонт","Уют","Резервный"]

async function main() {
	await db.ready
	let password, summary
	await db.tx(async (t) => {
		await t.query("SELECT pg_advisory_xact_lock(415092003)")
		if (await t.prepare("SELECT value FROM settings WHERE key = ?").get(marker)) {
			console.log("Большой демонстрационный набор уже добавлен; повторов не создаю.")
			return
		}
		const originalUsers = (await t.query("SELECT id, username, role, password_hash FROM users ORDER BY id")).rows
		const admin = originalUsers.find((u) => u.role === "admin")
		assert.ok(admin, "Сначала создайте своего администратора")
		password = crypto.randomBytes(18).toString("base64url")
		const hash = await hashPassword(password)
		const statuses = {}
		for (const [stage, name, color] of [["expected","Забронировано","#5fc8ff"],["checked_in","Проживает","#1bd96a"],["checked_out","Выехал","#8593a3"],["cancelled","Отменено","#c27a89"]]) {
			let row = await t.prepare("SELECT id FROM statuses WHERE stage = ?").get(stage)
			if (!row) row = { id: (await t.prepare("INSERT INTO statuses (name,color,kind,stage) VALUES (?,?,'booking',?)").run(name,color,stage)).lastInsertRowid }
			statuses[stage] = row.id
		}
		let roomClass = await t.prepare("SELECT id FROM room_classes WHERE name = 'Четырёхместный'").get()
		if (!roomClass) roomClass = { id: (await t.prepare("INSERT INTO room_classes (name) VALUES ('Четырёхместный')").run()).lastInsertRowid }
		const hotelIds = [], roomIds = [], beds = []
		for (let h=0; h<12; h++) {
			const hotelId = (await t.prepare(`INSERT INTO hotels (name,location,settlement,address,check_in,check_out,latitude,longitude,description,rules)
				VALUES (?,?,?,?,?,?,?,?,?,?)`).run(`ДЕМО · ${hotelNames[h]}`,"Демонстрационный вахтовый посёлок",`Участок №${Math.floor(h/4)+1}`,`Тестовая улица, ${h+1}`,"14:00","12:00",String(52.3618+h*.004),String(115.5122+(h%4)*.006),"Вымышленная гостиница для проверки системы. Все данные демонстрационные.","Тихий час с 23:00 до 06:00. Курение в отведённых местах.")).lastInsertRowid
			hotelIds.push(hotelId)
			await t.query("INSERT INTO hotel_amenities (hotel_id,amenity_id) SELECT $1,id FROM amenities WHERE scope IN ('hotel','both')",[hotelId])
			for (const [name,kind,note] of [["Столовая","Питание","Завтрак 06:30–09:00, ужин 18:00–21:00"],["Магазин","Магазин","Демонстрационная точка на карте"],["Остановка транспорта","Транспорт","Отправление на смену в 07:30"]]) {
				await t.prepare("INSERT INTO places (hotel_id,name,kind,note,distance,latitude,longitude) VALUES (?,?,?,?,?,?,?)").run(hotelId,name,kind,note,"200 м",String(52.363+h*.004),String(115.514+(h%4)*.006))
			}
			for (const [kind,title,body] of [["schedule","Распорядок дня","Завтрак 06:30–09:00. Выезд на смену 07:30. Ужин 18:00–21:00."],["contacts","Обслуживание гостиницы","По бытовым вопросам обратитесь к дежурному. О поломке сообщите через раздел заявок."]]) {
				await t.prepare("INSERT INTO hotel_info_sections (hotel_id,kind,title,body) VALUES (?,?,?,?)").run(hotelId,kind,title,body)
			}
			for (let r=0; r<30; r++) {
				const floor = Math.floor(r/10)+1
				const roomId = (await t.prepare(`INSERT INTO rooms (hotel_id,class_id,number,floor,capacity,description,plan_x,plan_y,plan_w,plan_h)
					VALUES (?,?,?,?,4,?,?,?,?,?)`).run(hotelId,roomClass.id,String(floor*100+r%10+1),floor,"Демонстрационный четырёхместный номер. Кровати, шкафы, рабочий стол.",2+(r%5)*6,r%10<5?2:10,5,5)).lastInsertRowid
				roomIds.push(roomId)
				const created = await t.query("INSERT INTO beds (room_id,label) SELECT $1,'Место '||n FROM generate_series(1,4) n RETURNING id,room_id",[roomId])
				beds.push(...created.rows)
				await t.query("INSERT INTO room_amenities (room_id,amenity_id) SELECT $1,id FROM amenities WHERE scope IN ('room','both')",[roomId])
			}
			for (let floor=1;floor<=3;floor++) await t.prepare("INSERT INTO plan_shapes (hotel_id,floor,kind,label,x,y,w,h) VALUES (?,?,'corridor','Коридор',0,8,34,2)").run(hotelId,floor)
		}
		const people = Array.from({length:1200},(_,i)=>({full_name:`${surnames[i%30]} ${names[Math.floor(i/30)%12]} ${patronymics[Math.floor(i/360)%4]}`,tab_number:`DEMO-${String(i+1).padStart(5,"0")}`,company:companies[i%5],department:departments[i%6],position:positions[i%8]}))
		const residents = (await t.query(`INSERT INTO residents (full_name,tab_number,company,department,position,note,about)
			SELECT full_name,tab_number,company,department,position,'Демонстрационные данные: demo.large.v1','Вымышленный профиль для знакомства с системой.'
			FROM json_to_recordset($1::json) AS x(full_name text,tab_number text,company text,department text,position text)
			RETURNING id,tab_number,full_name`,[JSON.stringify(people)])).rows.sort((a,b)=>a.tab_number.localeCompare(b.tab_number))
		const accounts = residents.map((r,i)=>({resident_id:r.id,username:`demo.resident.${String(i+1).padStart(4,"0")}`,full_name:r.full_name}))
		await t.query(`INSERT INTO users (username,password_hash,full_name,role,resident_id,must_change_password)
			SELECT username,$2,full_name,'viewer',resident_id,1 FROM json_to_recordset($1::json) AS x(username text,full_name text,resident_id int)`,[JSON.stringify(accounts),hash])
		for (const [username,role,name] of [["demo.operator","editor","Демо · Оператор"],["demo.observer","observer","Демо · Наблюдатель"],["demo.maintenance","maintenance","Демо · Ремонтник"]]) {
			await t.prepare("INSERT INTO users (username,password_hash,full_name,role,must_change_password) VALUES (?,?,?,?,1)").run(username,hash,name,role)
		}
		// Номера последних двух гостиниц оставлены свободными для сценариев ремонта и новых броней.
		const bedFor = (i) => beds[(i*17)%1200].id
		let placements = 0
		const insertBookings = async (rows) => {
			await t.query(`INSERT INTO placements (bed_id,resident_id,status_id,stage,date_from,date_to,comment)
				SELECT bed_id,resident_id,status_id,stage,date_from,date_to,'Демонстрационная бронь: demo.large.v1'
				FROM json_to_recordset($1::json) AS x(bed_id int,resident_id int,status_id int,stage text,date_from text,date_to text)`,[JSON.stringify(rows)])
			placements += rows.length
		}
		const booking = (i,stage,from,to) => ({bed_id:bedFor(i),resident_id:residents[i].id,status_id:statuses[stage],stage,date_from:day(from),date_to:day(to)})
		for (let cycle=0;cycle<15;cycle++) await insertBookings(residents.map((_,i)=>booking(i,"checked_out",-720+cycle*30,-706+cycle*30)))
		const current = []
		for (let i=0;i<880;i++) {
			if (i<660) current.push(booking(i,"checked_in",-(i%20+1),i%25+1))
			else if (i<740) current.push(booking(i,"expected",0,14+i%15))
			else if (i<800) current.push(booking(i,"checked_in",-15,0))
			else if (i<820) current.push(booking(i,"checked_in",-18,-(i%3+1)))
			else if (i<840) current.push(booking(i,"expected",-(i%3+1),7))
			else current.push(booking(i,"expected",2+i%3,20))
		}
		await insertBookings(current)
		await insertBookings(residents.slice(0,600).map((_,i)=>booking(i,"expected",35+i%5,55+i%5)))
		await insertBookings(residents.slice(0,240).map((_,i)=>booking(i,"cancelled",1+i%8,15+i%8)))
		for (const roomId of roomIds.slice(300,312)) await t.prepare("INSERT INTO room_blocks (room_id,date_from,date_to,reason) VALUES (?,?,?,?)").run(roomId,day(-2),day(5),"ДЕМО · Замена сантехники и проверка электрики")
		const issueKinds = ["Освещение","Душ","Отопление","Замок двери","Розетка","Wi-Fi"]
		for (let i=0;i<240;i++) {
			const status = i<40?"Новая":i<120?"В работе":"Починено"
			const issueId = (await t.prepare("INSERT INTO room_issues (room_id,user_id,amenity_name,comment,status,created_at,closed_at) VALUES (?,?,?,?,?,?,?)").run(roomIds[i],admin.id,issueKinds[i%6],`ДЕМО · ${["Требуется осмотр оборудования","Нестабильная работа, проверить подключение","Просьба заменить неисправный элемент"][i%3]}`,status,`${day(-(i%14))} 08:30:00`,status==="Починено"?`${day(-1)} 15:00:00`:null)).lastInsertRowid
			for (const text of ["ДЕМО · Заявка зарегистрирована дежурным.","ДЕМО · Назначен мастер для осмотра.",status==="Починено"?"ДЕМО · Работы завершены, оборудование проверено.":"ДЕМО · Ожидается проверка на месте."]) await t.prepare("INSERT INTO issue_comments (issue_id,user_id,text) VALUES (?,?,?)").run(issueId,admin.id,text)
		}
		for (let i=0;i<360;i++) await t.prepare("INSERT INTO reviews (hotel_id,room_id,resident_id,rating,text,created_at) VALUES (?,?,?,?,?,?)").run(hotelIds[Math.floor(i/30)],i%3?roomIds[i]:null,residents[i].id,3+i%3,["ДЕМО · В номере тепло, постельное бельё чистое.","ДЕМО · Удобно добираться на смену, столовая рядом.","ДЕМО · Нужна более стабильная связь Wi-Fi."][i%3],`${day(-(i%90))} 19:00:00`)
		for (let i=0;i<48;i++) await t.prepare("INSERT INTO announcements (hotel_id,title,body,pinned,created_by,created_at) VALUES (?,?,?,?,?,?)").run(i%4?hotelIds[i%12]:null,`ДЕМО · ${["График уборки","Выезд транспорта","Проверка оборудования","Распорядок столовой"][i%4]}`,"Это демонстрационное объявление. Реальных работ и изменений расписания оно не назначает.",i%12===0?1:0,admin.id,`${day(-(i%20))} 09:00:00`)
		assert.equal(hotelIds.length,12); assert.equal(roomIds.length,360); assert.equal(beds.length,1440); assert.equal(residents.length,1200); assert.equal(placements,19720)
		assert.equal((await t.query("SELECT count(*)::int n FROM users WHERE resident_id=ANY($1::int[])",[residents.map(r=>r.id)])).rows[0].n,1200)
		assert.deepEqual((await t.query("SELECT id,username,role,password_hash FROM users WHERE id=ANY($1::int[]) ORDER BY id",[originalUsers.map(u=>u.id)])).rows,originalUsers)
		summary = { hotels:12,rooms:360,beds:1440,residents:1200,residentAccounts:1200,staffAccounts:3,placements,repairs:12,issues:240,comments:720,reviews:360,announcements:48 }
		await t.prepare("INSERT INTO settings (key,value) VALUES (?,?)").run(marker,JSON.stringify({created_at:new Date().toISOString(),...summary}))
	})
	if (summary) {
		const file = path.join(process.env.DEMO_OUTPUT_DIR || path.join(__dirname,"../docs"),"demo-access.txt")
		fs.mkdirSync(path.dirname(file),{recursive:true})
		fs.writeFileSync(file,`Демонстрационные аккаунты. Ваш администратор не изменён.\n\nОператор: demo.operator\nНаблюдатель: demo.observer\nРемонтник: demo.maintenance\nПроживающие: demo.resident.0001 — demo.resident.1200\n\nВременный пароль для демонстрационных аккаунтов: ${password}\nУ проживающих при первом входе запрашивается смена пароля.\n`,{mode:0o600})
		console.log(JSON.stringify(summary,null,2))
		console.log("Доступы сохранены в " + file)
	}
}
main().catch((e)=>{ console.error(e); process.exitCode=1 }).finally(()=>db.close())

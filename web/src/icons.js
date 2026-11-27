// Каталог иконок удобств: значение в БД → имя иконки в Icon.vue, русская подпись и синонимы для умного поиска.
export const AMENITY_ICONS = [
	// Связь и техника
	{ value: "wifi", icon: "wifi", label: "Wi-Fi", keywords: "интернет сеть роутер вайфай internet" },
	{ value: "tv", icon: "tv", label: "Телевизор", keywords: "тв экран кино каналы smart tv" },
	{ value: "plug", icon: "plug", label: "Розетка", keywords: "электричество питание удлинитель 220в socket power" },
	{ value: "charger", icon: "battery-charging", label: "Зарядка / USB", keywords: "аккумулятор телефон зарядное usb powerbank" },
	{ value: "laptop", icon: "laptop", label: "Компьютер / ПК", keywords: "ноутбук рабочее место монитор pc" },
	{ value: "phone", icon: "phone", label: "Телефон", keywords: "связь звонок ресепшн комендант" },
	{ value: "printer", icon: "printer", label: "Принтер / печать", keywords: "сканер ксерокс документы бумага" },
	{ value: "music", icon: "music", label: "Музыка / колонка", keywords: "радио звук аудио колонки" },
	{ value: "headphones", icon: "headphones", label: "Наушники / тишина", keywords: "звук аудио гарнитура" },
	{ value: "video", icon: "video", label: "Проектор / видео", keywords: "кинозал экран презентация" },

	// Кухня и вода
	{ value: "utensils", icon: "utensils", label: "Питание / столовая", keywords: "еда кухня обед ужин завтрак кафе" },
	{ value: "fridge", icon: "refrigerator", label: "Холодильник", keywords: "морозилка холод продукты минибар" },
	{ value: "coffee", icon: "coffee", label: "Чайник / кофе", keywords: "чай кофеварка кипяток кружка горячее" },
	{ value: "microwave", icon: "microwave", label: "Микроволновка", keywords: "свч разогрев еда печь" },
	{ value: "flame", icon: "flame", label: "Плита / готовка", keywords: "газ электроплита кухня огонь духовка" },
	{ value: "water", icon: "cup-soda", label: "Кулер / вода", keywords: "питьевая фильтр напитки стакан" },
	{ value: "kitchen", icon: "chef-hat", label: "Кухня / посуда", keywords: "готовка тарелки кастрюли повар" },

	// Ванная, стирка и гигиена
	{ value: "shower", icon: "droplet", label: "Душ / вода", keywords: "санузел ванная горячая вода кран туалет" },
	{ value: "bath", icon: "bath", label: "Ванна", keywords: "санузел джакузи купание вода" },
	{ value: "washer", icon: "washing-machine", label: "Стирка", keywords: "стиральная машина прачечная белье" },
	{ value: "wind", icon: "wind", label: "Сушилка / фен", keywords: "сушка белья фен обдув вентиляция" },
	{ value: "iron", icon: "shirt", label: "Утюг / глажка", keywords: "одежда гладильная доска вешалка шкаф" },
	{ value: "towels", icon: "layers", label: "Полотенца / бельё", keywords: "постельное смена белья текстиль" },
	{ value: "cleaning", icon: "spray-can", label: "Уборка", keywords: "клининг чистота горничная мыло" },
	{ value: "sparkles", icon: "sparkles", label: "Зеркало / уют", keywords: "косметика гигиена чистота блеск" },
	{ value: "sauna", icon: "thermometer", label: "Баня / сауна", keywords: "парная тепло жар обогрев" },

	// Комфорт, климат и мебель
	{ value: "sofa", icon: "armchair", label: "Мебель / отдых", keywords: "диван кресло гостиная зона отдыха" },
	{ value: "bed", icon: "bed", label: "Кровать / спальное", keywords: "матрас подушка одеяло сон" },
	{ value: "wardrobe", icon: "archive", label: "Шкаф / хранение", keywords: "тумбочка ящик полка вещи багаж" },
	{ value: "desk", icon: "lamp-desk", label: "Рабочий стол", keywords: "письменный стол лампа учеба" },
	{ value: "lamp", icon: "lamp", label: "Освещение / лампа", keywords: "свет ночник бра светильник" },
	{ value: "snow", icon: "snowflake", label: "Кондиционер", keywords: "охлаждение холод сплит климат" },
	{ value: "fan", icon: "fan", label: "Вентилятор", keywords: "воздух вытяжка обдув прохлада" },
	{ value: "sun", icon: "sun", label: "Балкон / окно", keywords: "лоджия светлый вид улица терраса" },
	{ value: "moon", icon: "moon", label: "Шторы / ночной отдых", keywords: "блэкаут темнота сон тишина" },
	{ value: "clock", icon: "clock", label: "Часы / круглосуточно", keywords: "24/7 будильник время расписание" },
	{ value: "book", icon: "book", label: "Библиотека / книги", keywords: "чтение журналы отдых" },
	{ value: "gamepad", icon: "gamepad", label: "Досуг / игры", keywords: "настольные приставка бильярд теннис развлечения" },

	// Безопасность, медицина и правила
	{ value: "safe", icon: "vault", label: "Сейф", keywords: "ценности хранение замок защита" },
	{ value: "key", icon: "key", label: "Ключ / замок", keywords: "доступ карта электронный дверь" },
	{ value: "door", icon: "door-open", label: "Отдельный вход", keywords: "дверь выход балкон" },
	{ value: "security", icon: "shield-check", label: "Охрана / КПП", keywords: "безопасность пропуск защита" },
	{ value: "cctv", icon: "cctv", label: "Видеонаблюдение", keywords: "камеры охрана безопасность" },
	{ value: "medkit", icon: "heart-pulse", label: "Аптечка / медпункт", keywords: "врач медицина здоровье помощь" },
	{ value: "doctor", icon: "stethoscope", label: "Медосмотр", keywords: "врач доктор больница фельдшер" },
	{ value: "fire", icon: "fire-extinguisher", label: "Пожарная защита", keywords: "огнетушитель сигнализация безопасность" },
	{ value: "nosmoke", icon: "cigarette-off", label: "Не курить", keywords: "запрет курения без дыма" },
	{ value: "smoke", icon: "cigarette", label: "Курилка", keywords: "место для курения сигареты" },
	{ value: "quiet", icon: "volume-x", label: "Тихая зона", keywords: "тишина шумоизоляция покой" },
	{ value: "dnd", icon: "bell-off", label: "Не беспокоить", keywords: "тишина отдых" },

	// Спорт, транспорт и территория
	{ value: "dumbbell", icon: "dumbbell", label: "Спортзал", keywords: "тренажерка фитнес спорт гантели" },
	{ value: "pool", icon: "waves", label: "Бассейн / вода", keywords: "плавание спа купель" },
	{ value: "car", icon: "car", label: "Парковка", keywords: "стоянка авто машина гараж" },
	{ value: "bus", icon: "bus", label: "Трансфер / вахтовка", keywords: "автобус развозка транспорт остановка" },
	{ value: "bike", icon: "bike", label: "Велопарковка", keywords: "велосипед прокат спорт" },
	{ value: "shop", icon: "shopping-bag", label: "Магазин / буфет", keywords: "покупки продукты ларек" },
	{ value: "atm", icon: "credit-card", label: "Банкомат / оплата", keywords: "карта терминал деньги" },
	{ value: "mail", icon: "mail", label: "Почта / посылки", keywords: "доставка корреспонденция" },
	{ value: "elevator", icon: "arrow-up-down", label: "Лифт", keywords: "подъемник этаж" },
	{ value: "access", icon: "accessibility", label: "Пандус / доступность", keywords: "безбарьерная среда" },
	{ value: "nature", icon: "trees", label: "Зона барбекю / лес", keywords: "мангал беседка природа прогулка" },
	{ value: "umbrella", icon: "umbrella", label: "Навес / беседка", keywords: "отдых улица дождь" },
	{ value: "pets", icon: "paw-print", label: "С питомцами", keywords: "животные собака кот" },
	{ value: "trash", icon: "trash", label: "Утилизация / урна", keywords: "мусор вывоз сортировка" },
	{ value: "dot", icon: "dot", label: "Другое", keywords: "общее точка прочее" },
]

export const amenityIconMap = Object.fromEntries(AMENITY_ICONS.map((i) => [i.value, i.icon]))

export const placeIconMap = {
	Питание: "utensils",
	Магазин: "shopping-bag",
	Медицина: "heart-pulse",
	default: "map-pin",
}

export function amenityIcon(name) {
	return amenityIconMap[name] || name || "dot"
}
export function placeIcon(kind) {
	return placeIconMap[kind] || placeIconMap.default
}

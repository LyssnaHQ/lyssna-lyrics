import {
  AE, AF, AM, AR, AS, AT, AU, AZ, BD, BE, BG, BR, BT, CA, CH, CL,
  CN, CO, CR, CV, CZ, DE, DK, DO, EE, ES, FI, FJ, FR, GB, GE, GH,
  GL, GR, GU, HK, HU, ID, IE, IN, IR, IS, IT, JM, JP, KE, KH, KI,
  KR, LK, LT, LV, MH, MM, MV, MX, MY, NC, NG, NL, NO, NP, NU, NZ,
  OM, PE, PF, PG, PH, PK, PL, PR, PT, QA, RO, RU, SA, SE, SG, SN,
  TH, TO, TR, TW, UA, US, UY, UZ, VE, VN, WS, ZA,
} from "country-flag-icons/react/3x2";

export type Place = { name: string; Flag?: typeof US };
const hour = 3_600_000;

// Resolve each zone once on New Year's Day, including southern summer time.
const cities: [string, typeof US, ...string[]][] = [
  ["Pacific/Kiritimati", KI, "Kiritimati", "Tabuaeran", "Teraina", "Banana", "Tabwakea"],
  ["Pacific/Chatham", NZ, "Chatham Islands", "Waitangi", "Te One", "Ōwenga", "Kaingaroa", "Pitt Island"],
  ["Pacific/Auckland", NZ, "Auckland", "Wellington", "Christchurch", "Queenstown", "Dunedin", "Hamilton", "Rotorua", "Tauranga", "Napier", "Nelson"],
  ["Pacific/Apia", WS, "Apia"],
  ["Pacific/Tongatapu", TO, "Nuku'alofa"],
  ["Pacific/Fiji", FJ, "Suva", "Nadi", "Lautoka", "Labasa", "Savusavu"],
  ["Pacific/Tarawa", KI, "Tarawa"],
  ["Pacific/Majuro", MH, "Majuro", "Ebeye"],
  ["Australia/Sydney", AU, "Sydney", "Canberra", "Newcastle", "Wollongong"],
  ["Australia/Melbourne", AU, "Melbourne", "Geelong", "Ballarat", "Bendigo"],
  ["Australia/Hobart", AU, "Hobart", "Launceston"],
  ["Pacific/Noumea", NC, "Nouméa"],
  ["Australia/Adelaide", AU, "Adelaide", "Port Lincoln", "Mount Gambier", "Whyalla", "Port Augusta", "Port Pirie", "Victor Harbor", "Murray Bridge"],
  ["Australia/Brisbane", AU, "Brisbane", "Gold Coast", "Cairns", "Townsville", "Mackay", "Rockhampton", "Toowoomba"],
  ["Pacific/Guam", GU, "Guam"],
  ["Pacific/Port_Moresby", PG, "Port Moresby"],
  ["Australia/Darwin", AU, "Darwin", "Alice Springs", "Katherine", "Palmerston", "Tennant Creek", "Nhulunbuy"],
  ["Asia/Tokyo", JP, "Tokyo", "Osaka", "Kyoto", "Sapporo", "Yokohama", "Nagoya", "Hiroshima", "Kobe", "Fukuoka", "Sendai", "Nara", "Nagasaki"],
  ["Asia/Seoul", KR, "Seoul", "Busan", "Incheon", "Daegu", "Daejeon"],
  ["Australia/Eucla", AU, "Eucla", "Mundrabilla", "Madura", "Border Village"],
  ["Asia/Shanghai", CN, "Shanghai", "Beijing", "Shenzhen", "Guangzhou"],
  ["Asia/Singapore", SG, "Singapore"],
  ["Asia/Hong_Kong", HK, "Hong Kong"],
  ["Asia/Taipei", TW, "Taipei", "Kaohsiung", "Taichung"],
  ["Asia/Kuala_Lumpur", MY, "Kuala Lumpur"],
  ["Asia/Manila", PH, "Manila", "Cebu", "Davao"],
  ["Australia/Perth", AU, "Perth", "Fremantle", "Bunbury", "Broome"],
  ["Asia/Bangkok", TH, "Bangkok", "Chiang Mai", "Phuket", "Pattaya", "Chiang Rai"],
  ["Asia/Jakarta", ID, "Jakarta", "Bandung", "Surabaya"],
  ["Asia/Ho_Chi_Minh", VN, "Ho Chi Minh City", "Hanoi"],
  ["Asia/Phnom_Penh", KH, "Phnom Penh"],
  ["Asia/Yangon", MM, "Yangon", "Mandalay", "Naypyidaw", "Bagan", "Bago", "Mawlamyine", "Taunggyi"],
  ["Asia/Dhaka", BD, "Dhaka", "Chattogram", "Khulna", "Sylhet", "Rajshahi"],
  ["Asia/Thimphu", BT, "Thimphu", "Paro", "Punakha"],
  ["Asia/Kathmandu", NP, "Kathmandu", "Pokhara", "Lalitpur", "Bhaktapur", "Biratnagar", "Bharatpur", "Butwal"],
  ["Asia/Kolkata", IN, "Mumbai", "Delhi", "Bengaluru", "Chennai", "Kolkata", "Hyderabad", "Pune", "Jaipur", "Ahmedabad"],
  ["Asia/Colombo", LK, "Colombo", "Kandy", "Galle", "Jaffna"],
  ["Asia/Karachi", PK, "Karachi", "Lahore", "Islamabad", "Peshawar", "Multan", "Faisalabad"],
  ["Asia/Tashkent", UZ, "Tashkent", "Samarkand", "Bukhara"],
  ["Indian/Maldives", MV, "Malé"],
  ["Asia/Kabul", AF, "Kabul", "Herat", "Kandahar", "Jalalabad", "Mazar-i-Sharif", "Bamyan"],
  ["Asia/Dubai", AE, "Dubai", "Abu Dhabi", "Sharjah"],
  ["Asia/Muscat", OM, "Muscat", "Salalah", "Sohar"],
  ["Asia/Tbilisi", GE, "Tbilisi", "Batumi", "Kutaisi"],
  ["Asia/Yerevan", AM, "Yerevan"],
  ["Asia/Baku", AZ, "Baku"],
  ["Asia/Tehran", IR, "Tehran", "Shiraz", "Isfahan", "Tabriz", "Mashhad", "Karaj", "Yazd", "Qom"],
  ["Europe/Moscow", RU, "Moscow", "Saint Petersburg"],
  ["Europe/Kaliningrad", RU, "Kaliningrad"],
  ["Europe/Istanbul", TR, "Istanbul", "Ankara", "Izmir"],
  ["Asia/Riyadh", SA, "Riyadh", "Jeddah"],
  ["Asia/Qatar", QA, "Doha", "Al Wakrah", "Al Khor"],
  ["Africa/Nairobi", KE, "Nairobi", "Mombasa", "Kisumu"],
  ["Europe/Helsinki", FI, "Helsinki", "Vaasa", "Turku", "Järvenpää", "Tampere", "Oulu", "Rovaniemi", "Espoo", "Vantaa", "Lahti", "Kuopio", "Jyväskylä", "Pori", "Joensuu", "Lappeenranta"],
  ["Europe/Athens", GR, "Athens", "Thessaloniki", "Patras", "Heraklion"],
  ["Europe/Tallinn", EE, "Tallinn", "Tartu", "Pärnu"],
  ["Europe/Riga", LV, "Riga", "Liepāja"],
  ["Europe/Vilnius", LT, "Vilnius", "Kaunas", "Klaipėda"],
  ["Europe/Bucharest", RO, "Bucharest", "Cluj-Napoca", "Timișoara"],
  ["Europe/Sofia", BG, "Sofia", "Varna", "Plovdiv"],
  ["Europe/Kiev", UA, "Kyiv", "Lviv"],
  ["Africa/Johannesburg", ZA, "Cape Town", "Johannesburg", "Durban", "Pretoria", "Gqeberha"],
  ["Europe/Prague", CZ, "Prague"],
  ["Europe/Paris", FR, "Paris", "Lyon", "Marseille", "Nice", "Toulouse", "Bordeaux"],
  ["Europe/Berlin", DE, "Berlin", "Hamburg", "Munich", "Cologne", "Frankfurt", "Stuttgart", "Dresden", "Leipzig"],
  ["Europe/Rome", IT, "Rome", "Milan", "Venice", "Naples", "Turin", "Florence"],
  ["Europe/Madrid", ES, "Madrid", "Barcelona", "Seville", "Valencia"],
  ["Europe/Stockholm", SE, "Stockholm", "Gothenburg", "Malmö", "Uppsala", "Linköping", "Örebro", "Kiruna"],
  ["Europe/Oslo", NO, "Oslo", "Bergen", "Trondheim", "Stavanger", "Tromsø"],
  ["Europe/Copenhagen", DK, "Copenhagen", "Aarhus", "Odense", "Aalborg"],
  ["Europe/Amsterdam", NL, "Amsterdam", "Rotterdam"],
  ["Europe/Brussels", BE, "Brussels"],
  ["Europe/Vienna", AT, "Vienna", "Salzburg", "Innsbruck"],
  ["Europe/Zurich", CH, "Zurich", "Geneva"],
  ["Europe/Warsaw", PL, "Warsaw", "Kraków"],
  ["Europe/Budapest", HU, "Budapest"],
  ["Africa/Lagos", NG, "Lagos", "Abuja", "Ibadan"],
  ["Europe/London", GB, "London", "Manchester", "Edinburgh", "Cardiff", "Belfast", "Glasgow", "Liverpool", "Birmingham", "Bristol", "Leeds"],
  ["Europe/Lisbon", PT, "Lisbon", "Porto"],
  ["Europe/Dublin", IE, "Dublin", "Cork", "Galway", "Limerick"],
  ["Atlantic/Reykjavik", IS, "Reykjavík"],
  ["Africa/Accra", GH, "Accra", "Kumasi", "Tamale"],
  ["Africa/Dakar", SN, "Dakar"],
  ["Atlantic/Azores", PT, "Ponta Delgada", "Horta", "Angra do Heroísmo", "Ribeira Grande"],
  ["Atlantic/Cape_Verde", CV, "Praia", "Mindelo", "Santa Maria", "Espargos"],
  ["America/Nuuk", GL, "Nuuk", "Sisimiut", "Ilulissat", "Qaqortoq", "Maniitsoq", "Aasiaat"],
  ["America/Noronha", BR, "Fernando de Noronha"],
  ["America/Sao_Paulo", BR, "São Paulo", "Rio de Janeiro", "Brasília", "Salvador", "Recife", "Fortaleza", "Curitiba", "Porto Alegre"],
  ["America/Argentina/Buenos_Aires", AR, "Buenos Aires", "Córdoba", "Rosario", "Mendoza"],
  ["America/Montevideo", UY, "Montevideo"],
  ["America/Santiago", CL, "Santiago", "Valparaíso"],
  ["America/St_Johns", CA, "St. John's", "Mount Pearl", "Corner Brook", "Gander", "Paradise", "Grand Falls-Windsor", "Conception Bay South"],
  ["America/Caracas", VE, "Caracas", "Maracaibo", "Barquisimeto"],
  ["America/Halifax", CA, "Halifax", "Dartmouth", "Truro", "Lunenburg"],
  ["America/Puerto_Rico", PR, "San Juan", "Ponce", "Mayagüez"],
  ["America/Santo_Domingo", DO, "Santo Domingo"],
  ["America/New_York", US, "New York", "Miami", "Boston", "Philadelphia", "Atlanta", "Washington, DC"],
  ["America/Toronto", CA, "Toronto", "Montreal", "Ottawa", "Québec"],
  ["America/Lima", PE, "Lima", "Cusco", "Arequipa"],
  ["America/Bogota", CO, "Bogotá", "Medellín"],
  ["America/Jamaica", JM, "Kingston"],
  ["America/Chicago", US, "Chicago", "Dallas", "Austin", "Houston", "Nashville", "New Orleans", "Minneapolis", "Milwaukee", "Memphis"],
  ["America/Mexico_City", MX, "Mexico City", "Guadalajara"],
  ["America/Winnipeg", CA, "Winnipeg", "Brandon", "Thompson"],
  ["America/Costa_Rica", CR, "San José"],
  ["America/Denver", US, "Denver", "Salt Lake City", "Boulder", "Colorado Springs", "Fort Collins"],
  ["America/Phoenix", US, "Phoenix", "Tucson"],
  ["America/Edmonton", CA, "Edmonton", "Calgary"],
  ["America/Los_Angeles", US, "Los Angeles", "Seattle", "San Francisco", "Las Vegas", "Portland", "San Diego", "Sacramento"],
  ["America/Vancouver", CA, "Vancouver", "Victoria", "Kelowna", "Kamloops"],
  ["America/Tijuana", MX, "Tijuana"],
  ["America/Anchorage", US, "Anchorage", "Fairbanks", "Juneau", "Sitka", "Ketchikan", "Kodiak", "Nome", "Seward"],
  ["Pacific/Marquesas", PF, "Taiohae", "Atuona", "Hakahau", "Taipivai", "Omoa", "Hanavave"],
  ["Pacific/Honolulu", US, "Honolulu", "Hilo", "Kailua", "Kahului", "Kona", "Līhuʻe"],
  ["Pacific/Tahiti", PF, "Papeete", "Faaa", "Punaauia"],
  ["Pacific/Pago_Pago", AS, "Pago Pago", "Tafuna", "Leone", "Fagatogo"],
  ["Pacific/Niue", NU, "Alofi", "Avatele", "Hakupu", "Mutalau"],
  ["Etc/GMT+12", US, "Baker Island", "Howland Island"],
];

export function worldMidnights(year: number, utc: number) {
  if (!utc) return [];
  const groups = new Map<number, Place[][]>();
  for (const [timeZone, Flag, ...names] of cities) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
        .formatToParts(Date.UTC(year, 0, 1));
      const offset = parts.find(part => part.type === "timeZoneName")?.value;
      if (!offset) continue;
      const instant = Date.parse(year + "-01-01T00:00:00" + (offset.slice(3) || "Z"));
      if (!Number.isFinite(instant)) continue;
      const time = utc + (instant - Date.UTC(year, 0, 1));
      const places = groups.get(time) ?? [];
      places.push(names.map(name => ({ name, Flag })));
      groups.set(time, places);
    } catch {
      // Older Spotify runtimes may lack an individual IANA zone.
    }
  }
  // Preserve hourly celebrations even if the runtime lacks a zone.
  for (let offset = 14; offset >= -12; offset--) {
    const time = utc - offset * hour;
    if (!groups.has(time)) groups.set(time, [[{ name: "UTC" + (offset >= 0 ? "+" : "") + offset }]]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([time, zones]) => {
    // Each zone's best-known city comes first, then each one's second.
    const longest = Math.max(...zones.map(zone => zone.length));
    const places = Array.from({ length: longest }, (_, i) => zones.flatMap(zone => zone[i] ?? [])).flat();
    return { time, places };
  });
}

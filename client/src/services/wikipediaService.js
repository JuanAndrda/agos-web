// wikipediaService.js: gets a crop's photo and short description from the Wikipedia API.
// Like the Dog API in our class activity, React calls it directly: no key and no server needed.
// Endpoint: GET https://en.wikipedia.org/api/rest_v1/page/summary/<page title>

// Many of our crop names are not Wikipedia page titles, so we say which page to use.
// Crops that are not in this list use their own name ("Tomato" -> the "Tomato" page).
// A crop with no Wikipedia page or photo just shows its first letter. All titles were
// checked on 2026-11-20.
const WIKI_TITLES = {
  // Fruit vegetables
  Eggplant: "Eggplant",
  Ampalaya: "Momordica charantia", // bitter gourd
  Squash: "Calabaza", // kalabasa
  Upo: "Calabash", // bottle gourd
  Patola: "Luffa acutangula",
  "Banana blossom": "Banana blossom",
  // Leafy vegetables
  Pechay: "Bok choy",
  Kangkong: "Ipomoea aquatica", // water spinach
  Alugbati: "Basella alba",
  Malunggay: "Moringa oleifera",
  Saluyot: "Corchorus olitorius",
  "Camote tops": "Sweet potato",
  Mustard: "Brassica juncea",
  "Chili leaves": "Capsicum frutescens",
  // Root crops
  Carrots: "Carrot",
  Camote: "Sweet potato",
  Ubi: "Dioscorea alata",
  Gabi: "Taro",
  // Condiments
  Onion: "Red onion",
  "Spring onion": "Scallion",
  "Siling labuyo": "Siling labuyo",
  Leeks: "Leek",
  // Beans
  Sitao: "Yardlong bean",
  "Snap beans": "Green bean",
  Sigarilyas: "Winged bean",
  Kadios: "Pigeon pea",
  Mongo: "Mung bean",
  Patani: "Lima bean",
  // Fruits
  Atis: "Sugar-apple",
  Guyabano: "Soursop",
  Chico: "Sapodilla",
  "Dragon fruit": "Pitaya",
  Duhat: "Syzygium cumini",
  "Ripe jackfruit": "Jackfruit",
  Marang: "Artocarpus odoratissimus",
  Tambis: "Syzygium aqueum",
  Camachile: "Pithecellobium dulce",
  Orange: "Orange (fruit)",
  Sineguelas: "Spondias purpurea",
  Starapple: "Chrysophyllum cainito",
  "Honeydew melon": "Honeydew (melon)",
  Mandarin: "Mandarin orange",
  Mangosteen: "Purple mangosteen",
  Lanzones: "Lansium parasiticum",
  Canistel: "Pouteria campechiana",
};

// ---- Dec 3 (speed): remember Wikipedia's answers ----
// Before, EVERY page asked Wikipedia again for every crop photo. Now we remember each answer:
//   1. in memory (the "saved" object), while the tab is open, and
//   2. in the browser's localStorage for 7 days, so the next visit needs no Wikipedia request.
// Crop photos almost never change, so a 7-day-old answer is fine.
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
const saved = {}; // title -> a Promise of the info (so 2 pages asking at once share ONE request)

function readStored(title) {
  try {
    const stored = JSON.parse(localStorage.getItem("agos-wiki-" + title));
    if (stored && Date.now() - stored.at < SEVEN_DAYS) return stored;
  } catch {
    // broken or blocked localStorage: just ask Wikipedia
  }
  return null;
}

function store(title, info) {
  try {
    localStorage.setItem("agos-wiki-" + title, JSON.stringify({ at: Date.now(), info: info }));
  } catch {
    // the browser storage is full or blocked: it still works, just without remembering
  }
}

// Wikipedia's photo addresses end with the width, like ".../320px-Tomato_je.jpg".
// sizedPhoto() asks for another width: 250 px for small thumbnails, 500 px for big pictures.
// It never asks for more than the original photo has (Wikipedia can't make a photo bigger).
export function sizedPhoto(info, width) {
  if (!info || !info.photo) return "";
  if (info.originalWidth && info.originalWidth <= width) return info.original || info.photo;
  return info.photo.replace(/\/\d+px-([^/]+)$/, `/${width}px-$1`);
}

// Returns { title, description, photo, original, originalWidth, link }, or null if Wikipedia
// has no page for it
export function getCropInfo(cropName) {
  const title = WIKI_TITLES[cropName] || cropName;
  if (saved[title]) return saved[title]; // asked already while this tab is open
  const stored = readStored(title);
  if (stored) {
    saved[title] = Promise.resolve(stored.info);
    return saved[title];
  }
  saved[title] = askWikipedia(title).catch((err) => {
    delete saved[title]; // a failure is not remembered, so the next page can try again
    throw err;
  });
  return saved[title];
}

async function askWikipedia(title) {
  const url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title);

  let response;
  try {
    response = await fetch(url, { method: "GET" });
  } catch {
    throw new Error("We can't reach Wikipedia right now. Check your internet connection.");
  }

  // Check the status code, like in the Dog API activity
  if (response.status === 404) {
    store(title, null);
    return null; // 404 Not Found: Wikipedia has no page with that title
  }
  if (!response.ok) {
    // response.ok is true for any 2xx code. Anything else (like 500) is a problem.
    throw new Error("Wikipedia isn't answering right now. Please try again.");
  }

  // 200 OK: read the JSON. Wikipedia sends a lot; we keep only what we show.
  const data = await response.json();
  const info = {
    title: data.title,
    description: data.extract,
    photo: data.thumbnail ? data.thumbnail.source : "", // some pages have no photo
    original: data.originalimage ? data.originalimage.source : "",
    originalWidth: data.originalimage ? data.originalimage.width : 0,
    link: data.content_urls ? data.content_urls.desktop.page : "",
  };
  store(title, info);
  return info;
}

// Gets the photos of many crops and returns them like
// { Tomato: "https://upload.wikimedia.org/...", ... }. Used by Home, Market Prices, the Marketplace
// and My Listings. With about 100 crops, asking one by one would take too long, so:
//   1. we ask for each Wikipedia PAGE only once (the 3 papayas share the "Papaya" page), and
//   2. Promise.all sends those requests at the same time and waits until all of them are back.
// If one photo fails, we just skip it, so that card shows a letter and the rest still work.
// "width" (Dec 3): how wide the photos should be. 250 px for small thumbnails (Orders, Demand),
// 330 px for cards (the default), 500 px for the big pictures on Home.
export async function getCropPhotos(crops, width = 330) {
  // 1. The different page titles we need, like ["Tomato", "Papaya", ...]
  const titles = [];
  for (const crop of crops) {
    const title = WIKI_TITLES[crop] || crop;
    if (!titles.includes(title)) titles.push(title);
  }

  // 2. Ask Wikipedia for all of them at the same time
  const results = await Promise.all(
    titles.map((title) =>
      getCropInfo(title).catch((err) => {
        console.error("No photo for " + title, err);
        return null; // this one failed, the others still count
      })
    )
  );

  // 3. Give every crop the photo of its page
  const photos = {};
  for (const crop of crops) {
    const info = results[titles.indexOf(WIKI_TITLES[crop] || crop)];
    if (info && info.photo) photos[crop] = sizedPhoto(info, width);
  }
  return photos;
}

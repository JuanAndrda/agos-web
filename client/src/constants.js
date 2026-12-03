// constants.js: fixed lists the forms and filters use. Choosing from a list instead of typing
// prevents spelling mistakes (for example "Santa Barbara" vs "Sta. Barbara"). At the bottom: one small helper for showing prices.

// The crops are NOT here any more: there are 70 or more of them, so they live in ONE place, the
// server's crop catalog (server/crops.js). React gets them with GET /api/crops (cropsService.js).

// Iloilo Province: 42 towns, Passi City and Iloilo City (same list as our Agos app)
export const TOWNS = [
  "Ajuy", "Alimodian", "Anilao", "Badiangan", "Balasan", "Banate",
  "Barotac Nuevo", "Barotac Viejo", "Batad", "Bingawan", "Cabatuan", "Calinog",
  "Carles", "Concepcion", "Dingle", "Dueñas", "Dumangas", "Estancia",
  "Guimbal", "Igbaras", "Janiuay", "Lambunao", "Leganes", "Lemery",
  "Leon", "Maasin", "Miagao", "Mina", "New Lucena", "Oton",
  "Pavia", "Pototan", "San Dionisio", "San Enrique", "San Joaquin", "San Miguel",
  "San Rafael", "Santa Barbara", "Sara", "Tigbauan", "Tubungan", "Zarraga",
  "Passi City", "Iloilo City",
];

// Writes a price the way people in the Philippines read it: 1500 -> "1,500.00"
// (add "₱" in front where you use it). Used on Market Prices, Crop Details and the listing cards.
export function formatPeso(amount) {
  return Number(amount).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// The address of a crop's Crop Details page. encodeURIComponent() makes spaces and brackets
// safe in a URL: "Dragon fruit" -> "/crops/Dragon%20fruit". React Router turns it back.
export function cropLink(cropName) {
  return "/crops/" + encodeURIComponent(cropName);
}

// Dec 2: true when the farmer gave a listing its own title (not empty, and not just the crop
// name). Then the title is the heading and the crop name is shown under it. Listings posted
// before titles existed show the crop name as the heading instead.
export function hasOwnTitle(listing) {
  return Boolean(listing.title) && listing.title.toLowerCase() !== listing.crop.toLowerCase();
}

// ---- Dec 3: kilos with decimals ----
// Kilos may be like 1.5, 2.25 or 0.75 (at most 2 decimal places). The server checks the same
// rule (server/kilos.js). Gives back an error message, or "" when the number is OK.
// The kilo boxes use step="any": the arrows add or take away 1 kg, and typing 1.5 or 2.25 still works.
export function kilosProblem(value, max = 100000) {
  const kg = Number(value);
  if (value === "" || value === null || !Number.isFinite(kg) || kg <= 0) return "Enter kilos more than 0, like 5 or 1.5.";
  if (kg > max) return `That's more than ${max.toLocaleString("en-PH")} kg.`;
  if (Math.abs(kg * 100 - Math.round(kg * 100)) > 1e-6) return "Use at most 2 decimal places, like 1.25 kg.";
  return "";
}

// Rounds to 2 decimal places, so 0.1 + 0.2 shows 0.3 and not 0.30000000000000004
export function roundTwo(value) {
  return Math.round(value * 100) / 100;
}

// ---- Dec 3: pickup places and payment methods (the same lists as server/pickup.js) ----
export const PAYMENT_METHODS = ["Cash on pickup", "GCash", "Maya", "Bank transfer"];
export const OTHER_PLACE = "Other place (see pickup notes)";
export function pickupPlaces(town) {
  const t = town || "the town";
  return [`My farm in ${t}`, `${t} public market`, `${t} plaza`, `${t} municipal hall`, `Barangay hall in ${t}`, OTHER_PLACE];
}

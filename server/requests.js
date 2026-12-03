// requests.js: buyer requests, also called "crop demand" (added Dec 3).
// A buyer posts what they NEED ("I need 50 kg of Tomato in Oton by Dec 10, up to ₱60/kg").
// Farmers see all open requests on their Demand page, so they know which crops are wanted,
// and they can answer with a message or an offer (see messages.js).
//
// Endpoints (the same 4 HTTP methods as listings):
//   GET    /api/requests        -> the open requests (everyone logged in; farmers use it most)
//   GET    /api/requests/mine   -> my own requests, open and closed (buyers)
//   POST   /api/requests        -> post a new request (buyers)
//   PATCH  /api/requests/:id    -> edit my request, or close / open it again (the buyer who posted it)
//   DELETE /api/requests/:id    -> delete my request (the buyer who posted it)
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, requireBuyer } from "./auth.js";
import { findCrop } from "./crops.js";
import { tellPages } from "./live.js";
import { notify, peso } from "./notifications.js";
import { isKilos, KILOS_ERROR, roundTwo } from "./kilos.js";
import { personInfo } from "./profile.js";

const router = express.Router();

// The only fields a buyer may send. Anything else, like buyerId, is ignored.
const FIELDS = ["crop", "quantityKg", "maxPricePerKg", "town", "neededBy", "notes", "status"];

function pickFields(body) {
  const fields = {};
  for (const name of FIELDS) {
    if (body[name] !== undefined) fields[name] = body[name];
  }
  if ("quantityKg" in fields) fields.quantityKg = Number(fields.quantityKg);
  // The highest price is optional: empty means "no limit", saved as null
  if ("maxPricePerKg" in fields) {
    fields.maxPricePerKg = fields.maxPricePerKg === "" || fields.maxPricePerKg === null ? null : Number(fields.maxPricePerKg);
  }
  if (typeof fields.town === "string") fields.town = fields.town.trim();
  if (typeof fields.notes === "string") fields.notes = fields.notes.trim();
  return fields;
}

// Checks every field that was sent. Gives back a list of problems (empty = OK).
function findProblems(f) {
  const problems = [];
  if ("crop" in f && !(typeof f.crop === "string" && findCrop(f.crop) && findCrop(f.crop).name === f.crop)) {
    problems.push("Choose a crop from our crop list.");
  }
  if ("quantityKg" in f && !isKilos(f.quantityKg)) {
    problems.push("Quantity must be more than 0 kg and at most 100,000 kg, with at most 2 decimal places.");
  }
  if ("maxPricePerKg" in f && f.maxPricePerKg !== null && !(f.maxPricePerKg > 0 && f.maxPricePerKg <= 10000)) {
    problems.push("Highest price must be more than ₱0 and at most ₱10,000 per kg, or left empty.");
  }
  if ("town" in f && (typeof f.town !== "string" || f.town === "" || f.town.length > 50)) {
    problems.push("Choose the town where you need the crop.");
  }
  if ("neededBy" in f && (typeof f.neededBy !== "string" || (f.neededBy !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(f.neededBy)))) {
    problems.push("Needed-by date must look like 2026-12-10, or be left empty.");
  }
  if ("notes" in f && (typeof f.notes !== "string" || f.notes.length > 200)) {
    problems.push("Notes can be up to 200 characters.");
  }
  if ("status" in f && !["open", "closed"].includes(f.status)) {
    problems.push('Status must be "open" or "closed".');
  }
  return problems;
}

// Today as text, like "2026-12-03" (Philippine time), to compare with neededBy
function todayText() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // en-CA writes YYYY-MM-DD
}

// A request is "expired" when its needed-by date has passed
function isExpired(request) {
  return Boolean(request.neededBy) && request.neededBy < todayText();
}

function toJson(doc) {
  const data = doc.data();
  const request = { id: doc.id, ...data, createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null };
  request.expired = isExpired(request);
  return request;
}

function newestFirst(list) {
  return list.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

// Every farmer's Demand page and every buyer's dashboard may show requests, so a change to a
// request tells "requests" pages to reload (the same idea as live/listings, see live.js).
async function tellRequestPages(buyerId) {
  await tellPages([buyerId], false);
  try {
    await adminDb.collection("live").doc("requests").set({ at: FieldValue.serverTimestamp() });
  } catch (error) {
    console.error("Could not send the requests signal:", error.message);
  }
}

router.use((req, res, next) => {
  if (!adminDb) {
    return res.status(503).json({ error: "Requests are off because our server has no Firebase key yet." }); // 503
  }
  next();
});

// ---- GET /api/requests: the open requests, newest first ----
// Optional: ?crop=Tomato shows only one crop. For a farmer, each request also says
// "youSellThis": true when the farmer has a listing of that crop, so the page can put those first.
router.get("/", requireLogin, async (req, res) => {
  const crop = String(req.query.crop || "");
  try {
    const snapshot = await adminDb.collection("requests").where("status", "==", "open").get();
    let requests = snapshot.docs.map(toJson).filter((r) => !r.expired); // expired ones are hidden
    if (crop) requests = requests.filter((r) => r.crop === crop);

    let myCrops = [];
    if (req.user.role === "farmer") {
      const mine = await adminDb.collection("listings").where("ownerId", "==", req.user.uid).get();
      // Dec 3 night: only listings that are for sale with stock count, because only those can
      // be offered (Send offer on the Demand page)
      const forSale = mine.docs.map((doc) => doc.data()).filter((l) => l.status === "available" && l.quantityKg > 0);
      myCrops = [...new Set(forSale.map((l) => l.crop))];
    }
    for (const r of requests) r.youSellThis = myCrops.includes(r.crop);
    // The buyer's picture for the request details popup (personInfo remembers profiles for 5 minutes)
    const buyerIds = [...new Set(requests.map((r) => r.buyerId))];
    const people = await Promise.all(buyerIds.map((uid) => personInfo(uid)));
    for (const r of requests) r.buyerPhoto = people[buyerIds.indexOf(r.buyerId)].photoUrl;

    res.status(200).json(newestFirst(requests)); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the buyer requests. Please try again." }); // 500
  }
});

// ---- GET /api/requests/mine: my own requests, open and closed (buyers) ----
router.get("/mine", requireLogin, requireBuyer, async (req, res) => {
  try {
    const snapshot = await adminDb.collection("requests").where("buyerId", "==", req.user.uid).get();
    res.status(200).json(newestFirst(snapshot.docs.map(toJson))); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load your requests. Please try again." }); // 500
  }
});

// ---- POST /api/requests: post a new request (buyers) ----
router.post("/", requireLogin, requireBuyer, async (req, res) => {
  // 1. Build the request from the allowed fields. Missing fields start empty, so they fail the check.
  const request = {
    crop: "",
    quantityKg: 0,
    maxPricePerKg: null,
    town: "",
    neededBy: "",
    notes: "",
    ...pickFields(req.body || {}),
    status: "open", // a new request always starts open
  };
  // 2. Check it
  const problems = findProblems(request);
  if (request.neededBy && request.neededBy < todayText()) problems.push("The needed-by date can't be in the past.");
  if (problems.length > 0) {
    return res.status(400).json({ error: problems.join(" ") }); // 400 Bad Request
  }
  try {
    // 3. Save it. The server fills in the buyer from the checked token.
    const ref = await adminDb.collection("requests").add({
      ...request,
      buyerId: req.user.uid,
      buyerName: req.user.name || "",
      createdAt: FieldValue.serverTimestamp(),
    });
    await tellRequestPages(req.user.uid);
    // NOTIFICATIONS: the farmers who have this crop for sale right now hear about the request
    // (only them, so farmers don't get requests for crops they don't grow)
    // (.catch: if this search fails, the request is still posted, just without notifications)
    const sellers = await adminDb.collection("listings").where("crop", "==", request.crop).get().catch(() => ({ docs: [] }));
    const farmerIds = new Set(sellers.docs.filter((doc) => doc.data().status === "available").map((doc) => doc.data().ownerId));
    const price = request.maxPricePerKg ? `, up to ${peso(request.maxPricePerKg)}/kg` : "";
    await notify(
      [...farmerIds].map((farmerId) => ({
        userId: farmerId,
        key: `request_${ref.id}`,
        type: "request",
        title: "A buyer needs your crop",
        text: `${req.user.name || "A buyer"} needs ${request.quantityKg} kg ${request.crop} in ${request.town}${price}. Send them an offer.`,
        link: "/demand",
      }))
    );
    res.status(201).json(toJson(await ref.get())); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't post your request. Please try again." }); // 500
  }
});

// Reads one request and checks that it belongs to the person asking.
// Gives back { doc } or { status, error }.
async function findMyRequest(id, uid) {
  const doc = await adminDb.collection("requests").doc(id).get();
  if (!doc.exists) return { status: 404, error: "This request doesn't exist anymore." }; // 404
  if (doc.data().buyerId !== uid) return { status: 403, error: "You can only change your own requests." }; // 403
  return { doc: doc };
}

// ---- PATCH /api/requests/:id: edit my request, or close it ({ status: "closed" }) ----
router.patch("/:id", requireLogin, async (req, res) => {
  const changes = pickFields(req.body || {});
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: "Send at least one field to change." }); // 400
  }
  const problems = findProblems(changes);
  if (problems.length > 0) {
    return res.status(400).json({ error: problems.join(" ") }); // 400
  }
  try {
    const found = await findMyRequest(req.params.id, req.user.uid);
    if (found.error) return res.status(found.status).json({ error: found.error });
    await found.doc.ref.update(changes);
    await tellRequestPages(req.user.uid);
    res.status(200).json(toJson(await found.doc.ref.get())); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't change your request. Please try again." }); // 500
  }
});

// ---- DELETE /api/requests/:id: delete my request ----
router.delete("/:id", requireLogin, async (req, res) => {
  try {
    const found = await findMyRequest(req.params.id, req.user.uid);
    if (found.error) return res.status(found.status).json({ error: found.error });
    await found.doc.ref.delete();
    await tellRequestPages(req.user.uid);
    res.status(200).json({ message: "Request deleted." }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't delete your request. Please try again." }); // 500
  }
});

export default router;

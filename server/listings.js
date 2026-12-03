// listings.js: our own listings API, 6 endpoints. React calls these instead of talking to
// Firestore directly, so the server can check every request before it touches the database.
// Read each endpoint top to bottom. Every one follows the same steps:
//   check who it is (requireLogin, requireFarmer) -> check the data -> use the database ->
//   answer with a STATUS CODE and JSON: res.status(201).json(...)
// Status codes we use: 200 OK, 201 Created, 400 Bad Request, 401 Unauthorized (in auth.js),
// 403 Forbidden, 404 Not Found, 409 Conflict, 500 Internal Server Error, 503 Service Unavailable.
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, requireFarmer, requireBuyer, getProfile } from "./auth.js";
import { findCrop, cleanCropName } from "./crops.js";
import { readPageQuery, paginate } from "./paginate.js";
import { tellPages } from "./live.js";
import { notify, peso, itemName } from "./notifications.js";
import { checkPhoto, checkThumb, photoUrl } from "./photos.js";
import { userPhotoUrl } from "./profile.js";
import { isKilos, KILOS_ERROR, roundTwo } from "./kilos.js";

// NOTIFICATIONS for the buyers who follow this farmer or this one listing:
//   "new"     a new crop      -> the farmer's followers
//   "restock" back in stock   -> the farmer's followers AND the listing's followers
//   "price"   a new price     -> the listing's followers
// The key = the listing + kind. A buyer who follows BOTH the farmer and the listing gets the
// same key twice, which is the same document: still one notification.
// A failure here never breaks the listing change (it is already saved), so we only log it.
async function tellFollowers(farmerId, listingId, listing, kind, oldPrice) {
  let buyerIds = [];
  try {
    if (kind !== "price") {
      const follows = await adminDb.collection("follows").where("farmerId", "==", farmerId).get();
      buyerIds.push(...follows.docs.map((doc) => doc.data().buyerId));
    }
    if (kind !== "new") {
      const saved = await adminDb.collection("listingFollows").where("listingId", "==", listingId).get();
      buyerIds.push(...saved.docs.map((doc) => doc.data().buyerId));
    }
  } catch (error) {
    console.error("Couldn't find the followers to notify:", error);
    return;
  }
  const name = itemName(listing.title, listing.crop);
  const texts = {
    new: ["New crop from a farmer you follow", `${listing.ownerName || "A farmer you follow"} posted ${name}: ${listing.quantityKg} kg at ${peso(listing.pricePerKg)}/kg in ${listing.town}.`],
    restock: ["Back in stock", `${listing.ownerName || "The farmer"} restocked ${name}: ${listing.quantityKg} kg at ${peso(listing.pricePerKg)}/kg in ${listing.town}.`],
    price: ["New price", `${name} from ${listing.ownerName || "the farmer"} is now ${peso(listing.pricePerKg)}/kg (was ${peso(oldPrice)}).`],
  };
  await notify(
    [...new Set(buyerIds)].map((buyerId) => ({
      userId: buyerId,
      key: `listing_${listingId}_${kind}`,
      type: "listing",
      title: texts[kind][0],
      text: texts[kind][1],
      link: `/listings/${listingId}`,
    }))
  );
}

// FOLLOWING ONE LISTING (Dec 3): a buyer can follow a single listing (like saving it), to hear
// when its price changes or it is back in stock. Saved in its own collection "listingFollows",
// one document per buyer + listing: ID "<buyer id>_<listing id>", so following twice is
// still one document (the same idea as "follows" for farmers in farmers.js).
function listingFollowId(buyerId, listingId) {
  return buyerId + "_" + listingId;
}

const router = express.Router();

// The only fields a farmer may send. Anything else, like ownerId, is ignored,
// so nobody can post a listing in someone else's name.
// "title" (Dec 2) is the farmer's own name for the listing, like "Juan's Farm: Fresh Pechay".
// The crop, price and stock stay separate fields, so search, filters and totals still work.
const FIELDS = ["title", "crop", "quantityKg", "pricePerKg", "town", "harvestDate", "contactNumber", "notes", "status"];

// Copies only the allowed fields from what React sent, and makes the numbers real numbers
function pickFields(body) {
  const fields = {};
  for (const name of FIELDS) {
    if (body[name] !== undefined) fields[name] = body[name];
  }
  if (typeof fields.title === "string") fields.title = fields.title.trim();
  if ("quantityKg" in fields) fields.quantityKg = Number(fields.quantityKg);
  if ("pricePerKg" in fields) fields.pricePerKg = Number(fields.pricePerKg);
  return fields;
}

// Checks every field that was sent. Returns a list of problems (an empty list means OK).
// The form in React checks the same things first, but the server must check again,
// because anyone can send a request to our server without using our form.
function findProblems(f) {
  const problems = [];
  if ("title" in f && !(typeof f.title === "string" && f.title.length >= 3 && f.title.length <= 80)) {
    problems.push('Give your listing a title of 3 to 80 characters, like "Juan\'s Farm: Fresh Pechay".');
  }
  // The crop must be in our catalog (crops.js), spelled exactly like it, e.g. "Banana"
  if ("crop" in f && !(typeof f.crop === "string" && findCrop(f.crop) && findCrop(f.crop).name === f.crop)) {
    problems.push("Choose a crop from our crop list.");
  }
  if ("quantityKg" in f && !isKilos(f.quantityKg)) {
    problems.push("Quantity must be more than 0 kg and at most 100,000 kg, with at most 2 decimal places.");
  }
  if ("pricePerKg" in f && !(f.pricePerKg > 0 && f.pricePerKg <= 10000)) {
    problems.push("Price must be more than ₱0 and at most ₱10,000 per kg.");
  }
  if ("town" in f && (typeof f.town !== "string" || f.town.trim() === "" || f.town.length > 50)) {
    problems.push("Choose your town.");
  }
  if ("harvestDate" in f && (typeof f.harvestDate !== "string" || (f.harvestDate !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(f.harvestDate)))) {
    problems.push("Harvest date must look like 2026-11-20, or be left empty.");
  }
  if ("contactNumber" in f && !/^(09\d{9}|\+639\d{9})$/.test(f.contactNumber)) {
    problems.push("Contact number must be a mobile number like 09171234567.");
  }
  if ("notes" in f && (typeof f.notes !== "string" || f.notes.length > 200)) {
    problems.push("Notes can be up to 200 characters.");
  }
  if ("status" in f && !["available", "sold"].includes(f.status)) {
    problems.push('Status must be "available" or "sold".');
  }
  return problems;
}

// Firestore gives the data and the ID separately, and saves the time as a Timestamp.
// We send React one plain object, with the time as text like "2026-11-15T12:30:00.000Z".
export function toJson(doc) {
  const data = doc.data();
  // cleanCropName: a listing saved as "Banana (Saba)" before Nov 21 is shown as "Banana".
  // The database record itself is not changed.
  // photoUrl: where the browser can load the farmer's own photo (null = no photo, see photos.js)
  return {
    id: doc.id,
    ...data,
    crop: cleanCropName(data.crop),
    photoUrl: photoUrl(doc.id, data.photoVersion),
    thumbUrl: photoUrl(doc.id, data.photoVersion, true), // the small copy, for cards (Dec 3)
    createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
  };
}

// Counts the orders of one listing that are still "open": "pending" (waiting for the farmer)
// or "accepted" (the deal is agreed). Declined, cancelled and completed orders don't count.
// While a listing has open orders, it is LOCKED: it can't be deleted, and its crop, price and
// town can't change, so the farmer can't change the deal after a buyer asked for it.
function countOpenOrders(orderDocs) {
  let pending = 0;
  let accepted = 0;
  for (const doc of orderDocs) {
    if (doc.data().status === "pending") pending++;
    if (doc.data().status === "accepted") accepted++;
  }
  return { pending: pending, accepted: accepted };
}

// The fields a buyer agreed to. They are locked while the listing has open orders.
const LOCKED_FIELDS = ["crop", "pricePerKg", "town"];

// "2 orders waiting and 1 accepted" -> used in the 409 messages
function describeOrders(open) {
  const parts = [];
  if (open.pending > 0) parts.push(`${open.pending} order${open.pending === 1 ? "" : "s"} waiting`);
  if (open.accepted > 0) parts.push(`${open.accepted} accepted`);
  return parts.join(" and ");
}

// Runs before every endpoint below: is the server connected to Firebase? (See firebaseAdmin.js.)
router.use((req, res, next) => {
  if (!adminDb) {
    // 503 Service Unavailable: the server is running, but this part can't work right now
    return res.status(503).json({
      error: "The listings are off because our server has no Firebase key yet. Add server/serviceAccountKey.json (README step 4), then restart the server.",
    });
  }
  next();
});

// ---- GET /api/listings: ONE PAGE of the available listings (Marketplace) ----
// Example: GET /api/listings?page=2&limit=12&search=mango&category=Fruits&town=Oton&minPrice=20&maxPrice=80&sort=price-low
// Every query parameter is optional. The SERVER searches, filters, sorts and cuts out the page,
// and sends only that page, so the browser never downloads hundreds of listings at once.
const SORTS = ["newest", "price-low", "price-high"];

router.get("/", requireLogin, async (req, res) => {
  // 1. Check the query parameters
  const pageQuery = readPageQuery(req.query, 12); // 12 listings per page unless React asks for 6 or 24
  if (pageQuery.error) {
    return res.status(400).json({ error: pageQuery.error }); // 400 Bad Request
  }
  const search = String(req.query.search || "").trim().toLowerCase();
  const category = String(req.query.category || "");
  const town = String(req.query.town || "");
  const minPrice = req.query.minPrice === undefined || req.query.minPrice === "" ? null : Number(req.query.minPrice);
  const maxPrice = req.query.maxPrice === undefined || req.query.maxPrice === "" ? null : Number(req.query.maxPrice);
  const sort = String(req.query.sort || "newest");
  if (Number.isNaN(minPrice) || Number.isNaN(maxPrice)) {
    return res.status(400).json({ error: "minPrice and maxPrice must be numbers." }); // 400
  }
  if (!SORTS.includes(sort)) {
    return res.status(400).json({ error: `sort must be one of ${SORTS.join(", ")}.` }); // 400
  }

  try {
    // 2. Use the database: read the listings whose status is "available"
    const snapshot = await adminDb.collection("listings").where("status", "==", "available").get();
    // PRIVACY (Dec 2): the farmer's phone number is NOT sent with Marketplace listings. A buyer
    // gets it only on their order, after the farmer accepts it (see server/orders.js).
    // The farmer still sees their own number on their own listings.
    const all = snapshot.docs.map((doc) => {
      const listing = toJson(doc);
      if (listing.ownerId !== req.user.uid) delete listing.contactNumber;
      return listing;
    });

    // 3. Keep only the listings that match EVERY filter. The category comes from our crop catalog.
    const matching = all.filter((l) => {
      const crop = findCrop(l.crop);
      // The search looks in the crop name AND the farmer's title ("pe" finds Pechay)
      if (search && !l.crop.toLowerCase().includes(search) && !(l.title || "").toLowerCase().includes(search)) return false;
      if (category && !(crop && crop.category === category)) return false;
      if (town && l.town !== town) return false;
      if (minPrice !== null && l.pricePerKg < minPrice) return false;
      if (maxPrice !== null && l.pricePerKg > maxPrice) return false;
      return true;
    });

    // 4. Sort the WHOLE matching list first, then cut the page, so page 2 continues page 1
    if (sort === "newest") matching.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    if (sort === "price-low") matching.sort((a, b) => a.pricePerKg - b.pricePerKg);
    if (sort === "price-high") matching.sort((a, b) => b.pricePerKg - a.pricePerKg);
    const result = paginate(matching, pageQuery.page, pageQuery.limit);

    // 5. Answer: 200 OK with one page and the page numbers
    res.status(200).json({
      listings: result.items,
      page: result.page,
      limit: result.limit,
      total: result.total, // how many listings match the filters (on all pages)
      totalPages: result.totalPages,
      totalAvailable: all.length, // how many listings are for sale, without filters
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the listings. Please try again." }); // 500 Internal Server Error
  }
});

// ---- GET /api/listings/mine: the farmer's own listings, available and sold (My Listings) ----
router.get("/mine", requireLogin, requireFarmer, async (req, res) => {
  try {
    const snapshot = await adminDb.collection("listings").where("ownerId", "==", req.user.uid).get();
    // Also read this farmer's orders, so each listing can say how many open orders it has.
    // The website uses it to show the lock and to turn off the Delete button.
    const orders = await adminDb.collection("orders").where("farmerId", "==", req.user.uid).get();

    const listings = snapshot.docs.map((doc) => {
      const listing = toJson(doc);
      const myOrders = orders.docs.filter((order) => order.data().listingId === doc.id);
      const open = countOpenOrders(myOrders);
      listing.pendingOrders = open.pending;
      listing.acceptedOrders = open.accepted;
      return listing;
    });
    res.status(200).json(listings); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load your listings. Please try again." }); // 500
  }
});

// ---- GET /api/listings/preview: a small PUBLIC preview for the Home page (added Dec 3) ----
// No login needed, so visitors see real crops before they sign up. It sends only the 8 newest
// listings for sale with what a shop window needs (photo, title, crop, price, kilos, town and the
// farmer's FIRST name), plus 3 numbers. Never phone numbers or full names.
// "Cache-Control: s-maxage=60" lets Vercel keep the answer for 60 seconds, so most visitors
// get it instantly without a trip to the database.
router.get("/preview", async (req, res) => {
  const started = Date.now();
  try {
    const snapshot = await adminDb.collection("listings").where("status", "==", "available").get();
    const dbTime = Date.now() - started;
    const all = snapshot.docs.map(toJson);
    const newest = all.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 8);
    res.set("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
    res.set("Server-Timing", `db;dur=${dbTime}`); // how long Firestore took (visible in the browser's Network tab)
    res.status(200).json({
      listings: newest.map((l) => ({
        id: l.id,
        title: l.title || "",
        crop: l.crop,
        pricePerKg: l.pricePerKg,
        quantityKg: l.quantityKg,
        town: l.town,
        farmer: (l.ownerName || "").split(" ")[0], // first name only
        thumbUrl: l.thumbUrl,
      })),
      stats: {
        listings: all.length,
        farmers: new Set(all.map((l) => l.ownerId)).size,
        towns: new Set(all.map((l) => l.town)).size,
      },
    }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the newest crops." }); // 500
  }
});

// ---- GET /api/listings/followed: the listings I follow (buyers), newest follow first ----
// Written ABOVE "/:id", so the word "followed" is not read as a listing ID.
// A listing the farmer deleted comes back as { id, deleted: true }, so the page can say so.
router.get("/followed", requireLogin, requireBuyer, async (req, res) => {
  try {
    const saved = await adminDb.collection("listingFollows").where("buyerId", "==", req.user.uid).get();
    const follows = saved.docs
      .map((doc) => doc.data())
      .sort((a, b) => (b.createdAt ? b.createdAt.toMillis() : 0) - (a.createdAt ? a.createdAt.toMillis() : 0));
    if (follows.length === 0) return res.status(200).json([]);
    // getAll reads all the listings in ONE trip to the database
    const docs = await adminDb.getAll(...follows.map((f) => adminDb.collection("listings").doc(f.listingId)));
    const listings = docs.map((doc, i) => {
      if (!doc.exists) return { id: follows[i].listingId, deleted: true, crop: follows[i].crop || "", title: follows[i].title || "" };
      const listing = toJson(doc);
      delete listing.contactNumber; // the same privacy rule as the Marketplace
      return listing;
    });
    res.status(200).json(listings); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the listings you follow. Please try again." }); // 500
  }
});

// ---- POST /api/listings/:id/follow: follow one listing (buyers only) ----
router.post("/:id/follow", requireLogin, requireBuyer, async (req, res) => {
  try {
    const doc = await adminDb.collection("listings").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "This listing doesn't exist anymore." }); // 404
    const data = doc.data();
    await adminDb.collection("listingFollows").doc(listingFollowId(req.user.uid, doc.id)).set({
      buyerId: req.user.uid,
      listingId: doc.id,
      farmerId: data.ownerId,
      crop: cleanCropName(data.crop), // kept, so a deleted listing can still be named
      title: data.title || "",
      createdAt: FieldValue.serverTimestamp(),
    });
    await tellPages([req.user.uid], false); // my other tabs update (Following page, Dashboard)
    res.status(201).json({ following: true }); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't follow this listing. Please try again." }); // 500
  }
});

// ---- DELETE /api/listings/:id/follow: unfollow one listing (buyers only) ----
router.delete("/:id/follow", requireLogin, requireBuyer, async (req, res) => {
  try {
    await adminDb.collection("listingFollows").doc(listingFollowId(req.user.uid, req.params.id)).delete();
    await tellPages([req.user.uid], false);
    res.status(200).json({ following: false }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't unfollow this listing. Please try again." }); // 500
  }
});

// ---- GET /api/listings/:id: ONE listing, for its details page (added Dec 3) ----
// Example: GET /api/listings/abc123
// It also sends up to 4 OTHER available listings of the same farmer ("More from this farmer").
// ":id" is a route parameter. "/mine" is written ABOVE this route, so /api/listings/mine still
// goes to My Listings (Express checks the routes from top to bottom and uses the first match).
router.get("/:id", requireLogin, async (req, res) => {
  try {
    const doc = await adminDb.collection("listings").doc(req.params.id).get();
    if (!doc.exists) {
      return res.status(404).json({ error: "This listing doesn't exist anymore. The farmer may have deleted it." }); // 404
    }
    const listing = toJson(doc);
    // The same privacy rule as the Marketplace: only the owner gets the phone number
    if (listing.ownerId !== req.user.uid) delete listing.contactNumber;

    // More from this farmer: their other listings that are still for sale, newest first.
    // Dec 3: also the farmer's profile (getProfile keeps it 5 minutes) for their name and picture.
    const [others, owner] = await Promise.all([
      adminDb.collection("listings").where("ownerId", "==", listing.ownerId).get(),
      getProfile(listing.ownerId),
    ]);
    if (owner) {
      listing.ownerName = owner.name || listing.ownerName;
      listing.ownerPhoto = userPhotoUrl(listing.ownerId, owner.photoVersion); // the picture, or null
    }
    const more = others.docs
      .map(toJson)
      .filter((l) => l.id !== listing.id && l.status === "available")
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
      .slice(0, 4);
    for (const l of more) delete l.contactNumber;

    // Dec 3: does this buyer follow this listing? (for the Follow listing button)
    let followingListing = false;
    if (req.user.role === "buyer") {
      const saved = await adminDb.collection("listingFollows").doc(listingFollowId(req.user.uid, doc.id)).get();
      followingListing = saved.exists;
    }

    res.status(200).json({ listing: listing, moreFromFarmer: more, followingListing: followingListing }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load this listing. Please try again." }); // 500
  }
});

// ---- POST /api/listings: post a new crop (farmers only) ----
// React may also send "photo": the farmer's own crop photo as a data URL (optional, see photos.js)
router.post("/", requireLogin, requireFarmer, async (req, res) => {
  // 1. Build the new listing from the allowed fields. Missing fields start empty, so they fail the check.
  const listing = {
    title: "",
    crop: "",
    quantityKg: 0,
    pricePerKg: 0,
    town: "",
    harvestDate: "",
    contactNumber: "",
    notes: "",
    ...pickFields(req.body || {}),
    status: "available", // a new listing always starts as available
  };

  // 2. Check the data (and the photo, if there is one)
  const problems = findProblems(listing);
  let photo = null;
  if (req.body && req.body.photo) {
    photo = checkPhoto(req.body.photo);
    if (photo.error) problems.push(photo.error);
    const thumb = checkThumb(req.body.photoThumb); // the small copy (optional)
    if (thumb && thumb.error) problems.push(thumb.error);
    else if (thumb && !photo.error) photo.thumb = thumb;
  }
  if (problems.length > 0) {
    return res.status(400).json({ error: problems.join(" ") }); // 400 Bad Request: wrong data
  }

  try {
    // 3. Use the database: save it. The SERVER fills in the owner from the checked token,
    //    so nobody can post a listing in someone else's name.
    //    A "batch" saves the listing and its photo together: both are saved, or neither.
    const ref = adminDb.collection("listings").doc(); // a new empty document with a new ID
    const batch = adminDb.batch();
    batch.set(ref, {
      ...listing,
      photoVersion: photo ? Date.now() : null,
      ownerId: req.user.uid,
      ownerName: req.user.name || "",
      createdAt: FieldValue.serverTimestamp(), // Firebase fills in the date and time
    });
    if (photo) {
      batch.set(adminDb.collection("listingPhotos").doc(ref.id), { ...photo, ownerId: req.user.uid });
    }
    await batch.commit();
    const saved = await ref.get();
    await tellPages([req.user.uid], true); // open pages update by themselves (see live.js)
    await tellFollowers(req.user.uid, ref.id, saved.data(), "new");

    // 4. Answer: 201 Created, with the new listing
    res.status(201).json(toJson(saved));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't save your listing. Please try again." }); // 500
  }
});

// ---- GET /api/listings/:id/photo: the farmer's own photo of a listing, as an image ----
// No login needed: an <img> tag can't send our login token, and it is only a crop photo.
// "Cache-Control" lets the browser keep it for a year: a new photo gets a new address (?v=...).
// ?size=small (Dec 3) sends the small copy (thumbnail) when the listing has one.
router.get("/:id/photo", async (req, res) => {
  try {
    const doc = await adminDb.collection("listingPhotos").doc(req.params.id).get();
    if (!doc.exists) {
      return res.status(404).json({ error: "This listing has no photo." }); // 404 Not Found
    }
    let photo = doc.data();
    if (req.query.size === "small" && photo.thumb) photo = photo.thumb;
    res.set("Content-Type", photo.contentType);
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.status(200).send(Buffer.from(photo.data, "base64")); // 200 OK, the picture itself
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the photo." }); // 500
  }
});

// ---- PATCH /api/listings/:id: edit a listing, or mark it sold (the owner only) ----
// PATCH means "change only the fields I send". Mark as sold sends just { status: "sold" }.
// ":id" is a route parameter: for /api/listings/abc123, req.params.id is "abc123".
router.patch("/:id", requireLogin, async (req, res) => {
  try {
    // A TRANSACTION, like in orders.js: we read the listing AND its orders, and save only if
    // nothing changed in between (so a buyer can't order at the same moment the price changes).
    // It gives back { status, error } when something is wrong, or { status: 200, listing }.
    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Does the listing exist, and is it yours?
      const ref = adminDb.collection("listings").doc(req.params.id);
      const current = await transaction.get(ref);
      if (!current.exists) {
        return { status: 404, error: "This listing doesn't exist anymore. It may have been deleted." }; // 404 Not Found
      }
      if (current.data().ownerId !== req.user.uid) {
        return { status: 403, error: "You can only change your own listings." }; // 403 Forbidden
      }

      // 2. Check the data
      const changes = pickFields(req.body || {});
      if (Object.keys(changes).length === 0) {
        return { status: 400, error: "Nothing to change. Send at least one field, like status." }; // 400
      }
      const problems = findProblems(changes);
      // The photo: "photo" = a new or replaced photo, "removePhoto: true" = take it away
      let photo = null;
      if (req.body && req.body.photo) {
        photo = checkPhoto(req.body.photo);
        if (photo.error) problems.push(photo.error);
        const thumb = checkThumb(req.body.photoThumb); // the small copy (optional)
        if (thumb && thumb.error) problems.push(thumb.error);
        else if (thumb && !photo.error) photo.thumb = thumb;
      }
      const removePhoto = Boolean(req.body && req.body.removePhoto === true);
      if (problems.length > 0) {
        return { status: 400, error: problems.join(" ") }; // 400 Bad Request
      }

      // RESTOCK (Dec 2): a SOLD listing goes back on the Marketplace only together with its new
      // stock. Sending { status: "available" } alone is not enough: the farmer must also send
      // quantityKg (more than 0), so buyers never see old kilos that aren't really there.
      const wasSold = current.data().status === "sold";
      if (wasSold && changes.status === "available" && !("quantityKg" in changes)) {
        return { status: 400, error: "To sell this listing again, enter how many kilos you have now." }; // 400
      }

      // 3. The lock: if buyers have open orders, the crop, price and town can't change.
      //    (Kilos, harvest date, contact number, notes and status can still change.)
      const orders = await transaction.get(adminDb.collection("orders").where("listingId", "==", req.params.id));
      const open = countOpenOrders(orders.docs);
      if (open.pending + open.accepted > 0) {
        for (const field of LOCKED_FIELDS) {
          // the saved crop may still have its old name, so compare the clean names
          const before = field === "crop" ? cleanCropName(current.data().crop) : current.data()[field];
          if (field in changes && changes[field] !== before) {
            // 409 Conflict: the change clashes with orders that buyers already sent
            return {
              status: 409,
              error: `This listing has ${describeOrders(open)}, so its crop, price and town are locked. You can still change the kilos, harvest date, contact number and notes.`,
            };
          }
        }
      }

      // 4. Use the database: save only the changed fields (and the photo, in its own collection)
      const photoRef = adminDb.collection("listingPhotos").doc(req.params.id);
      if (photo) {
        changes.photoVersion = Date.now(); // a new number, so browsers load the new photo
        transaction.set(photoRef, { ...photo, ownerId: req.user.uid });
      } else if (removePhoto) {
        changes.photoVersion = null;
        transaction.delete(photoRef);
      }
      transaction.update(ref, changes);
      const updated = toJson(current);
      for (const field in changes) updated[field] = changes[field];
      const version = "photoVersion" in changes ? changes.photoVersion : current.data().photoVersion;
      updated.photoUrl = photoUrl(req.params.id, version);
      updated.thumbUrl = photoUrl(req.params.id, version, true);
      // Restocked = it was sold and is for sale again: the farmer's followers hear about it
      // A new price: the buyers who follow this listing hear about it
      const oldPrice = current.data().pricePerKg;
      const priceChanged = "pricePerKg" in changes && changes.pricePerKg !== oldPrice;
      return { status: 200, listing: updated, restocked: wasSold && changes.status === "available", priceChanged: priceChanged, oldPrice: oldPrice };
    });

    // 5. Answer
    if (result.error) {
      return res.status(result.status).json({ error: result.error }); // 400, 403, 404 or 409
    }
    await tellPages([req.user.uid], true); // open pages update by themselves (see live.js)
    if (result.restocked) await tellFollowers(req.user.uid, req.params.id, result.listing, "restock");
    if (result.priceChanged) await tellFollowers(req.user.uid, req.params.id, result.listing, "price", result.oldPrice);
    res.status(200).json(result.listing); // 200 OK, with the updated listing
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't save your changes. Please try again." }); // 500
  }
});

// ---- DELETE /api/listings/:id: remove a listing (the owner only) ----
router.delete("/:id", requireLogin, async (req, res) => {
  try {
    // A transaction again: read the listing and its orders, then delete only if it's allowed
    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Does the listing exist, and is it yours?
      const ref = adminDb.collection("listings").doc(req.params.id);
      const current = await transaction.get(ref);
      if (!current.exists) {
        return { status: 404, error: "This listing doesn't exist anymore. It may have been deleted." }; // 404
      }
      if (current.data().ownerId !== req.user.uid) {
        return { status: 403, error: "You can only delete your own listings." }; // 403 Forbidden
      }

      // 2. The lock: a listing with waiting or accepted orders can't be deleted
      const orders = await transaction.get(adminDb.collection("orders").where("listingId", "==", req.params.id));
      const open = countOpenOrders(orders.docs);
      if (open.pending + open.accepted > 0) {
        return {
          status: 409, // 409 Conflict
          error: `You can't delete this listing yet: it has ${describeOrders(open)}. Accept or decline the waiting orders, and mark the accepted ones as completed first. You can mark it as sold to hide it from the Marketplace.`,
        };
      }

      // 3. Use the database: delete it, and its photo. Old orders keep their own copy of the crop and price.
      transaction.delete(ref);
      transaction.delete(adminDb.collection("listingPhotos").doc(req.params.id));
      return { status: 200 };
    });

    // 4. Answer
    if (result.error) {
      return res.status(result.status).json({ error: result.error }); // 403, 404 or 409
    }
    await tellPages([req.user.uid], true); // open pages update by themselves (see live.js)
    res.status(200).json({ message: "Listing deleted." }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't delete your listing. Please try again." }); // 500
  }
});

export default router;

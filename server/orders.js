// orders.js: our orders API, 6 endpoints. A buyer puts crops in the cart and sends an
// "order request". There is no payment in our app: the farmer accepts or declines the request,
// and they agree on payment and pickup by phone.
//
// Status codes we use: 200 OK, 201 Created, 400 Bad Request, 401 Unauthorized (in auth.js),
// 403 Forbidden, 404 Not Found, 409 Conflict, 500 Internal Server Error, 503 Service Unavailable.
//
// The important part is POST /api/orders. It uses a Firestore TRANSACTION, so two buyers who
// order the last 5 kg at the same moment can't both get them. A transaction reads the listings,
// checks them, and writes the changes as ONE step: if the stock changed while we were checking,
// Firestore runs our code again with the new numbers.
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, requireFarmer, requireBuyer } from "./auth.js";
import { readPageQuery, paginate } from "./paginate.js";
import { cleanCropName } from "./crops.js";
import { tellPages } from "./live.js";
import { photoUrl } from "./photos.js";
import { sendOrderNotice } from "./messages.js";
import { notify, peso, soldOutNote, itemName } from "./notifications.js";
import { isKilos, KILOS_ERROR, roundTwo } from "./kilos.js";
import { readPickupPayment } from "./pickup.js";

const router = express.Router();
const MAX_ITEMS = 20; // the most different listings in one checkout

// Firestore saves the time as a Timestamp. We send React text like "2026-11-17T12:30:00.000Z".
// thumbUrl (Dec 3): the small copy of the listing's own photo, for the picture on the order.
// Orders made before Dec 3 have no photoVersion, so React shows the crop's Wikipedia photo.
function toJson(doc) {
  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    crop: cleanCropName(data.crop),
    thumbUrl: photoUrl(data.listingId, data.photoVersion, true),
    createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
    changedAt: data.changedAt ? data.changedAt.toDate().toISOString() : null, // when it was last answered
  };
}

// PRIVACY (Dec 2): contact details are shared only AFTER the farmer accepts the order.
// Before that, the buyer doesn't get the farmer's phone number, and the farmer doesn't get the
// buyer's email. "viewer" says who is looking: "buyer" or "farmer".
const CONTACT_SHOWN = ["accepted", "completed"];
function hideContacts(order, viewer) {
  if (CONTACT_SHOWN.includes(order.status)) return order;
  const copy = { ...order };
  if (viewer === "buyer") delete copy.farmerContact;
  if (viewer === "farmer") delete copy.buyerEmail;
  return copy;
}

// Newest orders first
function newestFirst(orders) {
  return orders.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

// Runs before every endpoint below: is the server connected to Firebase? (See firebaseAdmin.js.)
router.use((req, res, next) => {
  if (!adminDb) {
    // 503 Service Unavailable: the server is running, but this part can't work right now
    return res.status(503).json({
      error: "Orders are off because our server has no Firebase key yet. Add server/serviceAccountKey.json (README step 4), then restart the server.",
    });
  }
  next();
});

// ---- POST /api/orders: send the cart as order requests (checkout, buyers only) ----
// React sends: { items: [{ listingId: "abc123", quantityKg: 5 }, ...] }
// We make ONE order per listing, because each listing can be from a different farmer.
router.post("/", requireLogin, requireBuyer, async (req, res) => {
  // 1. Check the shape of the cart before we touch the database
  const items = req.body && req.body.items;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Your cart is empty. Add a crop from the Marketplace first." });
  }
  if (items.length > MAX_ITEMS) {
    return res.status(400).json({ error: `You can order up to ${MAX_ITEMS} different listings at a time.` });
  }
  for (const item of items) {
    if (!item || typeof item.listingId !== "string" || item.listingId === "") {
      return res.status(400).json({ error: "Each item in the cart needs a listing." });
    }
    // Dec 3: kilos may have up to 2 decimals (1.5 kg, 0.75 kg), see kilos.js
    if (!isKilos(item.quantityKg)) {
      return res.status(400).json({ error: KILOS_ERROR });
    }
  }
  const ids = items.map((item) => item.listingId);
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: "The same listing is in the cart twice. Remove one of them." });
  }

  // 2. The transaction: read every listing, check every item, then write everything at once.
  //    The transaction gives back a "result": { status, error } when something is wrong,
  //    or { status: 201, orders } when everything is saved.
  try {
    const result = await adminDb.runTransaction(async (transaction) => {
      // 2a. READ: a transaction must do all its reads before any write
      const refs = ids.map((id) => adminDb.collection("listings").doc(id));
      const listings = await transaction.getAll(...refs);

      // 2b. CHECK each item. If one is wrong, we return before writing, so NOTHING is saved.
      for (let i = 0; i < listings.length; i++) {
        const listing = listings[i];
        const wanted = items[i].quantityKg;
        if (!listing.exists) {
          // 404 Not Found: the farmer deleted this listing
          return { status: 404, error: "One of the crops in your cart was deleted by the farmer. Remove it and try again." };
        }
        const data = listing.data();
        // Extra safety: buyers have no listings, but nobody may ever order their own crop
        if (data.ownerId === req.user.uid) {
          return { status: 403, error: `You can't order your own ${data.crop} listing.` }; // 403 Forbidden
        }
        if (data.status !== "available" || data.quantityKg <= 0) {
          // 409 Conflict: the stock changed since the buyer added it to the cart
          return { status: 409, error: `${data.crop} from ${data.ownerName} is sold out. Remove it from your cart.` };
        }
        if (wanted > data.quantityKg) {
          return { status: 409, error: `Only ${data.quantityKg} kg of ${data.crop} from ${data.ownerName} is left. Lower the quantity.` };
        }
      }

      // 2c. WRITE: lower each listing's stock, and save one order per listing
      const orders = [];
      const soldOut = []; // listings that reach 0 kg now, for the farmer's "Sold out" notification
      for (let i = 0; i < listings.length; i++) {
        const listing = listings[i];
        const data = listing.data();
        const quantityKg = items[i].quantityKg;
        const left = Math.round((data.quantityKg - quantityKg) * 100) / 100; // rounded, so 12.3 - 12 is 0.3

        // Lower the stock. At 0 kg the listing is sold out, so it leaves the Marketplace.
        const listingChanges = { quantityKg: left };
        if (left === 0) listingChanges.status = "sold";
        if (left === 0) soldOut.push({ farmerId: data.ownerId, listingId: listing.id, name: data.title || cleanCropName(data.crop) });
        transaction.update(listing.ref, listingChanges);

        const order = {
          listingId: listing.id,
          crop: cleanCropName(data.crop),
          title: data.title || "", // the farmer's listing title, so the order is easy to recognize
          photoVersion: data.photoVersion || null, // the listing's photo, for the order's picture (Dec 3)
          quantityKg: quantityKg,
          pricePerKg: data.pricePerKg, // the price at the time of ordering
          total: Math.round(quantityKg * data.pricePerKg * 100) / 100, // rounded to centavos
          town: data.town,
          buyerId: req.user.uid, // from the checked token, so nobody can order in someone else's name
          buyerName: req.user.name || "",
          buyerEmail: req.user.email || "",
          farmerId: data.ownerId,
          farmerName: data.ownerName || "",
          farmerContact: data.contactNumber || "",
          status: "pending", // the farmer still has to accept or decline
        };
        // An order on a DEMO listing (made by server/demo/seed.js) is demo data too, so
        // "npm run demo:reset" removes it with the rest of the demo data
        if (data.demo === true) order.demo = true;
        const orderRef = adminDb.collection("orders").doc(); // a new empty document with a new ID
        transaction.set(orderRef, { ...order, createdAt: FieldValue.serverTimestamp() });
        orders.push({ id: orderRef.id, ...order });
      }
      return { status: 201, orders: orders, soldOut: soldOut };
    });

    // 3. Answer
    if (result.error) {
      return res.status(result.status).json({ error: result.error }); // 403, 404 or 409
    }
    // Open pages update by themselves: the buyer's, each farmer's, and the Marketplace (the stock went down)
    await tellPages([req.user.uid, ...result.orders.map((o) => o.farmerId)], true);
    // NOTIFICATIONS: each farmer gets "New order" (one per order), and "Sold out" for each
    // listing that reached 0 kg. The key has the order's ID, so the same order never notifies twice.
    const notes = result.orders.map((o) => ({
      userId: o.farmerId,
      key: `order_${o.id}_new`,
      type: "order",
      title: "New order",
      text: `${o.buyerName || "A buyer"} ordered ${orderName(o)} (${peso(o.total)}). Accept or decline it.`,
      link: "/orders",
    }));
    for (const s of result.soldOut) notes.push(soldOutNote(s.farmerId, s.listingId, s.name));
    await notify(notes);
    // The buyer gets the new orders back without the farmers' numbers (still pending)
    res.status(201).json(result.orders.map((o) => hideContacts(o, "buyer"))); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't send your order. Please try again." }); // 500
  }
});

const STATUSES = ["pending", "accepted", "declined", "cancelled", "completed"];
// "Finished" orders can't change anymore, so the buyer or the farmer may hide them from their list
const FINISHED = ["declined", "cancelled", "completed"];

// Hiding is per person: the buyer and the farmer each have their own field, so when the buyer
// hides an order, the farmer still sees it (and the other way around). Nothing is ever deleted:
// orders are the permanent record of a sale.
//   "buyerId"  -> "hiddenByBuyer"
//   "farmerId" -> "hiddenByFarmer"
function hiddenFieldFor(field) {
  return field === "buyerId" ? "hiddenByBuyer" : "hiddenByFarmer";
}

// Shared by the two GET endpoints below: checks ?page, ?limit and ?status, filters by status,
// sorts newest first, and answers with ONE page of orders.
// "field" says whose orders: "buyerId" (orders I sent) or "farmerId" (orders I received).
async function sendOrderPage(req, res, field, errorText) {
  // 1. Check the query parameters, like /api/orders/mine?page=2&limit=6&status=pending
  const pageQuery = readPageQuery(req.query, 6); // 6 orders per page unless React asks for 12 or 24
  if (pageQuery.error) {
    return res.status(400).json({ error: pageQuery.error }); // 400 Bad Request
  }
  // ?status=pending, or (Dec 3) several at once: ?status=declined,cancelled for the combined tab
  const status = String(req.query.status || "");
  const wanted = status === "" ? [] : status.split(",");
  if (wanted.some((s) => !STATUSES.includes(s))) {
    return res.status(400).json({ error: `status must be one or more of ${STATUSES.join(", ")}.` }); // 400
  }

  // ?hidden=true shows the orders this person HID from their list (see PATCH /:id/hidden below).
  // Without it, we show only the orders they did NOT hide.
  const showHidden = req.query.hidden === "true";
  const hiddenField = hiddenFieldFor(field);

  try {
    // 2. Use the database: this person's orders
    const snapshot = await adminDb.collection("orders").where(field, "==", req.user.uid).get();
    const viewer = field === "buyerId" ? "buyer" : "farmer";
    const everything = newestFirst(snapshot.docs.map((doc) => hideContacts(toJson(doc), viewer)));
    // Split them: hidden ones (order[hiddenField] is true) and the ones on their list
    const hiddenOrders = everything.filter((o) => o[hiddenField] === true);
    const visibleOrders = everything.filter((o) => o[hiddenField] !== true);
    const all = showHidden ? hiddenOrders : visibleOrders;

    // 3. How many orders have each status, for the filter buttons: { pending: 3, accepted: 1, ... }
    const counts = {};
    for (const order of all) counts[order.status] = (counts[order.status] || 0) + 1;

    // 4. Filter by status, cut out the page, and answer: 200 OK
    const matching = wanted.length > 0 ? all.filter((o) => wanted.includes(o.status)) : all;
    const result = paginate(matching, pageQuery.page, pageQuery.limit);
    res.status(200).json({
      orders: result.items,
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      totalAll: all.length, // all of this person's orders, without the status filter
      counts: counts,
      hiddenCount: hiddenOrders.length, // how many orders they hid, for the "Show hidden" button
      finishedCount: visibleOrders.filter((o) => FINISHED.includes(o.status)).length, // for "Clear finished"
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: errorText }); // 500
  }
}

// ---- GET /api/orders/mine: ONE PAGE of the orders I sent (the buyer's "My orders") ----
router.get("/mine", requireLogin, requireBuyer, (req, res) =>
  sendOrderPage(req, res, "buyerId", "We couldn't load your orders. Please try again.")
);

// ---- GET /api/orders/received: ONE PAGE of the orders on my listings (the farmer's "Orders received") ----
router.get("/received", requireLogin, requireFarmer, (req, res) =>
  sendOrderPage(req, res, "farmerId", "We couldn't load the orders. Please try again.")
);

// ---- POST /api/orders/hide-finished: "Clear finished orders" ----
// Hides EVERY finished order (declined, cancelled, completed) from this person's list at once.
// Like PATCH /:id/hidden, it only sets a field: the orders stay in the database.
router.post("/hide-finished", requireLogin, async (req, res) => {
  const field = req.user.role === "farmer" ? "farmerId" : "buyerId";
  const hiddenField = hiddenFieldFor(field);
  try {
    const snapshot = await adminDb.collection("orders").where(field, "==", req.user.uid).get();
    // A "batch" saves many changes together, in one trip to the database
    const batch = adminDb.batch();
    let hidden = 0;
    for (const doc of snapshot.docs) {
      const data = doc.data();
      if (FINISHED.includes(data.status) && data[hiddenField] !== true) {
        batch.update(doc.ref, { [hiddenField]: true });
        hidden++;
      }
    }
    if (hidden > 0) {
      await batch.commit();
      await tellPages([req.user.uid], false); // this person's other open tabs update too
    }
    res.status(200).json({ hidden: hidden }); // 200 OK, like { hidden: 4 }
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't clear your finished orders. Please try again." }); // 500
  }
});

// ---- PATCH /api/orders/:id/hidden: hide one finished order from MY list, or show it again ----
// React sends { hidden: true } or { hidden: false }. Only for finished orders, so nobody hides
// an order that still needs an answer.
router.patch("/:id/hidden", requireLogin, async (req, res) => {
  const hidden = req.body && req.body.hidden;
  if (typeof hidden !== "boolean") {
    return res.status(400).json({ error: "hidden must be true or false." }); // 400
  }
  try {
    const orderRef = adminDb.collection("orders").doc(req.params.id);
    const order = await orderRef.get();
    if (!order.exists) {
      return res.status(404).json({ error: "This order doesn't exist anymore." }); // 404
    }
    const data = order.data();
    // Who is asking decides which field changes: the buyer's or the farmer's
    let hiddenField = "";
    if (data.buyerId === req.user.uid) hiddenField = "hiddenByBuyer";
    else if (data.farmerId === req.user.uid) hiddenField = "hiddenByFarmer";
    else return res.status(403).json({ error: "This isn't your order." }); // 403
    if (hidden && !FINISHED.includes(data.status)) {
      // 409 Conflict: a pending or accepted order still needs attention
      return res.status(409).json({ error: `Only finished orders can be hidden. This one is ${data.status}.` });
    }
    await orderRef.update({ [hiddenField]: hidden });
    await tellPages([req.user.uid], false); // this person's other open tabs update too
    res.status(200).json({ id: order.id, hidden: hidden }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't change the order. Please try again." }); // 500
  }
});

// "5 kg Tomato" or "5 kg Pedro's Tomato (Tomato)", for the automatic chat notices
function orderName(order) {
  return `${order.quantityKg} kg ${itemName(order.title, order.crop)}`;
}

// Puts kilos back on a listing inside a transaction (declined, cancelled, or fewer kilos).
// "listing" was read with transaction.get() before any write. A deleted listing gets nothing.
// A listing that was sold out ONLY because of orders (status "sold" and 0 kg) goes back on the
// Marketplace. A listing the farmer marked as sold while it still had kilos stays sold.
function putKilosBack(transaction, listing, kilos) {
  if (!listing.exists) return false;
  const stock = listing.data();
  const changes = { quantityKg: Math.round((stock.quantityKg + kilos) * 100) / 100 };
  if (stock.status === "sold" && stock.quantityKg === 0) changes.status = "available";
  transaction.update(listing.ref, changes);
  return true;
}

// ---- PATCH /api/orders/:id: change an order's status ----
// React sends { status: "...", reason: "..." }. The allowed changes (like steps in a story):
//   pending  -> accepted   (the farmer agrees; needs pickupDetails and paymentDetails)
//   pending  -> declined   (the farmer says no; reason optional)            -> kilos go back
//   pending  -> cancelled  (the buyer changes their mind; reason optional)  -> kilos go back
//   accepted -> cancelled  (Dec 3: the buyer OR the farmer, with a reason, like "the buyer didn't
//                           come" or "the crop got damaged")                -> kilos go back,
//                           unless the farmer says { returnStock: false } (spoiled crops)
//   accepted -> completed  (the farmer: the buyer picked up and paid; the deal is done)
// Declined, cancelled and completed are FINAL: they never change again.
// After a change, the other person gets an automatic notice in their chat (sendOrderNotice).
router.patch("/:id", requireLogin, async (req, res) => {
  // 1. Check the data
  const body = req.body || {};
  const status = body.status;
  if (!["accepted", "declined", "cancelled", "completed"].includes(status)) {
    return res.status(400).json({ error: 'Status must be "accepted", "declined", "cancelled" or "completed".' }); // 400
  }
  // Accepting needs the pickup and payment details. Dec 3: React sends them as choices from lists
  // { pickupLocation, pickupNotes, paymentMethod } (checked in the transaction below, because the
  // places depend on the order's town). The older free text (5 to 300 characters each) still works.
  const structured = body.pickupLocation !== undefined || body.paymentMethod !== undefined;
  const pickupDetails = String(body.pickupDetails || "").trim();
  const paymentDetails = String(body.paymentDetails || "").trim();
  if (status === "accepted" && !structured && (pickupDetails.length < 5 || pickupDetails.length > 300)) {
    return res.status(400).json({ error: "Write where and when the buyer can pick up the crop (5 to 300 characters)." }); // 400
  }
  if (status === "accepted" && !structured && (paymentDetails.length < 5 || paymentDetails.length > 300)) {
    return res.status(400).json({ error: "Write how the buyer should pay (5 to 300 characters)." }); // 400
  }
  const reason = String(body.reason || "").trim();
  if (reason.length > 200) {
    return res.status(400).json({ error: "Keep the reason under 200 characters." }); // 400
  }

  try {
    // 2. A transaction, because we may change the order AND its listing's stock together.
    //    It gives back { status, error } or { status: 200, order }.
    const result = await adminDb.runTransaction(async (transaction) => {
      // 2a. READ the order
      const orderRef = adminDb.collection("orders").doc(req.params.id);
      const order = await transaction.get(orderRef);
      if (!order.exists) {
        return { status: 404, error: "This order doesn't exist anymore." }; // 404 Not Found
      }
      const data = order.data();
      const isBuyer = data.buyerId === req.user.uid;
      const isFarmer = data.farmerId === req.user.uid;
      if (!isBuyer && !isFarmer) {
        return { status: 403, error: "This isn't your order." }; // 403 Forbidden
      }

      // 2b. CHECK who may do what, from which status. "from" = the order's status now.
      const from = data.status;
      if (["declined", "cancelled", "completed"].includes(from)) {
        // 409 Conflict: a finished order never changes again
        return { status: 409, error: `This order is already ${from}, so it can't change now.` };
      }
      if ((status === "accepted" || status === "declined") && !isFarmer) {
        return { status: 403, error: "Only the farmer who sells this crop can accept or decline the order." };
      }
      if ((status === "accepted" || status === "declined") && from !== "pending") {
        return { status: 409, error: `This order is already ${from}. Only a waiting order can be accepted or declined.` };
      }
      if (status === "completed" && !isFarmer) {
        return { status: 403, error: "Only the farmer can mark the order as completed." };
      }
      if (status === "completed" && from !== "accepted") {
        return { status: 409, error: `Only an accepted order can be marked as completed. This one is ${from}.` };
      }
      if (status === "cancelled" && isFarmer && from === "pending") {
        // The farmer says no to a waiting order with "Decline", so the buyer sees the right word
        return { status: 409, error: "This order is still waiting. Use Decline instead." };
      }
      if (status === "cancelled" && from === "accepted" && reason.length < 5) {
        // An accepted order is an agreement, so cancelling it needs a short reason for the other person
        return { status: 400, error: "Write a short reason (at least 5 characters), so the other person knows why." };
      }

      // 2c. Do the kilos go back to the listing? Yes for declined and cancelled, except when the
      //     farmer cancels an accepted order and says the crop can't be sold anymore.
      const farmerKeepsOut = status === "cancelled" && isFarmer && from === "accepted" && body.returnStock === false;
      const putBack = (status === "declined" || status === "cancelled") && !farmerKeepsOut && data.stockReturned !== true;
      // A transaction must do ALL its reads before any write, so read the listing now
      const listing = putBack ? await transaction.get(adminDb.collection("listings").doc(data.listingId)) : null;

      // 2d. WRITE
      // STOCK COMES BACK ONLY ONCE, for two reasons:
      //   1. We only get here if the order was still pending or accepted (checked above), and this
      //      same transaction moves it to a FINAL status. If two clicks or two tabs try at the same
      //      moment, Firestore runs the second one again with the new data: it sees "cancelled" and
      //      stops with 409.
      //   2. The order remembers stockReturned: true, and we never put kilos back when it is true.
      const orderChanges = { status: status, changedBy: isFarmer ? "farmer" : "buyer", changedAt: FieldValue.serverTimestamp() };
      if (reason) orderChanges.statusReason = reason;
      if (status === "accepted" && structured) {
        const choice = readPickupPayment(body, data.town); // pickup.js
        if (choice.error) return { status: 400, error: choice.error };
        Object.assign(orderChanges, choice); // pickupLocation, pickupNotes, paymentMethod + the 2 text lines
      } else if (status === "accepted") {
        orderChanges.pickupDetails = pickupDetails;
        orderChanges.paymentDetails = paymentDetails;
      }
      if (putBack) orderChanges.stockReturned = putKilosBack(transaction, listing, data.quantityKg);
      if (farmerKeepsOut) orderChanges.stockReturned = false;
      transaction.update(orderRef, orderChanges);

      const updated = { id: order.id, ...data, ...orderChanges, changedAt: new Date().toISOString(), createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null };
      return { status: 200, order: hideContacts(updated, isBuyer ? "buyer" : "farmer"), from: from, isFarmer: isFarmer, raw: data };
    });

    // 3. Answer
    if (result.error) {
      return res.status(result.status).json({ error: result.error }); // 400, 403, 404 or 409
    }
    // Both people's pages update, and the Marketplace too (declined or cancelled kilos go back)
    await tellPages([result.order.buyerId, result.order.farmerId], true);

    // The automatic notice in their chat, from the person who made the change
    const order = result.order;
    const name = orderName(result.raw);
    const why = reason ? ` Reason: ${reason}` : "";
    const otherId = result.isFarmer ? order.buyerId : order.farmerId;
    let notice = "";
    if (status === "accepted") notice = `Order accepted: ${name} (₱${order.total}). The pickup and payment details are on the Orders page.`;
    if (status === "declined") notice = `Order declined: ${name}.${why}`;
    if (status === "cancelled") notice = `Order cancelled by the ${result.isFarmer ? "farmer" : "buyer"}: ${name}.${why}`;
    if (notice) await sendOrderNotice(req.user, otherId, notice);

    // NOTIFICATION for the OTHER person (never the one who made the change)
    const farmerName = order.farmerName || "The farmer";
    const changer = result.isFarmer ? farmerName : order.buyerName || "The buyer";
    const notes = {
      accepted: ["Order accepted", `${farmerName} accepted your ${name} order. The pickup and payment details are on the Orders page.`],
      declined: ["Order declined", `${farmerName} declined your ${name} order.${why}`],
      cancelled: ["Order cancelled", `${changer} cancelled the ${name} order.${why}`],
      completed: ["Order completed", `${farmerName} marked your ${name} order as completed. Thank you for buying local!`],
    };
    await notify({
      userId: otherId,
      key: `order_${order.id}_${status}`, // one per order per status: no duplicates
      type: "order",
      title: notes[status][0],
      text: notes[status][1],
      link: "/orders",
    });

    res.status(200).json(order); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't change the order. Please try again." }); // 500
  }
});

// ---- PATCH /api/orders/:id/quantity: the buyer changes the kilos of a WAITING order (Dec 3) ----
// React sends { quantityKg: 8 }. Only while the order is pending (the farmer hasn't answered yet).
// The listing's stock changes by the DIFFERENCE, in one transaction:
//   5 kg -> 8 kg: 3 more kilos are taken from the listing (if it still has them)
//   5 kg -> 2 kg: 3 kilos go back to the listing
router.patch("/:id/quantity", requireLogin, requireBuyer, async (req, res) => {
  const quantityKg = req.body && req.body.quantityKg;
  if (!isKilos(quantityKg)) {
    return res.status(400).json({ error: KILOS_ERROR }); // 400 (up to 2 decimals, see kilos.js)
  }
  try {
    const result = await adminDb.runTransaction(async (transaction) => {
      const orderRef = adminDb.collection("orders").doc(req.params.id);
      const order = await transaction.get(orderRef);
      if (!order.exists) return { status: 404, error: "This order doesn't exist anymore." };
      const data = order.data();
      if (data.buyerId !== req.user.uid) return { status: 403, error: "This isn't your order." };
      if (data.status !== "pending") {
        return { status: 409, error: `This order is already ${data.status}, so its kilos can't change. Message the farmer instead.` };
      }
      const difference = roundTwo(quantityKg - data.quantityKg); // more (+) or fewer (-) kilos
      let soldOut = null; // the farmer's "Sold out" note, if the listing reaches 0 kg
      if (difference === 0) return { status: 400, error: "That's the same number of kilos." };
      const listing = await transaction.get(adminDb.collection("listings").doc(data.listingId));
      if (difference > 0) {
        // MORE kilos: the listing must still be for sale and have them
        if (!listing.exists) return { status: 404, error: "The farmer deleted this listing, so you can't add kilos." };
        const stock = listing.data();
        if (stock.status !== "available" || stock.quantityKg < difference) {
          const most = data.quantityKg + (stock.status === "available" ? stock.quantityKg : 0);
          return { status: 409, error: `The farmer only has ${stock.status === "available" ? stock.quantityKg : 0} kg more. The most you can order is ${most} kg.` };
        }
        const left = Math.round((stock.quantityKg - difference) * 100) / 100;
        transaction.update(listing.ref, left === 0 ? { quantityKg: 0, status: "sold" } : { quantityKg: left });
        if (left === 0) soldOut = soldOutNote(data.farmerId, listing.id, stock.title || cleanCropName(stock.crop));
      } else {
        // FEWER kilos: give the difference back
        putKilosBack(transaction, listing, -difference);
      }
      const changes = { quantityKg: quantityKg, total: Math.round(quantityKg * data.pricePerKg * 100) / 100 };
      transaction.update(orderRef, changes);
      return { status: 200, order: hideContacts({ id: order.id, ...data, ...changes, createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null }, "buyer"), before: data.quantityKg, soldOut: soldOut };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    await tellPages([result.order.buyerId, result.order.farmerId], true);
    await sendOrderNotice(req.user, result.order.farmerId, `Order changed: ${result.before} kg → ${orderName(result.order)} (₱${result.order.total}).`);
    // One "Order changed" note per order: a second change moves the SAME note back to the top
    const notes = [
      {
        userId: result.order.farmerId,
        key: `order_${result.order.id}_kilos`,
        type: "order",
        title: "Order changed",
        text: `${result.order.buyerName || "The buyer"} changed their order to ${orderName(result.order)} (was ${result.before} kg).`,
        link: "/orders",
      },
    ];
    if (result.soldOut) notes.push(result.soldOut);
    await notify(notes);
    res.status(200).json(result.order); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't change the kilos. Please try again." }); // 500
  }
});

export default router;

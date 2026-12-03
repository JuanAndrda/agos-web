// messages.js: messages between a buyer and a farmer, and the farmer's OFFERS inside a chat
// (added Dec 3).
//
// How it is saved in Firestore:
//   chats/<buyerId>_<farmerId>              one conversation between ONE buyer and ONE farmer:
//                                           both names, the last message, and the unread counts
//   chats/<chatId>/messages/<messageId>     the messages of that conversation (a "subcollection")
// The chat ID is always "<buyerId>_<farmerId>", so the same two people always get the same chat.
//
// A message is either
//   type "text":  { text }
//   type "notice": { text }, an automatic line about an order (see sendOrderNotice below)
//   type "offer": { offer: { listingId, crop, title, quantityKg, pricePerKg, total,
//                            pickupDetails, paymentDetails, status, orderId } }
// An OFFER is the farmer saying "I can sell you 20 kg of my Tomato at ₱55/kg, pick up at...".
// When the buyer presses Accept, the server makes a normal order that is already "accepted"
// (the farmer agreed by sending the offer), and lowers the listing's stock, in ONE transaction,
// the same way as POST /api/orders. The order then shows on both people's Orders page.
//
// Real-time: after every change we call tellPages() (live.js), so the other person's open
// chat and inbox reload by themselves.
//
// Endpoints:
//   GET   /api/messages                                 -> my conversations (the inbox)
//   GET   /api/messages/unread                          -> how many messages I haven't read (the badge)
//   GET   /api/messages/with/:otherId                   -> one conversation (and mark it read)
//   POST  /api/messages/with/:otherId                   -> send a text message
//   POST  /api/messages/with/:otherId/offers            -> send an offer (farmers)
//   PATCH /api/messages/with/:otherId/offers/:messageId -> accept, decline or withdraw an offer
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, requireFarmer, getProfile } from "./auth.js";
import { cleanCropName } from "./crops.js";
import { tellPages } from "./live.js";
import { notify, peso, soldOutNote, itemName } from "./notifications.js";
import { personInfo, userPhotoUrl } from "./profile.js";
import { isKilos, KILOS_ERROR, roundTwo } from "./kilos.js";
import { readPickupPayment } from "./pickup.js";

const router = express.Router();
const MAX_TEXT = 1000; // the longest message, in characters
const SHOWN_MESSAGES = 200; // a conversation shows its newest 200 messages

// Firestore saves times as Timestamps; we send React text like "2026-12-03T05:30:00.000Z"
function timeText(timestamp) {
  return timestamp ? timestamp.toDate().toISOString() : null;
}

// Finds the OTHER person and works out the chat ID.
// Messages are only between a buyer and a farmer, so a buyer can't message a buyer.
// Gives back { chatId, other, buyerId, farmerId } or { status, error }.
async function findChat(me, otherId) {
  if (otherId === me.uid) return { status: 400, error: "You can't send a message to yourself." }; // 400
  const profile = await getProfile(otherId); // kept in memory for 5 minutes (auth.js)
  if (!profile) return { status: 404, error: "We couldn't find this person." }; // 404
  const other = { id: otherId, name: profile.name || "", role: profile.role, photoUrl: userPhotoUrl(otherId, profile.photoVersion) };
  const roles = [me.role, other.role].sort().join("+"); // "buyer+farmer" when it is one of each
  if (roles !== "buyer+farmer") {
    return { status: 400, error: "Messages are between a buyer and a farmer." }; // 400
  }
  const buyerId = me.role === "buyer" ? me.uid : otherId;
  const farmerId = me.role === "farmer" ? me.uid : otherId;
  return { chatId: buyerId + "_" + farmerId, other: other, buyerId: buyerId, farmerId: farmerId };
}

// Saves a new message and updates the conversation's last message and the other person's
// unread count. A "batch" saves both together.
// countUnread = false for order notices: the bell (notifications.js) already tells the other
// person about the order, so the notice doesn't ALSO add a number on the chat icon.
async function saveMessage(me, chat, message, preview, countUnread = true) {
  const chatRef = adminDb.collection("chats").doc(chat.chatId);
  const messageRef = chatRef.collection("messages").doc(); // a new empty document with a new ID
  const batch = adminDb.batch();
  batch.set(messageRef, { ...message, senderId: me.uid, senderName: me.name || "", createdAt: FieldValue.serverTimestamp() });
  // merge: true = add these fields to the chat, or make the chat if it doesn't exist yet
  batch.set(
    chatRef,
    {
      buyerId: chat.buyerId,
      farmerId: chat.farmerId,
      participants: [chat.buyerId, chat.farmerId], // lets us find "my chats" with one query
      names: { [me.uid]: me.name || "", [chat.other.id]: chat.other.name },
      lastMessage: preview.slice(0, 120),
      lastSenderId: me.uid,
      lastAt: FieldValue.serverTimestamp(),
      // FieldValue.increment(1) adds 1 on the database itself, so two messages at once both count
      unread: { [chat.other.id]: FieldValue.increment(countUnread ? 1 : 0) },
    },
    { merge: true }
  );
  await batch.commit();
  await tellPages([me.uid, chat.other.id], false); // both people's open pages reload
  return messageRef.id;
}

// ORDER NOTICES (Dec 3): when an order is accepted, declined, cancelled or its kilos change,
// orders.js posts a short automatic message in the chat of the buyer and the farmer, like
// "Order declined: 5 kg Tomato. Reason: sold out at the market". It is a message of type
// "notice": Messages.js shows it as a small grey line instead of a chat bubble. It does NOT add
// to the chat icon's number, because the bell already shows the same event (no double alerts).
// "me" = the person who made the change (req.user). A failed notice never undoes the order change.
export async function sendOrderNotice(me, otherId, text) {
  try {
    const chat = await findChat(me, otherId);
    if (chat.error) return;
    await saveMessage(me, chat, { type: "notice", text: text }, text, false);
  } catch (error) {
    console.error("The order notice wasn't sent:", error);
  }
}

function messageToJson(doc) {
  const data = doc.data();
  return { id: doc.id, ...data, createdAt: timeText(data.createdAt) };
}

router.use((req, res, next) => {
  if (!adminDb) {
    return res.status(503).json({ error: "Messages are off because our server has no Firebase key yet." }); // 503
  }
  next();
});

// ---- GET /api/messages: my conversations, newest first (the inbox) ----
router.get("/", requireLogin, async (req, res) => {
  try {
    // "array-contains": the chats whose participants list has my ID in it
    const snapshot = await adminDb.collection("chats").where("participants", "array-contains", req.user.uid).get();
    const chats = snapshot.docs.map((doc) => {
      const data = doc.data();
      const otherId = data.buyerId === req.user.uid ? data.farmerId : data.buyerId;
      return {
        id: doc.id,
        otherId: otherId,
        otherName: (data.names && data.names[otherId]) || "",
        otherRole: data.buyerId === otherId ? "buyer" : "farmer",
        lastMessage: data.lastMessage || "",
        lastFromMe: data.lastSenderId === req.user.uid,
        lastAt: timeText(data.lastAt),
        unread: (data.unread && data.unread[req.user.uid]) || 0,
      };
    });
    // Dec 3: each person's profile picture for the avatar (getProfile keeps profiles 5 minutes,
    // and Promise.all reads them all at the same time)
    await Promise.all(
      chats.map(async (c) => {
        c.otherPhoto = (await personInfo(c.otherId)).photoUrl;
      })
    );
    chats.sort((a, b) => (b.lastAt || "").localeCompare(a.lastAt || ""));
    res.status(200).json(chats); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load your messages. Please try again." }); // 500
  }
});

// ---- GET /api/messages/unread: the number on the Messages icon ----
router.get("/unread", requireLogin, async (req, res) => {
  try {
    const snapshot = await adminDb.collection("chats").where("participants", "array-contains", req.user.uid).get();
    let count = 0;
    for (const doc of snapshot.docs) {
      const unread = doc.data().unread || {};
      count += unread[req.user.uid] || 0;
    }
    res.status(200).json({ unread: count }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't count your messages." }); // 500
  }
});

// ---- GET /api/messages/with/:otherId: one conversation ----
// Opening it means I read it, so my unread count for this chat goes back to 0.
router.get("/with/:otherId", requireLogin, async (req, res) => {
  try {
    const chat = await findChat(req.user, req.params.otherId);
    if (chat.error) return res.status(chat.status).json({ error: chat.error });
    const chatRef = adminDb.collection("chats").doc(chat.chatId);
    // Dec 3 (speed): the chat and its messages are read AT THE SAME TIME (Promise.all), not one
    // after the other. The newest 200 messages, then turned around so the oldest is at the top.
    const [chatDoc, snapshot] = await Promise.all([
      chatRef.get(),
      chatRef.collection("messages").orderBy("createdAt", "desc").limit(SHOWN_MESSAGES).get(),
    ]);
    const messages = snapshot.docs.map(messageToJson).reverse();
    // "justRead" is true when this request marked new messages as read
    const justRead = chatDoc.exists && (chatDoc.data().unread || {})[req.user.uid] > 0;
    if (justRead) {
      // Only write when there is something to reset, to save database writes.
      // (No live signal here: before Dec 3 it made the open chat load itself a second time.
      // Messages.js sees "justRead" and tells the top bar's unread number directly instead.)
      await chatRef.update({ ["unread." + req.user.uid]: 0 });
    }
    res.status(200).json({ chatId: chat.chatId, other: chat.other, messages: messages, justRead: justRead }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load this conversation. Please try again." }); // 500
  }
});

// ---- POST /api/messages/with/:otherId: send a text message ----
// React sends { text: "Hello! Is the tomato still available?" }
router.post("/with/:otherId", requireLogin, async (req, res) => {
  const text = String((req.body && req.body.text) || "").trim();
  if (text.length === 0 || text.length > MAX_TEXT) {
    return res.status(400).json({ error: `Write a message of 1 to ${MAX_TEXT} characters.` }); // 400
  }
  try {
    const chat = await findChat(req.user, req.params.otherId);
    if (chat.error) return res.status(chat.status).json({ error: chat.error });
    const id = await saveMessage(req.user, chat, { type: "text", text: text }, text);
    res.status(201).json({ id: id }); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't send your message. Please try again." }); // 500
  }
});

// ---- POST /api/messages/with/:otherId/offers: the farmer sends an offer ----
// React sends { listingId, quantityKg, pricePerKg, pickupLocation, pickupNotes, paymentMethod }.
// Dec 3: the pickup place and the payment method are chosen from lists (pickup.js). The older
// free-text form { pickupDetails, paymentDetails } still works for anyone still sending it.
// The stock is NOT taken yet: it is checked and lowered when the buyer accepts.
router.post("/with/:otherId/offers", requireLogin, requireFarmer, async (req, res) => {
  const body = req.body || {};
  const quantityKg = Number(body.quantityKg);
  const pricePerKg = Number(body.pricePerKg);
  const structured = body.pickupLocation !== undefined || body.paymentMethod !== undefined; // the Dec 3 lists
  const pickupDetails = String(body.pickupDetails || "").trim();
  const paymentDetails = String(body.paymentDetails || "").trim();
  // 1. Check the data
  const problems = [];
  if (typeof body.listingId !== "string" || body.listingId === "") problems.push("Choose one of your listings.");
  if (!isKilos(quantityKg)) problems.push(KILOS_ERROR);
  if (!(pricePerKg > 0 && pricePerKg <= 10000)) problems.push("Price must be more than ₱0 and at most ₱10,000 per kg.");
  if (!structured && (pickupDetails.length < 5 || pickupDetails.length > 300)) problems.push("Write where and when the buyer can pick up the crop (5 to 300 characters).");
  if (!structured && (paymentDetails.length < 5 || paymentDetails.length > 300)) problems.push("Write how the buyer should pay (5 to 300 characters).");
  if (problems.length > 0) return res.status(400).json({ error: problems.join(" ") }); // 400

  try {
    const chat = await findChat(req.user, req.params.otherId);
    if (chat.error) return res.status(chat.status).json({ error: chat.error });
    // 2. Check the listing: it must be MINE, for sale, and have enough kilos right now
    const listingDoc = await adminDb.collection("listings").doc(body.listingId).get();
    if (!listingDoc.exists) return res.status(404).json({ error: "This listing doesn't exist anymore." }); // 404
    const listing = listingDoc.data();
    if (listing.ownerId !== req.user.uid) return res.status(403).json({ error: "You can only offer your own listings." }); // 403
    if (listing.status !== "available" || listing.quantityKg <= 0) {
      return res.status(409).json({ error: "This listing is sold out. Restock it first on My Listings." }); // 409
    }
    if (quantityKg > listing.quantityKg) {
      return res.status(409).json({ error: `You only have ${listing.quantityKg} kg of ${cleanCropName(listing.crop)} left.` }); // 409
    }
    // The pickup place list depends on the listing's town, so it is checked here (pickup.js)
    let choice = { pickupDetails: pickupDetails, paymentDetails: paymentDetails };
    if (structured) {
      choice = readPickupPayment(body, listing.town);
      if (choice.error) return res.status(400).json({ error: choice.error }); // 400
    }
    // Dec 3 night: an offer sent from a Demand request remembers that request. It must be an
    // open request of THIS buyer for THIS crop.
    let requestId = null;
    if (body.requestId !== undefined && body.requestId !== null) {
      const requestDoc = typeof body.requestId === "string" && body.requestId ? await adminDb.collection("requests").doc(body.requestId).get() : null;
      const request = requestDoc && requestDoc.exists ? requestDoc.data() : null;
      if (!request || request.buyerId !== chat.buyerId || request.status !== "open" || (request.crop !== listing.crop && request.crop !== cleanCropName(listing.crop))) {
        return res.status(400).json({ error: "This offer doesn't match an open request of this buyer for this crop." }); // 400
      }
      requestId = requestDoc.id;
    }
    // 3. Save the offer as a message
    const offer = {
      requestId: requestId, // the buyer request it answers, or null
      listingId: listingDoc.id,
      crop: cleanCropName(listing.crop),
      title: listing.title || "",
      quantityKg: quantityKg,
      pricePerKg: pricePerKg,
      total: Math.round(quantityKg * pricePerKg * 100) / 100, // rounded to centavos
      // Dec 3: the chosen place, notes and payment method (empty for older offers), and the two
      // lines of text every order shows
      pickupLocation: choice.pickupLocation || "",
      pickupNotes: choice.pickupNotes || "",
      paymentMethod: choice.paymentMethod || "",
      pickupDetails: choice.pickupDetails,
      paymentDetails: choice.paymentDetails,
      status: "open", // open -> accepted / declined (buyer) or withdrawn (farmer)
      orderId: null,
    };
    const preview = `Offer: ${quantityKg} kg ${offer.crop} at ₱${pricePerKg}/kg`;
    const id = await saveMessage(req.user, chat, { type: "offer", offer: offer }, preview);
    // NOTIFICATION for the buyer: an answer to what they need (the key = this offer's message ID)
    await notify({
      userId: chat.buyerId,
      key: `offer_${id}`,
      type: "offer",
      title: "New offer",
      text: `${req.user.name || "A farmer"} offered you ${quantityKg} kg ${itemName(offer.title, offer.crop)} at ${peso(pricePerKg)}/kg (${peso(offer.total)}).`,
      link: `/messages/${chat.farmerId}`,
    });
    res.status(201).json({ id: id }); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't send your offer. Please try again." }); // 500
  }
});

// ---- PATCH /api/messages/with/:otherId/offers/:messageId: answer an offer ----
// React sends { action: "accept" } or "decline" (the buyer), or "withdraw" (the farmer).
router.patch("/with/:otherId/offers/:messageId", requireLogin, async (req, res) => {
  const action = req.body && req.body.action;
  if (!["accept", "decline", "withdraw"].includes(action)) {
    return res.status(400).json({ error: 'action must be "accept", "decline" or "withdraw".' }); // 400
  }
  try {
    const chat = await findChat(req.user, req.params.otherId);
    if (chat.error) return res.status(chat.status).json({ error: chat.error });
    if (action !== "withdraw" && req.user.role !== "buyer") {
      return res.status(403).json({ error: "Only the buyer can accept or decline an offer." }); // 403
    }
    if (action === "withdraw" && req.user.role !== "farmer") {
      return res.status(403).json({ error: "Only the farmer who sent the offer can withdraw it." }); // 403
    }
    const messageRef = adminDb.collection("chats").doc(chat.chatId).collection("messages").doc(req.params.messageId);

    // A TRANSACTION, like POST /api/orders: read the offer and the listing, check them, then
    // write the order, the new stock and the offer's new status as ONE step. So two clicks on
    // Accept can never make two orders, and nobody can get kilos that were just sold.
    const result = await adminDb.runTransaction(async (transaction) => {
      // READ the offer
      const messageDoc = await transaction.get(messageRef);
      if (!messageDoc.exists || messageDoc.data().type !== "offer") {
        return { status: 404, error: "This offer doesn't exist anymore." }; // 404
      }
      const offer = messageDoc.data().offer;
      if (offer.status !== "open") {
        return { status: 409, error: `This offer is already ${offer.status}.` }; // 409 Conflict
      }
      if (action !== "accept") {
        // Decline or withdraw: only the offer's status changes. No stock was taken.
        transaction.update(messageRef, { "offer.status": action === "decline" ? "declined" : "withdrawn" });
        return { status: 200, offer: offer };
      }

      // ACCEPT: read the listing and check the stock NOW (it may have changed since the offer)
      const listingRef = adminDb.collection("listings").doc(offer.listingId);
      const listingDoc = await transaction.get(listingRef);
      if (!listingDoc.exists) return { status: 404, error: "The farmer deleted this listing, so the offer can't be accepted." };
      const listing = listingDoc.data();
      if (listing.status !== "available" || listing.quantityKg < offer.quantityKg) {
        return { status: 409, error: `Only ${listing.quantityKg} kg is left now, so this offer can't be accepted. Ask the farmer for a new offer.` };
      }
      // WRITE 1: lower the stock (at 0 kg the listing is sold out)
      const left = Math.round((listing.quantityKg - offer.quantityKg) * 100) / 100;
      const listingChanges = { quantityKg: left };
      if (left === 0) listingChanges.status = "sold";
      transaction.update(listingRef, listingChanges);
      const soldOut = left === 0 ? soldOutNote(chat.farmerId, listingRef.id, listing.title || offer.crop) : null;
      // WRITE 2: a normal order, already accepted, with the pickup and payment details
      const orderRef = adminDb.collection("orders").doc();
      transaction.set(orderRef, {
        listingId: offer.listingId,
        crop: offer.crop,
        title: offer.title,
        photoVersion: listing.photoVersion || null, // the listing's photo, for the order's picture
        quantityKg: offer.quantityKg,
        pricePerKg: offer.pricePerKg, // the offered price, not the listing price
        total: offer.total,
        town: listing.town,
        buyerId: chat.buyerId,
        buyerName: req.user.name || "",
        buyerEmail: req.user.email || "",
        farmerId: chat.farmerId,
        farmerName: listing.ownerName || chat.other.name,
        farmerContact: listing.contactNumber || "",
        status: "accepted",
        pickupDetails: offer.pickupDetails,
        paymentDetails: offer.paymentDetails,
        pickupLocation: offer.pickupLocation || "",
        pickupNotes: offer.pickupNotes || "",
        paymentMethod: offer.paymentMethod || "",
        fromOffer: true, // so the Orders page can say "From an offer in Messages"
        createdAt: FieldValue.serverTimestamp(),
      });
      // WRITE 3: the offer is accepted and remembers its order
      transaction.update(messageRef, { "offer.status": "accepted", "offer.orderId": orderRef.id });
      return { status: 200, orderId: orderRef.id, offer: offer, soldOut: soldOut };
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    // Both people's pages update; the Marketplace too when stock went down
    await tellPages([chat.buyerId, chat.farmerId], action === "accept");
    // NOTIFICATION for the other person: the farmer hears the buyer's answer, the buyer hears
    // that an offer was withdrawn. The key = the offer + the answer, so it can't repeat.
    const what = `${result.offer.quantityKg} kg ${result.offer.crop}`;
    const notes = [];
    if (action === "accept") {
      notes.push({ userId: chat.farmerId, key: `offer_${req.params.messageId}_accept`, type: "offer", title: "Offer accepted", text: `${req.user.name || "The buyer"} accepted your offer of ${what}. It is on your Orders page now.`, link: "/orders" });
      if (result.soldOut) notes.push(result.soldOut);
    }
    if (action === "decline") {
      notes.push({ userId: chat.farmerId, key: `offer_${req.params.messageId}_decline`, type: "offer", title: "Offer declined", text: `${req.user.name || "The buyer"} declined your offer of ${what}.`, link: `/messages/${chat.buyerId}` });
    }
    if (action === "withdraw") {
      notes.push({ userId: chat.buyerId, key: `offer_${req.params.messageId}_withdraw`, type: "offer", title: "Offer withdrawn", text: `${req.user.name || "The farmer"} withdrew their offer of ${what}.`, link: `/messages/${chat.farmerId}` });
    }
    await notify(notes);
    res.status(200).json({ status: action, orderId: result.orderId || null }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't answer the offer. Please try again." }); // 500
  }
});

export default router;

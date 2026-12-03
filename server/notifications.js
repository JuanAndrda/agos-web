// notifications.js: the bell in the top bar (added Dec 3).
//
// WHERE THEY ARE SAVED: each person's notifications are in a small collection INSIDE their user
// document: users/<uid>/notifications/<key>. Only our server reads and writes it (firestore.rules
// gives the browser no access to it), the same as orders and messages.
//
// One notification looks like this:
//   { type: "order", title: "New order", text: "Ben Santos ordered 5 kg Tomato (₱200)",
//     link: "/orders", read: false, createdAt: <time> }
//
// NO DUPLICATES: the document's ID is a KEY made from the event itself, like
// "order_abc123_accepted". The same event always makes the same key, so saving it twice just
// writes the same document again; it can never become two notifications.
// Some events can really happen again (the buyer changes the kilos twice, a listing sells out,
// is restocked and sells out again). Those keep ONE notification that moves back to the top
// as "unread", instead of piling up.
//
// REAL-TIME: after saving, we touch the signal document live/notes_<uid> (like live.js does).
// The bell (NotificationBell.js) listens to it with onSnapshot and loads the new number at once,
// in every open tab and on every device. Marking as read touches the same signal, so the other
// tabs update too.
//
// WHO GETS WHAT: a notification goes to ONE person (the uid), so buyers only get buyer events
// and farmers only get farmer events. New chat messages are NOT here: they already have their
// own number on the chat icon, so one message never shows up twice.
//
// Endpoints:
//   GET   /api/notifications          -> { unread, notifications: [newest first] }
//   GET   /api/notifications/unread   -> { unread }  (just the number, for the bell)
//   PATCH /api/notifications/read     -> mark some { ids: [...] } or all { all: true } as read
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin } from "./auth.js";

const router = express.Router();
const MAX_SHOWN = 50; // the most notifications one request gives back

// users/<uid>/notifications
function notesOf(uid) {
  return adminDb.collection("users").doc(uid).collection("notifications");
}

// A key can only have letters, numbers, _ and - (it becomes a document ID)
function cleanKey(key) {
  return String(key).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 150);
}

// SAVE notifications. "list" is one or more { userId, key, type, title, text, link }.
// Other files call it after a change is saved, like: await notify({ userId: farmerId, ... }).
// A failed notification never undoes the order or listing change, so we only log the error.
export async function notify(list) {
  if (!adminDb) return;
  const items = (Array.isArray(list) ? list : [list]).filter((n) => n && n.userId && n.key);
  if (items.length === 0) return;
  try {
    // A batch can hold 500 writes, so we send them in groups of 200 (each person = 2 writes:
    // the notification and their signal)
    for (let start = 0; start < items.length; start += 200) {
      const batch = adminDb.batch();
      const people = new Set();
      for (const n of items.slice(start, start + 200)) {
        batch.set(notesOf(n.userId).doc(cleanKey(n.key)), {
          type: n.type || "other",
          title: String(n.title || "").slice(0, 80),
          text: String(n.text || "").slice(0, 200),
          link: n.link || "/",
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        people.add(n.userId);
      }
      for (const uid of people) {
        batch.set(adminDb.collection("live").doc("notes_" + uid), { at: FieldValue.serverTimestamp() });
      }
      await batch.commit();
    }
  } catch (error) {
    console.error("The notification wasn't saved:", error);
  }
}

// The name of a listing in a sentence: "Rosa's Okra" (the title already says the crop),
// "Fresh from Oton (Okra)" (it doesn't), or just "Okra" (no title)
export function itemName(title, crop) {
  if (!title || title === crop) return crop;
  return title.toLowerCase().includes(String(crop).toLowerCase()) ? title : `${title} (${crop})`;
}

// "₱1,250" or "₱62.50", for the notification texts
export function peso(amount) {
  return "₱" + Number(amount).toLocaleString("en-PH", { maximumFractionDigits: 2 });
}

// The note a farmer gets when a listing reaches 0 kg because of an order. The key is the
// listing, so a listing that sells out, is restocked and sells out again keeps ONE note.
export function soldOutNote(farmerId, listingId, name) {
  return {
    userId: farmerId,
    key: `listing_${listingId}_soldout`,
    type: "stock",
    title: "Sold out",
    text: `Your ${name} listing sold out. Restock it on My Listings when you have more.`,
    link: "/my-listings",
  };
}

// Tells this person's other tabs and devices "your notifications changed"
async function tellMyBell(uid) {
  await adminDb.collection("live").doc("notes_" + uid).set({ at: FieldValue.serverTimestamp() });
}

function toJson(doc) {
  const data = doc.data();
  return {
    id: doc.id,
    type: data.type,
    title: data.title,
    text: data.text,
    link: data.link,
    read: data.read === true,
    createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
  };
}

// How many are unread. count() asks Firestore for the NUMBER only, without downloading them.
async function countUnread(uid) {
  const snapshot = await notesOf(uid).where("read", "==", false).count().get();
  return snapshot.data().count;
}

router.use((req, res, next) => {
  if (!adminDb) {
    return res.status(503).json({ error: "Notifications are off because our server has no Firebase key yet." }); // 503
  }
  next();
});

// ---- GET /api/notifications?limit=20: my notifications, newest first ----
router.get("/", requireLogin, async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), MAX_SHOWN);
  try {
    // Both at the same time: the list and the unread number
    const [snapshot, unread] = await Promise.all([
      notesOf(req.user.uid).orderBy("createdAt", "desc").limit(limit).get(),
      countUnread(req.user.uid),
    ]);
    res.status(200).json({ unread: unread, notifications: snapshot.docs.map(toJson) }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load your notifications. Please try again." }); // 500
  }
});

// ---- GET /api/notifications/unread: just the number on the bell ----
router.get("/unread", requireLogin, async (req, res) => {
  try {
    res.status(200).json({ unread: await countUnread(req.user.uid) }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't count your notifications." }); // 500
  }
});

// ---- PATCH /api/notifications/read: mark as read ----
// React sends { ids: ["order_abc_accepted", ...] } (the ones the person saw or clicked)
// or { all: true } ("Mark all as read"). Only MY notifications can change, because we only
// look inside users/<my uid>/notifications.
router.patch("/read", requireLogin, async (req, res) => {
  const body = req.body || {};
  try {
    let refs = [];
    if (body.all === true) {
      const snapshot = await notesOf(req.user.uid).where("read", "==", false).limit(400).get();
      refs = snapshot.docs.map((doc) => doc.ref);
    } else if (Array.isArray(body.ids) && body.ids.length > 0 && body.ids.length <= MAX_SHOWN) {
      const docs = await adminDb.getAll(...body.ids.map((id) => notesOf(req.user.uid).doc(cleanKey(id))));
      refs = docs.filter((doc) => doc.exists && doc.data().read !== true).map((doc) => doc.ref);
    } else {
      return res.status(400).json({ error: `Send { all: true } or { ids: [...] } with 1 to ${MAX_SHOWN} IDs.` }); // 400
    }
    if (refs.length > 0) {
      const batch = adminDb.batch();
      for (const ref of refs) batch.update(ref, { read: true });
      await batch.commit();
      await tellMyBell(req.user.uid); // my other tabs and devices update their number
    }
    res.status(200).json({ marked: refs.length, unread: await countUnread(req.user.uid) }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't mark your notifications as read." }); // 500
  }
});

export default router;

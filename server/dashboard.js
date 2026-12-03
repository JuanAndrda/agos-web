// dashboard.js: the numbers for the Dashboard page (added Dec 3). ONE endpoint:
//   GET /api/dashboard -> a summary made from REAL data in our database
// It answers differently for each role, because a farmer and a buyer need different things:
//   farmer: listings, stock, orders, buyer demand for the crops they grow
//   buyer:  orders, money spent, farmers they follow and their new crops, their own requests
// Everything is counted on the server, so the page gets a few small numbers and lists instead
// of downloading every order and listing.
import express from "express";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin } from "./auth.js";
import { toJson as listingToJson } from "./listings.js";
import { cleanCropName } from "./crops.js";
import { photoUrl } from "./photos.js";
import { personInfo } from "./profile.js";

const router = express.Router();

function orderToJson(doc) {
  const data = doc.data();
  return {
    id: doc.id,
    ...data,
    crop: cleanCropName(data.crop),
    thumbUrl: photoUrl(data.listingId, data.photoVersion, true),
    createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
    changedAt: data.changedAt ? data.changedAt.toDate().toISOString() : null,
  };
}

function newestFirst(list, field = "createdAt") {
  return list.sort((a, b) => (b[field] || "").localeCompare(a[field] || ""));
}

// Counts how many orders have each status: { pending: 2, accepted: 1, completed: 4, ... }
function countByStatus(orders) {
  const counts = { pending: 0, accepted: 0, completed: 0, declined: 0, cancelled: 0 };
  for (const o of orders) counts[o.status] = (counts[o.status] || 0) + 1;
  return counts;
}

// Adds up the money of the orders that are agreed or done (accepted + completed)
function sumTotals(orders) {
  return orders.filter((o) => o.status === "accepted" || o.status === "completed").reduce((sum, o) => sum + o.total, 0);
}

// The open requests that haven't passed their needed-by date
async function openRequests() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const snapshot = await adminDb.collection("requests").where("status", "==", "open").get();
  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data(), createdAt: doc.data().createdAt ? doc.data().createdAt.toDate().toISOString() : null }))
    .filter((r) => !(r.neededBy && r.neededBy < today));
}

// Unread messages, for the "Messages" box
async function unreadMessages(uid) {
  const chats = await adminDb.collection("chats").where("participants", "array-contains", uid).get();
  return chats.docs.reduce((sum, doc) => sum + ((doc.data().unread || {})[uid] || 0), 0);
}

// ---- The farmer's dashboard ----
async function farmerDashboard(user) {
  // Dec 3 (speed): all reads at the same time with Promise.all, instead of one after the other
  const [listingsSnap, ordersSnap, followersSnap, requests, unread] = await Promise.all([
    adminDb.collection("listings").where("ownerId", "==", user.uid).get(),
    adminDb.collection("orders").where("farmerId", "==", user.uid).get(),
    adminDb.collection("follows").where("farmerId", "==", user.uid).get(),
    openRequests(),
    unreadMessages(user.uid),
  ]);
  const listings = listingsSnap.docs.map(listingToJson);
  const orders = newestFirst(ordersSnap.docs.map(orderToJson));
  const active = listings.filter((l) => l.status === "available");
  const counts = countByStatus(orders);

  // Demand: open buyer requests for crops this farmer sells (any of their listings)
  const myCrops = new Set(listings.map((l) => l.crop));
  const forMyCrops = newestFirst(requests.filter((r) => myCrops.has(r.crop)));
  // The most wanted crops right now: kilos asked for, per crop, biggest first
  const kgPerCrop = {};
  for (const r of requests) kgPerCrop[r.crop] = (kgPerCrop[r.crop] || 0) + r.quantityKg;
  const topDemand = Object.entries(kgPerCrop)
    .map(([crop, kg]) => ({ crop: crop, kg: kg, youSellThis: myCrops.has(crop) }))
    .sort((a, b) => b.kg - a.kg)
    .slice(0, 5);

  return {
    role: "farmer",
    stats: {
      activeListings: active.length,
      soldOutListings: listings.length - active.length,
      stockKg: Math.round(active.reduce((sum, l) => sum + l.quantityKg, 0) * 100) / 100,
      totalOrders: orders.length,
      pendingOrders: counts.pending,
      acceptedOrders: counts.accepted,
      completedOrders: counts.completed,
      sales: Math.round(sumTotals(orders) * 100) / 100, // accepted + completed, in pesos
      followers: followersSnap.size,
      openRequestsForMyCrops: forMyCrops.length,
      openRequestsAll: requests.length, // Dec 3: every open buyer request (the "Buyer demand" card)
      unreadMessages: unread,
    },
    pendingOrders: orders.filter((o) => o.status === "pending").slice(0, 5), // these need an answer
    lowStock: active.filter((l) => l.quantityKg <= 10).slice(0, 5), // 10 kg or less left
    activeListings: newestFirst(active).slice(0, 4),
    demandForMyCrops: forMyCrops.slice(0, 5),
    topDemand: topDemand,
  };
}

// ---- The buyer's dashboard ----
async function buyerDashboard(user) {
  const [ordersSnap, followsSnap, requestsSnap, unread, available, savedSnap] = await Promise.all([
    adminDb.collection("orders").where("buyerId", "==", user.uid).get(),
    adminDb.collection("follows").where("buyerId", "==", user.uid).get(),
    adminDb.collection("requests").where("buyerId", "==", user.uid).get(),
    unreadMessages(user.uid),
    adminDb.collection("listings").where("status", "==", "available").get(),
    adminDb.collection("listingFollows").where("buyerId", "==", user.uid).get(), // listings I follow
  ]);
  const orders = newestFirst(ordersSnap.docs.map(orderToJson)).map((o) => {
    // Same privacy rule as orders.js: the farmer's number only after the farmer accepts
    if (!["accepted", "completed"].includes(o.status)) delete o.farmerContact;
    return o;
  });
  const counts = countByStatus(orders);

  // The farmers I follow, and the newest crops they have for sale
  const followedIds = followsSnap.docs.map((doc) => doc.data().farmerId);
  const followed = followsSnap.docs.map((doc) => ({ farmerId: doc.data().farmerId, farmerName: doc.data().farmerName }));
  let newFromFollowed = [];
  if (followedIds.length > 0) {
    newFromFollowed = newestFirst(
      available.docs.map(listingToJson).filter((l) => followedIds.includes(l.ownerId))
    ).slice(0, 4);
    for (const l of newFromFollowed) delete l.contactNumber;
    for (const f of followed) {
      f.listingCount = available.docs.filter((doc) => doc.data().ownerId === f.farmerId).length;
    }
  }

  // Dec 3: the 6 farmers shown on the dashboard get their current name and profile picture
  const shownFollowed = await Promise.all(
    followed.slice(0, 6).map(async (f) => {
      const person = await personInfo(f.farmerId);
      return { ...f, farmerName: person.name || f.farmerName, farmerPhoto: person.photoUrl };
    })
  );

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const myRequests = requestsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data(), createdAt: doc.data().createdAt ? doc.data().createdAt.toDate().toISOString() : null }));
  const openMine = newestFirst(myRequests.filter((r) => r.status === "open" && !(r.neededBy && r.neededBy < today)));

  return {
    role: "buyer",
    stats: {
      totalOrders: orders.length,
      pendingOrders: counts.pending,
      acceptedOrders: counts.accepted,
      completedOrders: counts.completed,
      spent: Math.round(sumTotals(orders) * 100) / 100, // accepted + completed, in pesos
      kgBought: Math.round(orders.filter((o) => o.status === "accepted" || o.status === "completed").reduce((sum, o) => sum + o.quantityKg, 0) * 100) / 100,
      following: followed.length,
      followingListings: savedSnap.size,
      // Dec 3: every crop for sale on the Marketplace right now (with kilos left)
      cropsForSale: available.docs.filter((doc) => doc.data().quantityKg > 0).length,
      openRequests: openMine.length,
      unreadMessages: unread,
    },
    recentOrders: orders.slice(0, 5),
    following: shownFollowed,
    newFromFollowed: newFromFollowed,
    myOpenRequests: openMine.slice(0, 4),
  };
}

// ---- GET /api/dashboard ----
router.use((req, res, next) => {
  if (!adminDb) {
    return res.status(503).json({ error: "The dashboard is off because our server has no Firebase key yet." }); // 503
  }
  next();
});

router.get("/", requireLogin, async (req, res) => {
  try {
    if (req.user.role === "farmer") return res.status(200).json(await farmerDashboard(req.user)); // 200 OK
    if (req.user.role === "buyer") return res.status(200).json(await buyerDashboard(req.user)); // 200 OK
    res.status(403).json({ error: "Your account has no role yet." }); // 403
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load your dashboard. Please try again." }); // 500
  }
});

export default router;

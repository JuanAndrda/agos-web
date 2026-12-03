// farmers.js: the farmer's public profile and the buyer's "Following" list (added Dec 3).
//
// Endpoints:
//   GET    /api/farmers/:id              -> one farmer's profile and their crops for sale
//   GET    /api/farmers/following/list   -> the farmers I follow, with their newest crops (buyers)
//   POST   /api/farmers/:id/follow       -> follow a farmer (buyers)
//   DELETE /api/farmers/:id/follow       -> unfollow a farmer (buyers)
//
// Following is saved in its own collection, "follows". One document = one buyer follows one
// farmer. The document ID is "<buyerId>_<farmerId>", so the same buyer can't follow the same
// farmer twice: following again just writes the same document again.
// In our app a "farm" is the farmer's account, so following a farmer = following their farm.
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, requireBuyer, getProfile } from "./auth.js";
import { toJson as listingToJson } from "./listings.js";
import { tellPages } from "./live.js";
import { notify } from "./notifications.js";
import { personInfo, userPhotoUrl } from "./profile.js";

const router = express.Router();

// The ID of one follow document, like "buyer123_farmer456"
function followId(buyerId, farmerId) {
  return buyerId + "_" + farmerId;
}

// A farmer's listings that are for sale, newest first, without the phone number
async function listingsForSale(farmerId) {
  const snapshot = await adminDb.collection("listings").where("ownerId", "==", farmerId).get();
  return snapshot.docs
    .map(listingToJson)
    .filter((l) => l.status === "available")
    .map((l) => {
      delete l.contactNumber; // the phone number is shared only on an accepted order
      return l;
    })
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

// Reads users/<id> and checks that it is a farmer. Gives back the profile, or null.
async function findFarmer(id) {
  const profile = await getProfile(id); // kept in memory for 5 minutes (auth.js)
  if (!profile || profile.role !== "farmer") return null;
  return profile; // { name, email, role }
}

// Runs before every endpoint below: is the server connected to Firebase?
router.use((req, res, next) => {
  if (!adminDb) {
    return res.status(503).json({ error: "This part is off because our server has no Firebase key yet." }); // 503
  }
  next();
});

// ---- GET /api/farmers/following/list: the farmers I follow (buyers only) ----
// Written ABOVE "/:id", so the word "following" is not read as a farmer's ID.
// For each farmer: their name, how many crops they sell, and their 3 newest crops.
router.get("/following/list", requireLogin, requireBuyer, async (req, res) => {
  try {
    const follows = await adminDb.collection("follows").where("buyerId", "==", req.user.uid).get();
    // Promise.all runs the reads for all farmers at the same time, instead of one by one
    const farmers = await Promise.all(
      follows.docs.map(async (doc) => {
        const follow = doc.data();
        // The farmer's listings and their name + profile picture, at the same time
        const [listings, person] = await Promise.all([listingsForSale(follow.farmerId), personInfo(follow.farmerId)]);
        return {
          farmerId: follow.farmerId,
          farmerName: person.name || follow.farmerName,
          farmerPhoto: person.photoUrl, // Dec 3: the profile picture's address, or null
          followedAt: follow.createdAt ? follow.createdAt.toDate().toISOString() : null,
          listingCount: listings.length,
          towns: [...new Set(listings.map((l) => l.town))], // each town once
          newestListings: listings.slice(0, 3),
        };
      })
    );
    // The farmers I followed most recently first
    farmers.sort((a, b) => (b.followedAt || "").localeCompare(a.followedAt || ""));
    res.status(200).json(farmers); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the farmers you follow. Please try again." }); // 500
  }
});

// ---- GET /api/farmers/:id: one farmer's profile ----
// Anyone logged in can see it. It answers with the farmer's name, towns, a few numbers,
// their crops for sale, and "following" (true when the person asking follows this farmer).
router.get("/:id", requireLogin, async (req, res) => {
  try {
    const farmer = await findFarmer(req.params.id);
    if (!farmer) {
      return res.status(404).json({ error: "We couldn't find this farmer." }); // 404 Not Found
    }
    // The 3 reads at the same time (Promise.all), so the page waits for 1 trip instead of 3
    const [listings, followers, orders] = await Promise.all([
      listingsForSale(req.params.id),
      adminDb.collection("follows").where("farmerId", "==", req.params.id).get(),
      adminDb.collection("orders").where("farmerId", "==", req.params.id).get(),
    ]);
    const following = followers.docs.some((doc) => doc.data().buyerId === req.user.uid);

    res.status(200).json({
      id: req.params.id,
      name: farmer.name,
      photoUrl: userPhotoUrl(req.params.id, farmer.photoVersion), // Dec 3: profile picture, or null
      towns: [...new Set(listings.map((l) => l.town))],
      followerCount: followers.size,
      // Completed orders = sales that really happened (both sides agreed and it was picked up)
      completedOrders: orders.docs.filter((doc) => doc.data().status === "completed").length,
      kgForSale: Math.round(listings.reduce((sum, l) => sum + l.quantityKg, 0) * 100) / 100, // rounded: 1.5 + 2.25 kg
      following: following,
      listings: listings,
    }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load this farmer's profile. Please try again." }); // 500
  }
});

// ---- POST /api/farmers/:id/follow: follow a farmer (buyers only) ----
router.post("/:id/follow", requireLogin, requireBuyer, async (req, res) => {
  try {
    const farmer = await findFarmer(req.params.id);
    if (!farmer) {
      return res.status(404).json({ error: "We couldn't find this farmer." }); // 404
    }
    // set() makes the document, or writes over it if it is already there (no double follows)
    await adminDb
      .collection("follows")
      .doc(followId(req.user.uid, req.params.id))
      .set({
        buyerId: req.user.uid,
        buyerName: req.user.name || "",
        farmerId: req.params.id,
        farmerName: farmer.name || "",
        createdAt: FieldValue.serverTimestamp(),
      });
    await tellPages([req.user.uid, req.params.id], false); // both people's pages update
    // NOTIFICATION for the farmer. The key = this buyer, so following, unfollowing and following
    // again keeps ONE note.
    await notify({
      userId: req.params.id,
      key: `follow_${req.user.uid}`,
      type: "follow",
      title: "New follower",
      text: `${req.user.name || "A buyer"} now follows you, so they will see your new crops.`,
      link: `/farmers/${req.params.id}`,
    });
    res.status(201).json({ following: true }); // 201 Created
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't follow this farmer. Please try again." }); // 500
  }
});

// ---- DELETE /api/farmers/:id/follow: unfollow a farmer (buyers only) ----
router.delete("/:id/follow", requireLogin, requireBuyer, async (req, res) => {
  try {
    await adminDb.collection("follows").doc(followId(req.user.uid, req.params.id)).delete();
    await tellPages([req.user.uid, req.params.id], false);
    res.status(200).json({ following: false }); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't unfollow this farmer. Please try again." }); // 500
  }
});

export default router;

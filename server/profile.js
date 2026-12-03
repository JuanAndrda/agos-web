// profile.js: my profile (name and picture) and everyone's profile picture (added Dec 3).
//
// Endpoints:
//   GET   /api/profile             -> my name, email, role and picture (logged in)
//   PATCH /api/profile             -> change my name and/or my picture (logged in)
//   GET   /api/users/:id/photo     -> one person's profile picture, as an image (public)
//
// The picture is kept like the listing photos (photos.js): React makes it small first (a square,
// 320 x 320 px, about 20-40 KB), sends it as a "data URL", and we save it in its OWN collection,
// userPhotos/<uid>. The users/<uid> document only keeps photoVersion, a number that changes when
// the picture changes. The browser shows it with <img src="/api/users/<uid>/photo?v=<version>">.
//
// The NAME is also copied into other documents (a listing keeps ownerName, an order keeps
// buyerName and farmerName, and so on), so pages don't have to look up every name again.
// When the name changes, renameEverywhere() below writes the new name into those copies too.
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";
import { requireLogin, getProfile, forgetProfile } from "./auth.js";
import { checkThumb } from "./photos.js";
import { tellPages } from "./live.js";

export const profileRouter = express.Router(); // mounted at /api/profile
export const usersRouter = express.Router(); // mounted at /api/users

const MIN_NAME = 2;
const MAX_NAME = 60; // the same as the Register form

// The address React uses for a person's picture, or null when they have none
export function userPhotoUrl(uid, photoVersion) {
  if (!uid || !photoVersion) return null;
  return `/api/users/${uid}/photo?v=${photoVersion}`;
}

// The name and picture of ANOTHER person, for avatars (farmers.js, listings.js, messages.js,
// dashboard.js). getProfile() keeps each profile in memory for 5 minutes, so this is cheap.
export async function personInfo(uid) {
  const profile = await getProfile(uid);
  if (!profile) return { name: "", photoUrl: null };
  return { name: profile.name || "", photoUrl: userPhotoUrl(uid, profile.photoVersion) };
}

// Firestore allows up to 500 writes in one batch, so we save in groups of 400
async function saveInGroups(writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = adminDb.batch();
    for (const [ref, data] of writes.slice(i, i + 400)) batch.update(ref, data);
    await batch.commit();
  }
}

// Writes the new name into every document that keeps a copy of it
async function renameEverywhere(uid, name) {
  const db = adminDb;
  // All the reads at the same time (Promise.all)
  const [listings, ordersAsBuyer, ordersAsFarmer, requests, followsAsBuyer, followsAsFarmer, chats] = await Promise.all([
    db.collection("listings").where("ownerId", "==", uid).get(),
    db.collection("orders").where("buyerId", "==", uid).get(),
    db.collection("orders").where("farmerId", "==", uid).get(),
    db.collection("requests").where("buyerId", "==", uid).get(),
    db.collection("follows").where("buyerId", "==", uid).get(),
    db.collection("follows").where("farmerId", "==", uid).get(),
    db.collection("chats").where("participants", "array-contains", uid).get(),
  ]);
  const writes = [
    ...listings.docs.map((doc) => [doc.ref, { ownerName: name }]),
    ...ordersAsBuyer.docs.map((doc) => [doc.ref, { buyerName: name }]),
    ...ordersAsFarmer.docs.map((doc) => [doc.ref, { farmerName: name }]),
    ...requests.docs.map((doc) => [doc.ref, { buyerName: name }]),
    ...followsAsBuyer.docs.map((doc) => [doc.ref, { buyerName: name }]),
    ...followsAsFarmer.docs.map((doc) => [doc.ref, { farmerName: name }]),
    // "names.<uid>" changes only MY name inside the chat's names map, not the other person's
    ...chats.docs.map((doc) => [doc.ref, { [`names.${uid}`]: name }]),
  ];
  await saveInGroups(writes);
  // The pages of everyone who sees my name (the other person in each order and chat) update
  const others = [
    ...ordersAsBuyer.docs.map((d) => d.data().farmerId),
    ...ordersAsFarmer.docs.map((d) => d.data().buyerId),
    ...followsAsFarmer.docs.map((d) => d.data().buyerId),
    ...chats.docs.flatMap((d) => d.data().participants || []),
  ];
  await tellPages([uid, ...others], listings.size > 0);
}

// What we send back to React about MY profile
function myProfileJson(uid, profile) {
  return {
    uid: uid,
    name: profile.name || "",
    email: profile.email || "",
    role: profile.role || "",
    photoUrl: userPhotoUrl(uid, profile.photoVersion),
  };
}

// Runs before the endpoints: is the server connected to Firebase?
function needFirebase(req, res, next) {
  if (!adminDb) {
    return res.status(503).json({ error: "This part is off because our server has no Firebase key yet." }); // 503
  }
  next();
}

// ---- GET /api/profile: my own profile ----
profileRouter.get("/", needFirebase, requireLogin, async (req, res) => {
  res.status(200).json(myProfileJson(req.user.uid, req.user)); // 200 OK (requireLogin already read it)
});

// ---- PATCH /api/profile: change my name and/or picture ----
// Body: { name: "Ana Reyes" } and/or { photo: "data:image/jpeg;base64,..." } or { photo: null }
//   photo = a data URL -> new picture;  photo = null -> remove the picture;  no photo -> keep it
profileRouter.patch("/", needFirebase, requireLogin, async (req, res) => {
  const body = req.body || {};
  const changes = {}; // what we will save in users/<uid>
  let photo; // undefined = keep, null = remove, { contentType, data } = new

  // 1. Check the name
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < MIN_NAME || name.length > MAX_NAME) {
      return res.status(400).json({ error: `Your username must be ${MIN_NAME} to ${MAX_NAME} characters.` }); // 400
    }
    if (name !== req.user.name) changes.name = name;
  }

  // 2. Check the picture (the same check as a listing's small photo: JPG, PNG or WebP, up to 150 KB)
  if (body.photo === null) {
    photo = null;
  } else if (body.photo !== undefined) {
    photo = checkThumb(body.photo);
    if (!photo || photo.error) {
      return res.status(400).json({ error: "The picture must be a JPG, PNG or WebP image under 150 KB." }); // 400
    }
  }

  if (changes.name === undefined && photo === undefined) {
    return res.status(400).json({ error: "There is nothing to change." }); // 400
  }

  try {
    const userRef = adminDb.collection("users").doc(req.user.uid);
    const photoRef = adminDb.collection("userPhotos").doc(req.user.uid);
    // The picture and the profile are saved together in ONE batch
    const batch = adminDb.batch();
    if (photo) {
      batch.set(photoRef, { contentType: photo.contentType, data: photo.data, updatedAt: FieldValue.serverTimestamp() });
      changes.photoVersion = Date.now(); // a new number = a new picture address
    } else if (photo === null) {
      batch.delete(photoRef);
      changes.photoVersion = FieldValue.delete(); // no picture: the initials show again
    }
    batch.update(userRef, changes);
    await batch.commit();

    forgetProfile(req.user.uid); // the 5-minute memory (auth.js) must not keep the old name or picture
    if (changes.name !== undefined) {
      await renameEverywhere(req.user.uid, changes.name);
    } else {
      await tellPages([req.user.uid], false);
    }

    const saved = await getProfile(req.user.uid);
    res.status(200).json(myProfileJson(req.user.uid, saved)); // 200 OK
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't save your profile. Please try again." }); // 500
  }
});

// ---- GET /api/users/:id/photo: a person's profile picture (public, like listing photos) ----
// An <img> tag can't send a login token, so this one is public. It only gives a picture.
usersRouter.get("/:id/photo", needFirebase, async (req, res) => {
  try {
    const doc = await adminDb.collection("userPhotos").doc(req.params.id).get();
    if (!doc.exists) {
      return res.status(404).json({ error: "This person has no profile picture." }); // 404 Not Found
    }
    const photo = doc.data();
    res.set("Content-Type", photo.contentType);
    // The address has ?v=<version>, which changes with every new picture, so the browser may keep it
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.status(200).send(Buffer.from(photo.data, "base64")); // 200 OK, the picture itself
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "We couldn't load the picture." }); // 500
  }
});

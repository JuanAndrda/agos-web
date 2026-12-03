// auth.js: middleware that checks WHO is sending a request.
// A middleware is a function that runs BEFORE the route. It either lets the request go on
// with next(), or stops it and answers with an error.
import { adminAuth, adminDb } from "./firebaseAdmin.js";

// Dec 3 (speed): every request used to read the person's profile (users/<uid>) from Firestore
// again. A name and a role almost never change, so we keep each profile in memory for 5 minutes.
// That saves one trip to the database on most requests. getProfile() is also used by
// messages.js and farmers.js to read the OTHER person's profile.
const FIVE_MINUTES = 5 * 60 * 1000;
const profiles = {}; // uid -> { profile, at }

export async function getProfile(uid) {
  const kept = profiles[uid];
  if (kept && Date.now() - kept.at < FIVE_MINUTES) return kept.profile;
  const doc = await adminDb.collection("users").doc(uid).get();
  if (!doc.exists) return null; // not kept: a brand-new account may save its profile a moment later
  profiles[uid] = { profile: doc.data(), at: Date.now() }; // { name, email, role, photoVersion }
  return doc.data();
}

// Dec 3 (Edit profile): after someone changes their name or picture, forget the kept copy, so
// the next request reads the new one (profile.js calls this).
export function forgetProfile(uid) {
  delete profiles[uid];
}

// Is this person logged in?
// When someone logs in, Firebase gives React a "token": a long code that proves who they are.
// React sends it with every request in a header: Authorization: Bearer <token>
export async function requireLogin(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    // 401 Unauthorized: we don't know who you are, because no login token was sent
    return res.status(401).json({ error: "Please log in first." });
  }

  // 1. Firebase checks that the token is real and not expired
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch {
    // 401 Unauthorized: the token is fake or too old
    return res.status(401).json({ error: "Your login has expired. Please log out and log in again." });
  }

  // 2. Read the person's name and role from the "users" collection
  try {
    const profile = await getProfile(decoded.uid);
    req.user = { uid: decoded.uid, ...profile }; // { uid, name, email, role }
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "We couldn't check your account. Please try again." }); // 500
  }
  next(); // OK, go on to the route
}

// Is this person a farmer? (Use it after requireLogin.)
export function requireFarmer(req, res, next) {
  if (req.user.role !== "farmer") {
    // 403 Forbidden: we know who you are (you are logged in), but you are not allowed to do this
    return res.status(403).json({ error: "Only farmers can do this." });
  }
  next();
}

// Is this person a buyer? (Use it after requireLogin.) Only buyers can place orders.
export function requireBuyer(req, res, next) {
  if (req.user.role !== "buyer") {
    // 403 Forbidden
    return res.status(403).json({ error: "Only buyers can do this." });
  }
  next();
}

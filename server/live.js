// live.js: tells open pages that something changed, so they update WITHOUT a page reload.
//
// How real-time works in our app (Dec 2):
//   1. After the server changes a listing or an order, it calls tellPages() below.
//   2. tellPages() writes the time into small "signal" documents in the "live" collection:
//        live/listings       -> "a listing changed" (the Marketplace listens to this one)
//        live/user_<uid>     -> "something of THIS person changed" (My Listings, Orders)
//   3. Each open page listens to its signal document with Firestore's onSnapshot()
//      (client/src/services/liveService.js). When the time changes, the page loads its data
//      again from our server, the same way it does when it opens.
// The signal documents hold only a time, never listing or order data, so the server stays the
// only way to read listings and orders (see firestore.rules). One small document read per change
// per open page keeps it cheap.
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebaseAdmin.js";

// userIds: the people whose pages should update, like [farmerId, buyerId].
// listingsChanged: true when the Marketplace should update too.
// The routes "await" it before they answer, because on Vercel the function may stop as soon as
// the answer is sent. A failure here never breaks the request: the change is already saved, and pages still
// update the next time they load.
export async function tellPages(userIds, listingsChanged) {
  if (!adminDb) return;
  try {
    const batch = adminDb.batch(); // all the signals in one trip to the database
    const now = { at: FieldValue.serverTimestamp() };
    if (listingsChanged) batch.set(adminDb.collection("live").doc("listings"), now);
    for (const uid of new Set(userIds.filter(Boolean))) {
      batch.set(adminDb.collection("live").doc("user_" + uid), now);
    }
    await batch.commit();
  } catch (error) {
    console.error("Could not send the live signal:", error.message);
  }
}

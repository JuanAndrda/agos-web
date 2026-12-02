// liveService.js: real-time updates (added Dec 2). A page calls listenForChanges() to hear when
// something it shows was changed, in another tab, by another person, or on another phone.
//
// It listens to ONE small "signal" document in Firestore (written by server/live.js) with
// onSnapshot(). Firestore calls our function right away with the current value, and again every
// time the document changes. We skip the first call (nothing changed yet) and run onChange()
// on the next ones, so the page loads its data again from our server.
//
// Which signal to listen to:
//   "listings"        -> any listing changed (the Marketplace)
//   "user_" + uid     -> something of this person changed (My Listings, Orders)
//
// It gives back a function that STOPS listening. A page calls it when it closes (the "return"
// in useEffect), so we never keep two listeners for the same page.
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

export function listenForChanges(signalName, onChange) {
  let first = true;
  return onSnapshot(
    doc(db, "live", signalName),
    () => {
      if (first) {
        first = false; // the first call is the current value, not a change
        return;
      }
      onChange();
    },
    (error) => {
      // For example "permission-denied" before the live rule is published (firestore.rules).
      // The page still works; it just doesn't update by itself.
      console.warn("Real-time updates are off:", error.code || error.message);
    }
  );
}

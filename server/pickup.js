// pickup.js: the pickup places and payment methods a farmer can choose from (Dec 3).
// Used when the farmer sends an OFFER in Messages (messages.js) and when they ACCEPT an order
// (orders.js). React shows the same lists as dropdowns (client/src/constants.js), and the server
// checks the choice again here, so nobody can send something that is not on the list.

// The ways a buyer can pay. "Cash on pickup" is first because it is the most common.
export const PAYMENT_METHODS = ["Cash on pickup", "GCash", "Maya", "Bank transfer"];

// "Other place" means: the farmer writes the place in the pickup notes.
export const OTHER_PLACE = "Other place (see pickup notes)";

// The pickup places for a listing's town, like "Oton public market"
export function pickupPlaces(town) {
  const t = town || "the town";
  return [`My farm in ${t}`, `${t} public market`, `${t} plaza`, `${t} municipal hall`, `Barangay hall in ${t}`, OTHER_PLACE];
}

// Reads the farmer's choice from the request body: { pickupLocation, pickupNotes, paymentMethod }.
// Gives back { error } or the clean values PLUS pickupDetails and paymentDetails, the two lines of
// text every order already shows (so old orders and new orders look the same on the Orders page).
export function readPickupPayment(body, town) {
  const pickupLocation = String(body.pickupLocation || "");
  const pickupNotes = String(body.pickupNotes || "").trim();
  const paymentMethod = String(body.paymentMethod || "");
  if (!pickupPlaces(town).includes(pickupLocation)) {
    return { error: "Choose a pickup location from the list." };
  }
  if (pickupNotes.length > 200) {
    return { error: "Keep the pickup notes under 200 characters." };
  }
  if (pickupLocation === OTHER_PLACE && pickupNotes.length < 5) {
    return { error: "You chose Other place: write the place in the pickup notes (at least 5 characters)." };
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return { error: "Choose a payment method from the list." };
  }
  return {
    pickupLocation: pickupLocation,
    pickupNotes: pickupNotes,
    paymentMethod: paymentMethod,
    pickupDetails: pickupNotes ? `${pickupLocation}. ${pickupNotes}` : pickupLocation,
    paymentDetails: paymentMethod,
  };
}

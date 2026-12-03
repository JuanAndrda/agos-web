// ordersService.js: every orders request lives here. Like listingsService.js, these functions
// send HTTP requests to OUR Express server (server/orders.js), which checks them and uses Firestore.
// Same 3 steps: get the login token -> fetch() with a method -> readResponse() checks the status.
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// CREATE: POST /api/orders -> send the cart as order requests.
// The cart looks like [{ listing: {...}, quantityKg: 5 }]. The server only needs the listing IDs
// and the kilos. It reads the price and the stock itself, so nobody can send a fake price.
// Success: 201 Created with the new orders. Not enough kilos left: 409 Conflict.
export async function placeOrders(cart) {
  const items = cart.map((item) => ({ listingId: item.listing.id, quantityKg: item.quantityKg }));

  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ items: items }),
  });
  return readResponse(response);
}

// Turns { page: 2, limit: 6, status: "pending" } into "page=2&limit=6&status=pending"
// (empty values are left out)
function toQuery(options) {
  const params = new URLSearchParams();
  for (const name in options) {
    if (options[name] !== "" && options[name] !== undefined) params.set(name, options[name]);
  }
  return params.toString();
}

// READ: GET /api/orders/mine?page=1&limit=6&status=pending -> ONE PAGE of the orders I sent (buyers only)
// Add hidden: true to the options to get the orders I hid instead.
// Success: 200 OK with { orders, page, limit, total, totalPages, totalAll, counts }.
export async function getMyOrders(options) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/mine?" + toQuery(options), {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/orders/received?page=1&limit=6 -> ONE PAGE of the orders on my listings (farmers only)
// Success: 200 OK, same shape as getMyOrders.
export async function getReceivedOrders(options) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/received?" + toQuery(options), {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/orders/abc123 with { status: "accepted" | "declined" | "cancelled" }
// Success: 200 OK. Not your order: 403. Already accepted or cancelled: 409 Conflict.
// "details" is only for Accept (Dec 2): { pickupDetails: "...", paymentDetails: "..." }
export async function setOrderStatus(id, status, details = {}) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/" + id, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ status: status, ...details }), // "..." adds the details' fields, if any
  });
  return readResponse(response);
}

// HIDE ONE: PATCH /api/orders/abc123/hidden with { hidden: true } (or false to show it again).
// Hiding only takes a finished order off MY list. It isn't deleted, and the other person still sees it.
// Success: 200 OK. A pending or accepted order: 409 Conflict.
export async function setOrderHidden(id, hidden) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/" + id + "/hidden", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ hidden: hidden }),
  });
  return readResponse(response);
}

// "CLEAR FINISHED": POST /api/orders/hide-finished -> hides all my declined, cancelled and
// completed orders at once. Success: 200 OK with { hidden: 4 } (how many were hidden).
export async function hideFinishedOrders() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/hide-finished", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/orders/abc123/quantity -> the buyer changes the kilos of a WAITING order (Dec 3)
// Success: 200 OK with the changed order. Not enough stock: 409 Conflict.
export async function setOrderKilos(id, quantityKg) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/orders/" + id + "/quantity", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ quantityKg: quantityKg }),
  });
  return readResponse(response);
}

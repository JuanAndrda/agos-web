// listingsService.js: every listings request lives here. React does NOT talk to Firestore
// for listings. It sends HTTP requests to OUR Express server (server/listings.js), and the
// server checks each request before it reads or writes the database.
//
// Every function has the same 3 steps:
//   1. Get the login token from Firebase. It proves to our server who is logged in.
//   2. Send the request with fetch(): the address, the METHOD, the headers and (for POST and
//      PATCH) the body.
//   3. Read the response and its status code with readResponse() (see readResponse.js).
//
// "/api/listings" works without "http://localhost:5000" because of the "proxy" line in
// client/package.json: the React development server passes /api/... requests to our server.
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// READ: GET /api/listings?page=1&limit=12&search=... -> ONE PAGE of the available listings (Marketplace)
// "options" holds the page and the filters, like { page: 2, limit: 12, search: "mango", town: "Oton" }.
// URLSearchParams turns it into the text after "?" and makes spaces and symbols safe:
//   { page: 2, search: "banana (saba)" } -> "page=2&search=banana+%28saba%29"
// Empty filters are left out. Success: 200 OK with { listings, page, limit, total, totalPages, totalAvailable }.
// Wrong page or limit: 400 Bad Request.
function toQuery(options) {
  const params = new URLSearchParams();
  for (const name in options) {
    if (options[name] !== "" && options[name] !== undefined) params.set(name, options[name]);
  }
  return params.toString();
}

export async function getAvailableListings(options) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings?" + toQuery(options), {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/listings/preview -> the 8 newest crops for sale, for the Home page (Dec 3)
// The only listings request WITHOUT a token: visitors who are not logged in see it too.
// Success: 200 OK with { listings, stats: { listings, farmers, towns } }.
export async function getListingsPreview() {
  const response = await fetch("/api/listings/preview", { method: "GET" });
  return readResponse(response);
}

// READ: GET /api/listings/mine -> only my listings, available and sold (My Listings page)
// Success: 200 OK. A buyer gets 403 Forbidden, because only farmers have listings.
export async function getMyListings() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/mine", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// CREATE: POST /api/listings -> post a new crop. The server adds the owner, status and date.
// The body is the new listing, turned into JSON text with JSON.stringify().
// Success: 201 Created with the saved listing. Wrong data: 400 Bad Request.
export async function addListing(listing) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", // tells the server the body is JSON
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(listing),
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/listings/abc123 -> change only the fields we send, like { status: "sold" }
// Success: 200 OK with the updated listing. Not yours: 403. Deleted already: 404.
export async function updateListing(id, changes) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/" + id, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(changes),
  });
  return readResponse(response);
}

// "Mark as sold" is just a PATCH that changes one field
export function markSold(id) {
  return updateListing(id, { status: "sold" });
}

// DELETE: DELETE /api/listings/abc123 -> remove a listing. No body is needed.
// Success: 200 OK with { message: "Listing deleted." }. Not yours: 403. Deleted already: 404.
export async function deleteListing(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/" + id, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ ONE: GET /api/listings/abc123 -> one listing for its details page (added Dec 3)
// Answer: { listing, moreFromFarmer: [up to 4 other listings of the same farmer] }
// Success: 200 OK. Deleted listing: 404 Not Found.
export async function getListing(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/" + id, {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// ---- FOLLOWING ONE LISTING (buyers, added Dec 3) ----
// READ: GET /api/listings/followed -> the listings I follow, newest follow first.
// A listing the farmer deleted comes back as { id, deleted: true, crop, title }.
export async function getFollowedListings() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/followed", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// CREATE: POST /api/listings/abc123/follow -> follow this listing. Success: 201 Created.
export async function followListing(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/" + id + "/follow", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// DELETE: DELETE /api/listings/abc123/follow -> stop following it. Success: 200 OK.
export async function unfollowListing(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/listings/" + id + "/follow", {
    method: "DELETE",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// farmersService.js: farmer profiles and Following (added Dec 3). It calls OUR Express server
// (server/farmers.js), the same way as listingsService.js: get the login token, send the request
// with fetch(), and read the answer with readResponse().
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// READ: GET /api/farmers/abc123 -> one farmer's profile
// Answer: { id, name, towns, followerCount, completedOrders, kgForSale, following, listings }
// Success: 200 OK. No such farmer: 404 Not Found.
export async function getFarmer(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/farmers/" + id, {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/farmers/following/list -> the farmers I follow (buyers)
// Answer: [{ farmerId, farmerName, listingCount, towns, newestListings }]
export async function getFollowing() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/farmers/following/list", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// CREATE: POST /api/farmers/abc123/follow -> follow this farmer (buyers). Success: 201 Created.
export async function followFarmer(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/farmers/" + id + "/follow", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// DELETE: DELETE /api/farmers/abc123/follow -> unfollow this farmer (buyers). Success: 200 OK.
export async function unfollowFarmer(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/farmers/" + id + "/follow", {
    method: "DELETE",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

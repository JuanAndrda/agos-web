// requestsService.js: buyer requests ("crop demand", added Dec 3). It calls OUR Express server
// (server/requests.js) with the same 4 HTTP methods as listings: GET, POST, PATCH and DELETE.
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// READ: GET /api/requests -> the open requests, newest first (the farmer's Demand page)
// For a farmer, each request has "youSellThis": true when the farmer has a listing of that crop.
export async function getOpenRequests() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/requests", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/requests/mine -> my own requests, open and closed (buyers)
export async function getMyRequests() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/requests/mine", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// CREATE: POST /api/requests -> post a new request. Success: 201 Created. Wrong data: 400.
export async function addRequest(request) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(request),
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/requests/abc123 -> change only the fields we send, like { status: "closed" }
export async function updateRequest(id, changes) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/requests/" + id, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(changes),
  });
  return readResponse(response);
}

// DELETE: DELETE /api/requests/abc123 -> delete my request. Success: 200 OK.
export async function deleteRequest(id) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/requests/" + id, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

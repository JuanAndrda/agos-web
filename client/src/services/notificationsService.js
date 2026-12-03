// notificationsService.js: the bell's notifications (added Dec 3). It calls OUR Express server
// (server/notifications.js), the same 3 steps as the other services: get the login token ->
// fetch() with a method -> readResponse() checks the status code.
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// READ: GET /api/notifications?limit=10 -> { unread: 3, notifications: [newest first] }
// Each: { id, type, title, text, link, read, createdAt }
export async function getNotifications(limit = 20) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/notifications?limit=" + limit, {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/notifications/unread -> { unread: 3 }, the number on the bell
export async function getUnreadNotifications() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/notifications/unread", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/notifications/read with { ids: [...] } -> these are seen now
export async function markNotificationsRead(ids) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/notifications/read", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ ids: ids }),
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/notifications/read with { all: true } -> "Mark all as read"
export async function markAllNotificationsRead() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/notifications/read", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ all: true }),
  });
  return readResponse(response);
}

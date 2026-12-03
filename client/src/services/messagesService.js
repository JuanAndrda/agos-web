// messagesService.js: messages and offers between a buyer and a farmer (added Dec 3).
// It calls OUR Express server (server/messages.js). A conversation is found by the OTHER
// person's ID: /api/messages/with/<their id>.
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// READ: GET /api/messages -> my conversations, newest first (the inbox)
// Each: { id, otherId, otherName, otherRole, lastMessage, lastFromMe, lastAt, unread }
export async function getConversations() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/messages/unread -> { unread: 3 }, the number on the Messages icon
export async function getUnreadCount() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages/unread", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// READ: GET /api/messages/with/abc123 -> { chatId, other: { id, name, role }, messages }
// Opening a conversation also marks it as read.
export async function getConversation(otherId) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages/with/" + otherId, {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

// CREATE: POST /api/messages/with/abc123 -> send a text message. Success: 201 Created.
export async function sendMessage(otherId, text) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages/with/" + otherId, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ text: text }),
  });
  return readResponse(response);
}

// CREATE: POST /api/messages/with/abc123/offers -> the farmer sends an offer. Success: 201 Created.
// offer: { listingId, quantityKg, pricePerKg, pickupDetails, paymentDetails }
export async function sendOffer(otherId, offer) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages/with/" + otherId + "/offers", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(offer),
  });
  return readResponse(response);
}

// UPDATE: PATCH /api/messages/with/abc123/offers/msg456 -> { action: "accept" | "decline" | "withdraw" }
// Accept makes an order (already accepted). Success: 200 OK with { status, orderId }.
export async function answerOffer(otherId, messageId, action) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/messages/with/" + otherId + "/offers/" + messageId, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ action: action }),
  });
  return readResponse(response);
}

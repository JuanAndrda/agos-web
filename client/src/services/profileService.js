// profileService.js: my profile, name and picture (added Dec 3). It calls OUR Express server
// (server/profile.js) the same way as listingsService.js: get the login token, send the request
// with fetch(), and read the answer with readResponse().
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

// The address of a person's profile picture, or null when they have none.
// photoVersion is saved in users/<uid>; it changes with every new picture, so the browser
// downloads a NEW picture only when it really changed.
export function userPhotoUrl(uid, photoVersion) {
  if (!uid || !photoVersion) return null;
  return `/api/users/${uid}/photo?v=${photoVersion}`;
}

// UPDATE: PATCH /api/profile -> change my name and/or picture
// changes: { name: "Ana Reyes" } and/or { photo: "data:image/jpeg;base64,..." } or { photo: null } (remove)
// Answer: { uid, name, email, role, photoUrl }. Success: 200 OK. Wrong name or picture: 400.
export async function updateProfile(changes) {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(changes),
  });
  return readResponse(response);
}

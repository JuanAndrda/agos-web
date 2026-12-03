// dashboardService.js: the numbers for the Dashboard page (added Dec 3).
// READ: GET /api/dashboard -> a summary for MY role (farmer or buyer), see server/dashboard.js
import { auth } from "../firebase";
import { readResponse } from "./readResponse";

export async function getDashboard() {
  const token = await auth.currentUser.getIdToken();
  const response = await fetch("/api/dashboard", {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
  });
  return readResponse(response);
}

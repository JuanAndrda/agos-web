// Notifications.js: all my notifications, at /notifications (added Dec 3, farmers and buyers).
// The bell's panel shows the 8 newest; this page shows up to 50, with two tabs:
//   All    = everything, newest first
//   Unread = only the ones that were new when the page opened
// Opening the page counts as seeing them, so it marks them as read on the server
// (the bell's number goes down), but they keep their "new" look until you leave the page.
// REAL-TIME: a new notification appears here by itself (the live signal notes_<uid>).
import { useEffect, useState } from "react";
import { getNotifications, markNotificationsRead, markAllNotificationsRead } from "../services/notificationsService";
import { listenForChanges } from "../services/liveService";
import NotificationList from "../components/NotificationList";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

function Notifications({ user }) {
  const [list, setList] = useState([]);
  const [fresh, setFresh] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all"); // "all" or "unread"
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    document.title = "Notifications · AgosUgnayan";
  }, []);

  // READ: GET /api/notifications?limit=50, then mark the new ones as read
  useEffect(() => {
    let stale = false;
    getNotifications(50)
      .then((data) => {
        if (stale) return;
        setList(data.notifications);
        setError("");
        const newIds = data.notifications.filter((n) => !n.read).map((n) => n.id);
        if (newIds.length > 0) {
          setFresh((old) => new Set([...old, ...newIds]));
          markNotificationsRead(newIds).catch(() => {}); // if it fails, they just stay unread
        }
      })
      .catch((err) => !stale && setError(err.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [reloadCount]);

  // REAL-TIME: a new notification (or one read in another tab)
  useEffect(() => listenForChanges("notes_" + user.uid, () => setReloadCount((n) => n + 1)), [user.uid]);

  async function markAll() {
    try {
      await markAllNotificationsRead();
      setFresh(new Set());
      setList((old) => old.map((n) => ({ ...n, read: true })));
    } catch (err) {
      setError(err.message);
    }
  }

  const shown = tab === "unread" ? list.filter((n) => fresh.has(n.id) || !n.read) : list;
  const newCount = list.filter((n) => fresh.has(n.id) || !n.read).length;

  return (
    <section className="notes-page">
      <div className="page-header">
        <div>
          <h1>Notifications</h1>
          <p>{user.role === "farmer" ? "New orders, changes, buyer requests, offers and followers." : "Order updates, offers, and new crops from the farmers you follow."}</p>
        </div>
        {newCount > 0 && (
          <button type="button" className="btn btn-secondary" onClick={markAll}>
            Mark all as read
          </button>
        )}
      </div>

      <div className="tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={tab === "all"} className={tab === "all" ? "tab active" : "tab"} onClick={() => setTab("all")}>
          All
        </button>
        <button type="button" role="tab" aria-selected={tab === "unread"} className={tab === "unread" ? "tab active" : "tab"} onClick={() => setTab("unread")}>
          Unread {newCount > 0 && <span className="tab-count">{newCount}</span>}
        </button>
      </div>

      {loading && <Loading text="Loading your notifications..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}
      {!loading && !error && shown.length === 0 && (
        <div className="empty">
          <p>{tab === "unread" ? "You're all caught up." : "No notifications yet."}</p>
        </div>
      )}
      {shown.length > 0 && (
        <div className="card note-card">
          <NotificationList notifications={shown} fresh={fresh} onPick={() => {}} />
        </div>
      )}
      <p className="muted small">This page shows your 50 newest notifications.</p>
    </section>
  );
}

export default Notifications;

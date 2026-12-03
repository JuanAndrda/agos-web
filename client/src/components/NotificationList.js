// NotificationList.js: a list of notifications. The bell's small panel (NotificationBell.js)
// and the full Notifications page (pages/Notifications.js) both use it, so they look the same.
//
// Props:
//   notifications: the list from the server
//   fresh: a Set of the IDs that were UNREAD when the person opened the list. The server already
//          marked them as read, but we keep showing them as "new" (green dot, light green row)
//          until the list closes, so the person can still tell what is new.
//   onPick(notification): runs when a notification is clicked (the parent then opens its page)
import { Link } from "react-router-dom";

// One small drawing per kind of notification (same pen settings as the top bar's icons)
const ICONS = {
  order: <path d="M21 8l-9-5-9 5 9 5zM3 8v8l9 5 9-5V8M12 13v8" />,
  offer: <path d="M20 12l-8 8-8-8V4h8zM8 8h.01" />,
  request: <path d="M9 4h6l1 2h3v15H5V6h3zM9 12h6M9 16h4" />,
  follow: <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z" />,
  listing: <path d="M12 21c-4-3-7-6.5-7-11a7 7 0 0 1 14 0c0 4.5-3 8-7 11zM12 7v6M9 10h6" />,
  stock: <path d="M4 7h16v13H4zM9 7V4h6v3M9 12h6" />,
};

// "2026-12-03T06:00:00Z" -> "just now", "5 min ago", "3 h ago", "yesterday", "Dec 1"
export function timeAgo(text) {
  if (!text) return "just now";
  const seconds = (Date.now() - new Date(text).getTime()) / 1000;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 172800) return "yesterday";
  return new Date(text).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

function NotificationList({ notifications, fresh, onPick }) {
  return (
    <ul className="note-list">
      {notifications.map((n) => {
        const isNew = fresh.has(n.id) || !n.read;
        return (
          <li key={n.id}>
            <Link to={n.link || "/"} className={isNew ? "note-item is-new" : "note-item"} onClick={() => onPick(n)}>
              <span className={`note-icon note-${n.type}`} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  {ICONS[n.type] || <circle cx="12" cy="12" r="4" />}
                </svg>
              </span>
              <span className="note-body">
                <strong>
                  {isNew && <span className="visually-hidden">New: </span>}
                  {n.title}
                </strong>
                <span className="note-text">{n.text}</span>
                <span className="note-time">{timeAgo(n.createdAt)}</span>
              </span>
              {isNew && <span className="note-dot" aria-hidden="true" />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default NotificationList;

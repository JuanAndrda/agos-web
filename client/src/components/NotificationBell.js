// NotificationBell.js: the bell in the top bar (added Dec 3), for farmers and buyers.
//
//   - The gold number = how many notifications are UNREAD (GET /api/notifications/unread).
//   - REAL-TIME: it listens to the signal live/notes_<my uid>. The server touches it when a
//     notification is added or marked as read, so the number changes at once, in every tab
//     and on every device, without a page reload.
//   - Clicking the bell opens a small panel with the 8 newest notifications. Opening it counts
//     as SEEING them: the server marks them as read (PATCH /api/notifications/read), so the
//     number goes down, but they stay highlighted as "new" until the panel closes.
//   - Clicking a notification opens its page (Orders, Messages, Demand...).
//   - The panel closes with a click outside it, the Esc key, or when the page changes.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getNotifications, getUnreadNotifications, markNotificationsRead, markAllNotificationsRead } from "../services/notificationsService";
import { listenForChanges } from "../services/liveService";
import NotificationList from "./NotificationList";

const PANEL_SIZE = 8; // how many notifications the small panel shows

function NotificationBell({ user }) {
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null); // null = not loaded yet
  const [fresh, setFresh] = useState(new Set()); // the ones that were new when the panel opened
  const [error, setError] = useState("");
  const boxRef = useRef(null);
  const openRef = useRef(false); // the newest "open", for the live listener below
  openRef.current = open;

  // Loads the panel's list, and marks the unread ones in it as read (the person sees them now)
  async function loadList() {
    try {
      const data = await getNotifications(PANEL_SIZE);
      const newIds = data.notifications.filter((n) => !n.read).map((n) => n.id);
      setList(data.notifications);
      setUnread(data.unread);
      setError("");
      if (newIds.length > 0) {
        setFresh((old) => new Set([...old, ...newIds])); // keep the "new" look while open
        const result = await markNotificationsRead(newIds);
        setUnread(result.unread);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // The number on the bell, when someone logs in and on every live signal
  useEffect(() => {
    function loadCount() {
      getUnreadNotifications()
        .then((data) => setUnread(data.unread))
        .catch(() => {}); // the bell just shows no number
    }
    loadCount();
    return listenForChanges("notes_" + user.uid, () => {
      // While the panel is open, reload the list too (it also updates the number)
      if (openRef.current) loadList();
      else loadCount();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid]);

  function toggle() {
    if (open) {
      close();
    } else {
      setOpen(true);
      loadList();
    }
  }

  function close() {
    setOpen(false);
    setFresh(new Set()); // next time, only the newer ones look new
  }

  // Close the panel when the page changes
  useEffect(() => {
    close();
  }, [location.pathname]);

  // While open: a click outside, or the Esc key, closes it
  useEffect(() => {
    if (!open) return;
    function onClick(event) {
      if (boxRef.current && !boxRef.current.contains(event.target)) close();
    }
    function onKey(event) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markAll() {
    try {
      const result = await markAllNotificationsRead();
      setUnread(result.unread);
      setList((old) => old && old.map((n) => ({ ...n, read: true })));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="bell" ref={boxRef}>
      <button
        type="button"
        className={open ? "cart-link active" : "cart-link"}
        aria-expanded={open}
        aria-controls="note-panel"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        title="Notifications"
        onClick={toggle}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9zM10 19a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span className="cart-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div className="note-panel" id="note-panel" role="region" aria-label="Notifications">
          <div className="note-panel-head">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button type="button" className="link-button" onClick={markAll}>
                Mark all as read
              </button>
            )}
          </div>
          {error && (
            <p className="field-error note-empty" role="alert">
              {error}
            </p>
          )}
          {list === null && !error && <p className="note-empty muted">Loading...</p>}
          {list && list.length === 0 && (
            <p className="note-empty muted">
              Nothing yet. You'll see {user.role === "farmer" ? "new orders, buyer requests and followers" : "order updates, offers and new crops from farmers you follow"} here.
            </p>
          )}
          {list && list.length > 0 && <NotificationList notifications={list} fresh={fresh} onPick={close} />}
          <Link to="/notifications" className="note-panel-foot" onClick={close}>
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}

export default NotificationBell;

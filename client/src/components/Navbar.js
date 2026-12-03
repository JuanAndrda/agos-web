// Navbar.js: the white bar at the top. NavLink is React Router's Link that also knows
// which page is open, so we can highlight it. Moving between pages doesn't reload the
// whole page: that is what makes our app a single-page application (SPA).
//
// Dec 3 (later) redesign, so the bar is less crowded:
//   - The page links are ONE list (PAGES below). Each page has a long label for laptops, a
//     short label for phones, a small icon, and the roles that can see it.
//   - Laptop: logo on the left, page links in the middle, icons and the account button on the right.
//   - Phone: logo and icons on the first row; the page links share the second row equally,
//     each one an icon over a short word, like the tabs of a phone app.
//   - The name, the role and "Log out" moved into a small menu that opens from the round
//     account button (the initials). It closes when you click outside it or press Esc.
//     (Messages is NOT in this menu: the chat icon beside it already opens Messages.)
//   - The Prices page is called "Market Prices" on a laptop, the same as its page title.
// "Log out" still asks "Are you sure?" first (ConfirmDialog), so a wrong click doesn't log you out.
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { logout } from "../services/authService";
import Logo from "./Logo";
import ConfirmDialog from "./ConfirmDialog";
import { getUnreadCount } from "../services/messagesService";
import { listenForChanges } from "../services/liveService";
import NotificationBell from "./NotificationBell";

// The small line drawings, made with SVG. Each icon is a list of SVG shapes drawn with the
// same pen (stroke) settings.
function Icon({ children, size = 22 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

// The page links. "roles" = who sees it. "end" on "/" = only highlighted on "/" itself.
export const PAGES = [
  { to: "/", label: "Dashboard", short: "Home", end: true, roles: ["farmer", "buyer"], icon: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /> },
  { to: "/marketplace", label: "Marketplace", short: "Market", roles: ["farmer", "buyer"], icon: <path d="M4 9l1.5-5h13L20 9M4 9h16M4 9v11h16V9M9 20v-6h6v6" /> },
  { to: "/prices", label: "Market Prices", short: "Prices", roles: ["farmer", "buyer"], icon: <path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6" /> },
  { to: "/my-listings", label: "My Listings", short: "Listings", roles: ["farmer"], icon: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /> },
  { to: "/demand", label: "Demand", short: "Demand", roles: ["farmer"], icon: <path d="M3 12h4l3 8 4-16 3 8h4" /> },
  { to: "/requests", label: "Requests", short: "Requests", roles: ["buyer"], icon: <path d="M9 4h6l1 2h3v15H5V6h3zM9 12h6M9 16h4" /> },
  { to: "/orders", label: "Orders", short: "Orders", roles: ["farmer", "buyer"], icon: <path d="M21 8l-9-5-9 5 9 5zM3 8v8l9 5 9-5V8M12 13v8" /> },
];

// "Ana Reyes" -> "AR", for the round avatar. One-word names give one letter.
function initials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

// user, cart and notify are props from App.js (through MainLayout.js)
function Navbar({ user, cart, notify }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false); // true = the account menu is open
  const [askLogout, setAskLogout] = useState(false); // true = the "Log out?" box is open
  const [loggingOut, setLoggingOut] = useState(false);
  const [unread, setUnread] = useState(0); // unread messages, for the number on the Messages icon
  const menuRef = useRef(null); // the account button + its menu, to know if a click was outside

  // GET /api/messages/unread when someone logs in, and again when:
  //   - a live signal comes for this person (somebody sent them a message), or
  //   - Messages.js says "I just read a chat" (the window event "agos:messages-read").
  const uid = user ? user.uid : null;
  useEffect(() => {
    if (!uid) {
      setUnread(0);
      return;
    }
    function loadUnread() {
      getUnreadCount()
        .then((data) => setUnread(data.unread))
        .catch(() => {}); // the icon just shows no number
    }
    loadUnread();
    window.addEventListener("agos:messages-read", loadUnread);
    const stopListening = listenForChanges("user_" + uid, loadUnread);
    return () => {
      window.removeEventListener("agos:messages-read", loadUnread);
      stopListening();
    };
  }, [uid]);

  // Close the account menu when the page changes
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // While the menu is open: a click outside it, or the Esc key, closes it
  useEffect(() => {
    if (!menuOpen) return;
    function onClick(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    }
    function onKey(event) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Runs after the person presses "Log out" INSIDE the "Are you sure?" box
  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setAskLogout(false);
      navigate("/");
      notify("You're logged out. See you again!");
    } catch (err) {
      console.error(err);
      notify("We couldn't log you out. Check your internet and try again.", "error");
    } finally {
      setLoggingOut(false);
    }
  }

  const shownName = user ? user.name || user.email : "";
  const myPages = user ? PAGES.filter((page) => page.roles.includes(user.role)) : [];

  return (
    <header className={user ? `navbar is-${user.role}` : "navbar"}>
      <div className="navbar-inner">
        <Link to="/" className="brand" aria-label="AgosUgnayan home">
          <Logo />
          <span>
            Agos<span className="brand-accent">Ugnayan</span>
          </span>
        </Link>

        {user && (
          <nav className="nav-links" aria-label="Main">
            {myPages.map((page) => (
              <NavLink key={page.to} to={page.to} end={page.end}>
                <Icon size={20}>{page.icon}</Icon>
                <span className="nav-label">{page.label}</span>
                <span className="nav-label-short">{page.short}</span>
              </NavLink>
            ))}
          </nav>
        )}

        <div className="nav-user">
          {user ? (
            <>
              {/* Messages, for everyone. The gold number = unread messages. */}
              <NavLink to="/messages" className="cart-link" aria-label={unread > 0 ? `Messages, ${unread} unread` : "Messages"} title="Messages">
                <Icon>
                  <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z" />
                </Icon>
                {unread > 0 && <span className="cart-count">{unread > 99 ? "99+" : unread}</span>}
              </NavLink>
              {/* The bell, for everyone: orders, offers, requests, followers (NotificationBell.js) */}
              <NotificationBell user={user} />
              {/* Following, for buyers: the farmers they follow */}
              {user.role === "buyer" && (
                <NavLink to="/following" className="cart-link" aria-label="Following" title="Following">
                  <Icon>
                    <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z" />
                  </Icon>
                </NavLink>
              )}
              {/* The cart, for buyers only, with how many listings are in it */}
              {user.role === "buyer" && (
                <NavLink to="/cart" className="cart-link" title="Cart" aria-label={`Cart, ${cart.length} item${cart.length === 1 ? "" : "s"}`}>
                  <Icon>
                    <circle cx="9" cy="20" r="1.5" />
                    <circle cx="18" cy="20" r="1.5" />
                    <path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.6a1 1 0 0 0 1-.8L21 7H6" />
                  </Icon>
                  {cart.length > 0 && <span className="cart-count">{cart.length}</span>}
                </NavLink>
              )}

              {/* The account button (initials) and its small menu */}
              <div className="account" ref={menuRef}>
                <button
                  type="button"
                  className="account-button"
                  aria-expanded={menuOpen}
                  aria-controls="account-menu"
                  aria-label={`Account: ${shownName}`}
                  title={shownName}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <span className="avatar" aria-hidden="true">
                    {initials(shownName)}
                  </span>
                  <Icon size={16}>
                    <path d="M6 9l6 6 6-6" />
                  </Icon>
                </button>
                {menuOpen && (
                  <div className="account-menu" id="account-menu">
                    <div className="account-menu-head">
                      <strong>{shownName}</strong>
                      {user.email && user.email !== shownName && <span className="muted small">{user.email}</span>}
                      {user.role && <span className="role-badge">{user.role === "farmer" ? "Farmer" : "Buyer"}</span>}
                    </div>
                    <Link to="/notifications" className="account-menu-item">
                      All notifications
                    </Link>
                    {user.role === "farmer" && (
                      <Link to={`/farmers/${user.uid}`} className="account-menu-item">
                        My public profile
                      </Link>
                    )}
                    <button
                      type="button"
                      className="account-menu-item account-logout"
                      onClick={() => {
                        setMenuOpen(false);
                        setAskLogout(true);
                      }}
                    >
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-secondary">
                Log in
              </Link>
              <Link to="/register" className="btn btn-primary nav-signup">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={askLogout}
        title="Log out?"
        message={
          user && user.role === "buyer" && cart.length > 0
            ? `Your cart (${cart.length} item${cart.length === 1 ? "" : "s"}) is saved on this device, so it will be here when you log in again.`
            : "You'll need your email and password to log in again."
        }
        confirmText="Log out"
        busy={loggingOut}
        onConfirm={handleLogout}
        onCancel={() => setAskLogout(false)}
      />
    </header>
  );
}

export default Navbar;

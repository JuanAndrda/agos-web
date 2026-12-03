// Navbar.js: the white bar at the top. NavLink is React Router's Link that also knows
// which page is open, so we can highlight it. Moving between pages doesn't reload the
// whole page: that is what makes our app a single-page application (SPA).
// "Log out" first asks "Are you sure?" (ConfirmDialog), so a wrong click doesn't log you out.
// Dec 3: new links (Dashboard, Demand or Requests) and two new icons on the right, next to the
// Cart: Messages (both roles, with the number of unread messages) and Following (buyers).
import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { logout } from "../services/authService";
import Logo from "./Logo";
import ConfirmDialog from "./ConfirmDialog";
import { getUnreadCount } from "../services/messagesService";
import { listenForChanges } from "../services/liveService";

// The small line drawings for the icons on the right, made with SVG like the cart.
// Each one is a list of SVG shapes, drawn with the same pen (stroke) settings.
function Icon({ children }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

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
  const [askLogout, setAskLogout] = useState(false); // true = the "Log out?" box is open
  const [loggingOut, setLoggingOut] = useState(false);
  const [unread, setUnread] = useState(0); // unread messages, for the number on the Messages icon

  // GET /api/messages/unread when someone logs in, and again on every live signal for this
  // person (a new message, or a chat they just read), so the number is always up to date.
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
    return listenForChanges("user_" + uid, loadUnread);
  }, [uid]);

  // Runs after the person presses "Log out" INSIDE the box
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

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand" aria-label="AgosUgnayan home">
          <Logo />
          <span>
            Agos<span className="brand-accent">Ugnayan</span>
          </span>
        </Link>

        {user && (
          <nav className="nav-links" aria-label="Main">
            {/* "end": only highlighted on "/" itself, not on every page (they all start with "/") */}
            <NavLink to="/" end>
              Dashboard
            </NavLink>
            <NavLink to="/marketplace">Marketplace</NavLink>
            <NavLink to="/prices">Market Prices</NavLink>
            {user.role === "farmer" && <NavLink to="/my-listings">My Listings</NavLink>}
            {user.role === "farmer" && <NavLink to="/demand">Demand</NavLink>}
            {user.role === "buyer" && <NavLink to="/requests">Requests</NavLink>}
            <NavLink to="/orders">Orders</NavLink>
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
              {/* Following, for buyers: the farmers they follow */}
              {user.role === "buyer" && (
                <NavLink to="/following" className="cart-link" aria-label="Following" title="Following">
                  <Icon>
                    <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z" />
                  </Icon>
                </NavLink>
              )}
              {/* The cart button, for buyers only, shows how many listings are in the cart */}
              {user.role === "buyer" && (
                <NavLink
                  to="/cart"
                  className="cart-link"
                  title="Cart"
                  aria-label={`Cart, ${cart.length} item${cart.length === 1 ? "" : "s"}`}
                >
                  {/* A small cart drawing made with SVG lines, like Logo.js */}
                  <svg
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="9" cy="20" r="1.5" />
                    <circle cx="18" cy="20" r="1.5" />
                    <path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.6a1 1 0 0 0 1-.8L21 7H6" />
                  </svg>
                  {cart.length > 0 && <span className="cart-count">{cart.length}</span>}
                </NavLink>
              )}
              {/* "title" shows the full name when you point at it (the name hides on small screens) */}
              <span className="user-name" title={shownName}>
                <span className="avatar" aria-hidden="true">
                  {initials(shownName)}
                </span>
                {/* A long name is cut short with "..." by App.css. "title" shows the full name
                    when you point at it with the mouse. */}
                <span className="user-name-text" title={shownName}>
                  {shownName}
                </span>
                {user.role && <span className="role-badge">{user.role === "farmer" ? "Farmer" : "Buyer"}</span>}
              </span>
              <button type="button" className="btn btn-secondary" onClick={() => setAskLogout(true)}>
                Log out
              </button>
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

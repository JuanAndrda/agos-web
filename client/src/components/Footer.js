// Footer.js: the bottom of every page. Three parts: our name and what we do, quick links to the
// main pages, and where our data comes from (we always name our sources, and never claim that
// PSA's monthly prices are real-time).
// Dec 3 (Juan's ask): the Explore links are the SAME as the top bar, in the same order: the
// pages of your role (from the PAGES list in Navbar.js, so the two can never be different), then
// the icons on the right of the top bar (Messages, Following and Cart for buyers, Notifications).
import { Link } from "react-router-dom";
import Logo from "./Logo";
import { PAGES } from "./Navbar";

// user is a prop from App.js (through MainLayout.js). Logged-out visitors get Log in links instead.
function Footer({ user }) {
  const year = new Date().getFullYear();

  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <p className="footer-logo">
            <Logo size={28} />
            AgosUgnayan
          </p>
          <p className="muted">Fair crop prices and fresh crops, straight from Iloilo farmers.</p>
        </div>

        <nav className="footer-links" aria-label="Footer">
          <p className="footer-heading">Explore</p>
          {user ? (
            <div className="footer-link-list">
              {PAGES.filter((page) => page.roles.includes(user.role)).map((page) => (
                <Link key={page.to} to={page.to}>
                  {page.label}
                </Link>
              ))}
              <Link to="/messages">Messages</Link>
              {user.role === "buyer" && <Link to="/following">Following</Link>}
              {user.role === "buyer" && <Link to="/cart">Cart</Link>}
              <Link to="/notifications">Notifications</Link>
            </div>
          ) : (
            <>
              <Link to="/">Home</Link>
              <Link to="/login">Log in</Link>
              <Link to="/register">Create account</Link>
            </>
          )}
        </nav>

        <div className="footer-sources">
          <p className="footer-heading">Data sources</p>
          <p className="muted">
            Prices: PSA OpenSTAT, monthly farmgate prices for Iloilo (not real-time).
          </p>
          <p className="muted">Crop photos and descriptions: Wikipedia.</p>
        </div>
      </div>
      <p className="footer-bottom">© {year} AgosUgnayan · Iloilo, Philippines</p>
    </footer>
  );
}

export default Footer;

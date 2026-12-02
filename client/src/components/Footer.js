// Footer.js: the bottom of every page. Three parts: our name and what we do, quick links to the
// main pages, and where our data comes from (we always name our sources, and never claim that
// PSA's monthly prices are real-time).
import { Link } from "react-router-dom";
import Logo from "./Logo";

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
            <>
              <Link to="/prices">Market Prices</Link>
              <Link to="/marketplace">Marketplace</Link>
              <Link to="/orders">Orders</Link>
            </>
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

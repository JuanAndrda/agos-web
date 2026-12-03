// NotFound.js: shown for an address that isn't one of our pages, like /markets (a typo) or an old link.
// Before Dec 3 such an address quietly jumped to the home page, so the person didn't know their link
// was wrong. Now they see what happened and where to go (Nielsen: help users recognize and recover
// from errors). The browser tab says "Page not found" too.
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";

// user is a prop from App.js: null when nobody is logged in
function NotFound({ user }) {
  const location = useLocation(); // which address was opened, to show it

  useEffect(() => {
    document.title = "Page not found · AgosUgnayan";
  }, []);

  return (
    <section className="empty page-message">
      <p className="page-message-code" aria-hidden="true">
        404
      </p>
      <h1>We can't find this page</h1>
      <p>
        There is no page at <code>{location.pathname}</code>. The link may be old, or there may be a typo.
      </p>
      <div className="page-message-actions">
        <Link to="/" className="btn btn-primary">
          {user ? "Go to my dashboard" : "Go to the home page"}
        </Link>
        {user && (
          <Link to="/marketplace" className="btn btn-secondary">
            Open the Marketplace
          </Link>
        )}
      </div>
    </section>
  );
}

export default NotFound;

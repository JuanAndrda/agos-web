// ProtectedRoute.js: a guard around pages that need login. App.js gives it the user as a prop.
// Not logged in -> go to /login (and come back here after logging in).
// Wrong role (a buyer opens My Listings, or a farmer opens the Cart) -> Dec 3: we SAY so, with
// a button to the right place, instead of quietly jumping to another page.
import { Link, Navigate, useLocation } from "react-router-dom";
import Loading from "./Loading";

function ProtectedRoute({ user, checkingLogin, role, children }) {
  // useLocation() tells us which page the person tried to open, like "/crops/Tomato"
  const location = useLocation();

  if (checkingLogin) return <Loading text="Checking your login..." />;
  // "state" sends that page along to the Login page, so it can bring the person back after login
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (role && user.role !== role) {
    return (
      <section className="empty page-message">
        <h1>This page is for {role === "farmer" ? "farmers" : "buyers"}</h1>
        <p>
          You have a {user.role} account, so this page isn't yours.{" "}
          {user.role === "farmer" ? "Your crops and orders are on your dashboard." : "You can shop on the Marketplace."}
        </p>
        <div className="page-message-actions">
          <Link to="/" className="btn btn-primary">
            Go to my dashboard
          </Link>
          <Link to="/marketplace" className="btn btn-secondary">
            Open the Marketplace
          </Link>
        </div>
      </section>
    );
  }
  return children;
}

export default ProtectedRoute;

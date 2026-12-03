// Following.js: the farmers a buyer follows, at /following (added Dec 3, buyers only).
// It opens from the Following icon in the top bar (next to the Cart).
// Each farmer is a row: their name, towns and number of crops, their 3 newest crops, and buttons
// to see the profile or send a message. It uses GET /api/farmers/following/list.
// Real-time: when a followed farmer posts or sells a crop, the list reloads by itself.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getFollowing } from "../services/farmersService";
import { listenForChanges } from "../services/liveService";
import { formatPeso, hasOwnTitle } from "../constants";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import FollowButton from "../components/FollowButton";

function Following({ user, notify }) {
  const [farmers, setFarmers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    document.title = "Following · AgosUgnayan";
  }, []);

  // READ: GET /api/farmers/following/list
  useEffect(() => {
    let stale = false;
    async function load() {
      setError("");
      try {
        const data = await getFollowing();
        if (!stale) setFarmers(data);
      } catch (err) {
        if (!stale) setError(err.message);
      } finally {
        if (!stale) setLoading(false);
      }
    }
    load();
    return () => {
      stale = true;
    };
  }, [reloadCount]);

  // REAL-TIME: a listing changed (maybe from a farmer I follow), or I followed someone in another tab
  useEffect(() => {
    const stopListings = listenForChanges("listings", () => setReloadCount((n) => n + 1));
    const stopMine = listenForChanges("user_" + user.uid, () => setReloadCount((n) => n + 1));
    return () => {
      stopListings();
      stopMine();
    };
  }, [user.uid]);

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Following</h1>
          <p>The farmers you follow and their newest crops. Follow a farmer from their profile or a listing.</p>
        </div>
        <Link to="/marketplace" className="btn btn-secondary">
          Find farmers on the Marketplace
        </Link>
      </div>

      {loading && <Loading text="Loading the farmers you follow..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}

      {!loading && !error && farmers.length === 0 && (
        <div className="empty">
          <p>You don't follow any farmers yet.</p>
          <p className="muted">Open a listing on the Marketplace and press "+ Follow" next to the farmer's name.</p>
          <Link to="/marketplace" className="btn btn-primary">
            Go to the Marketplace
          </Link>
        </div>
      )}

      {!loading && farmers.length > 0 && (
        <ul className="follow-list">
          {farmers.map((f) => (
            <li key={f.farmerId} className="follow-row card">
              <div className="follow-who">
                <span className="avatar avatar-lg" aria-hidden="true">
                  {(f.farmerName || "?")[0].toUpperCase()}
                </span>
                <div>
                  <Link to={`/farmers/${f.farmerId}`} className="seller-box-name">
                    {f.farmerName}
                  </Link>
                  <span className="muted small">
                    {f.listingCount} crop{f.listingCount === 1 ? "" : "s"} for sale
                    {f.towns.length > 0 && ` · ${f.towns.join(", ")}`}
                  </span>
                </div>
              </div>

              {f.newestListings.length > 0 ? (
                <ul className="mini-listings" aria-label={`Newest crops from ${f.farmerName}`}>
                  {f.newestListings.map((l) => (
                    <li key={l.id}>
                      <Link to={`/listings/${l.id}`}>
                        <span className="mini-name">{hasOwnTitle(l) ? l.title : l.crop}</span>
                        <span className="mini-sub">
                          ₱{formatPeso(l.pricePerKg)}/kg · {l.quantityKg} kg
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small follow-none">No crops for sale right now.</p>
              )}

              <div className="follow-actions">
                <Link to={`/messages/${f.farmerId}`} className="btn btn-secondary btn-small">
                  Message
                </Link>
                <FollowButton
                  farmerId={f.farmerId}
                  farmerName={f.farmerName}
                  following={true}
                  onChange={() => setReloadCount((n) => n + 1)}
                  notify={notify}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default Following;

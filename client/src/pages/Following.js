// Following.js: what a buyer follows, at /following (added Dec 3, buyers only).
// It opens from the Following icon in the top bar (next to the Cart).
// Dec 3 (later, Juan's layout): TWO sections.
//   1. Farmers: one vertical card per farmer, 3 in a row: name, towns and number of crops, then the
//      Message and Unfollow buttons. It uses GET /api/farmers/following/list.
//   2. Listings: the single listings the buyer follows (from the "Follow listing" button on a
//      listing's page), as the same small cards as the Marketplace. GET /api/listings/followed.
// Following a farmer = hear about ALL their new crops. Following a listing = hear when THAT crop
// gets a new price or comes back in stock (the bell, see notifications.js).
// Real-time: when a listing changes, or I follow or unfollow in another tab, the page reloads by itself.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getFollowing } from "../services/farmersService";
import { getFollowedListings, followListing, unfollowListing } from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { listenForChanges } from "../services/liveService";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import FollowButton from "../components/FollowButton";
import ListingCard from "../components/ListingCard";

function Following({ user, notify }) {
  const [farmers, setFarmers] = useState([]);
  const [listings, setListings] = useState([]);
  const [photos, setPhotos] = useState({}); // Wikipedia photos of the followed listings, by crop
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    document.title = "Following · AgosUgnayan";
  }, []);

  // READ: both lists at the same time (Promise.all), so the page waits for ONE round trip
  useEffect(() => {
    let stale = false;
    async function load() {
      setError("");
      try {
        const [farmerList, listingList] = await Promise.all([getFollowing(), getFollowedListings()]);
        if (stale) return;
        setFarmers(farmerList);
        setListings(listingList);
        const crops = [...new Set(listingList.filter((l) => !l.deleted && !l.photoUrl).map((l) => l.crop))];
        if (crops.length > 0) getCropPhotos(crops).then((found) => !stale && setPhotos(found));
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

  // REAL-TIME: a listing changed (maybe one I follow), or I followed something in another tab
  useEffect(() => {
    const stopListings = listenForChanges("listings", () => setReloadCount((n) => n + 1));
    const stopMine = listenForChanges("user_" + user.uid, () => setReloadCount((n) => n + 1));
    return () => {
      stopListings();
      stopMine();
    };
  }, [user.uid]);

  // DELETE /api/listings/:id/follow, with "Undo" in the message in case it was a mistake
  async function handleUnfollowListing(listing) {
    setBusyId(listing.id);
    try {
      await unfollowListing(listing.id);
      setListings((list) => list.filter((l) => l.id !== listing.id));
      const name = listing.title || listing.crop || "this listing";
      if (listing.deleted) {
        notify(`You unfollowed ${name}.`);
      } else {
        notify(`You unfollowed ${name}.`, "success", "Undo", async () => {
          try {
            await followListing(listing.id);
            setReloadCount((n) => n + 1);
          } catch (err) {
            notify(err.message, "error");
          }
        });
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId("");
    }
  }

  const nothing = farmers.length === 0 && listings.length === 0;

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Following</h1>
          <p>The farmers and listings you follow.</p>
        </div>
        <Link to="/marketplace" className="btn btn-secondary">
          Find crops on the Marketplace
        </Link>
      </div>

      {loading && <Loading text="Loading what you follow..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}

      {!loading && !error && nothing && (
        <div className="empty">
          <p>You don't follow anyone or anything yet.</p>
          <p className="muted">Open a listing on the Marketplace and press "+ Follow" next to the farmer's name, or "Follow listing".</p>
          <Link to="/marketplace" className="btn btn-primary">
            Go to the Marketplace
          </Link>
        </div>
      )}

      {!loading && !error && !nothing && (
        <>
          {/* ---- Section 1: Farmers ---- */}
          <div className="section-head follow-section-head">
            <h2>
              Farmers <span className="count-pill">{farmers.length}</span>
            </h2>
          </div>
          {farmers.length === 0 ? (
            <p className="muted follow-empty">You don't follow any farmers yet. Press "+ Follow" on a farmer's profile.</p>
          ) : (
            <ul className="farmer-follow-grid">
              {farmers.map((f) => (
                <li key={f.farmerId} className="farmer-follow-card card">
                  <span className="avatar avatar-lg" aria-hidden="true">
                    {(f.farmerName || "?")[0].toUpperCase()}
                  </span>
                  <Link to={`/farmers/${f.farmerId}`} className="seller-box-name">
                    {f.farmerName}
                  </Link>
                  <span className="muted small">
                    {f.listingCount} crop{f.listingCount === 1 ? "" : "s"} for sale
                  </span>
                  {f.towns.length > 0 && <span className="muted small">{f.towns.join(", ")}</span>}
                  <div className="farmer-follow-actions">
                    <Link to={`/messages/${f.farmerId}`} className="btn btn-secondary">
                      Message
                    </Link>
                    <FollowButton
                      farmerId={f.farmerId}
                      farmerName={f.farmerName}
                      following={true}
                      followingText="Unfollow"
                      onChange={() => setReloadCount((n) => n + 1)}
                      notify={notify}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* ---- Section 2: Listings ---- */}
          <div className="section-head follow-section-head">
            <h2>
              Listings <span className="count-pill">{listings.length}</span>
            </h2>
          </div>
          {listings.length === 0 ? (
            <p className="muted follow-empty">You don't follow any listings yet. Press "Follow listing" on a listing's page to hear about its price and stock.</p>
          ) : (
            <div className="listing-grid">
              {listings.map((l) =>
                l.deleted ? (
                  // The farmer deleted this listing, so there is nothing to open, only Unfollow
                  <article key={l.id} className="listing-card listing-gone">
                    <div className="listing-body">
                      <h3>{l.title || l.crop || "A listing"}</h3>
                      <p className="muted small">The farmer removed this listing.</p>
                      <div className="listing-actions">
                        <button type="button" className="btn btn-secondary btn-small" disabled={busyId === l.id} onClick={() => handleUnfollowListing(l)}>
                          Unfollow
                        </button>
                      </div>
                    </div>
                  </article>
                ) : (
                  <ListingCard key={l.id} listing={l} photo={photos[l.crop]}>
                    <button type="button" className="btn btn-secondary btn-small" disabled={busyId === l.id} onClick={() => handleUnfollowListing(l)}>
                      Unfollow
                    </button>
                  </ListingCard>
                )
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default Following;

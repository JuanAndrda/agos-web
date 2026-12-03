// Following.js: what a buyer follows, at /following (added Dec 3, buyers only).
// It opens from the Following icon in the top bar (next to the Cart).
// Dec 3 (evening, Juan's layout): TWO TABS, Crops and Farmers, with a search box. Before, they were
// two sections on one page.
//   1. Farmers: one vertical card per farmer, 3 in a row: name, towns and number of crops, then the
//      Message and Unfollow buttons. It uses GET /api/farmers/following/list.
//   2. Listings: the single listings the buyer follows (from the "Follow listing" button on a
//      listing's page), as the same small cards as the Marketplace. GET /api/listings/followed.
// Following a farmer = hear about ALL their new crops. Following a listing = hear when THAT crop
// gets a new price or comes back in stock (the bell, see notifications.js).
// Real-time: when a listing changes, or I follow or unfollow in another tab, the page reloads by itself.
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getFollowing } from "../services/farmersService";
import { getFollowedListings, followListing, unfollowListing } from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { listenForChanges } from "../services/liveService";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import FollowButton from "../components/FollowButton";
import ListingCard from "../components/ListingCard";
import Avatar from "../components/Avatar";

function Following({ user, notify }) {
  const [farmers, setFarmers] = useState([]);
  const [listings, setListings] = useState([]);
  const [photos, setPhotos] = useState({}); // Wikipedia photos of the followed listings, by crop
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams(); // ?tab=farmers
  const [search, setSearch] = useState(""); // the words in the search box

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

  // Dec 3 (Juan's layout): TWO tabs, Crops and Farmers, and a search box for the open tab.
  // The tab is in the address (?tab=farmers), so the dashboard's "Farmers you follow" can open it.
  const tab = searchParams.get("tab") === "farmers" ? "farmers" : "crops";
  function openTab(name) {
    setSearch("");
    setSearchParams(name === "farmers" ? { tab: "farmers" } : {}, { replace: true });
  }
  // Search: the words must appear in the name, crop, title or town (capital letters don't matter)
  const words = search.trim().toLowerCase();
  const shownListings = listings.filter((l) =>
    !words || [l.title, l.crop, l.ownerName, l.town].some((text) => (text || "").toLowerCase().includes(words))
  );
  const shownFarmers = farmers.filter((f) =>
    !words || [f.farmerName, ...f.towns].some((text) => (text || "").toLowerCase().includes(words))
  );

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Following</h1>
          <p>The crops and farmers you follow.</p>
        </div>
        {/* Only on the Crops tab: the Farmers tab doesn't need a Marketplace button (Juan) */}
        {tab === "crops" && (
          <Link to="/marketplace" className="btn btn-secondary">
            Find crops on the Marketplace
          </Link>
        )}
      </div>

      <div className="follow-toolbar">
        <div className="tabs" role="tablist" aria-label="Following">
          <button type="button" role="tab" aria-selected={tab === "crops"} className={tab === "crops" ? "tab active" : "tab"} onClick={() => openTab("crops")}>
            Crops {!loading && <span className="tab-total">{listings.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={tab === "farmers"} className={tab === "farmers" ? "tab active" : "tab"} onClick={() => openTab("farmers")}>
            Farmers {!loading && <span className="tab-total">{farmers.length}</span>}
          </button>
        </div>
        <div className="follow-search">
          <label htmlFor="follow-search" className="visually-hidden">
            {tab === "crops" ? "Search the crops you follow" : "Search the farmers you follow"}
          </label>
          <input
            id="follow-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === "crops" ? "Search crops, farmers or towns" : "Search farmers or towns"}
          />
        </div>
      </div>

      {loading && <Loading text="Loading what you follow..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}

      {/* ---- Tab 1: Crops (the single listings I follow) ---- */}
      {!loading && !error && tab === "crops" && (
        listings.length === 0 ? (
          <div className="empty">
            <p>You don't follow any crops yet.</p>
            <p className="muted">Open a listing and press "Follow listing" to hear when its price changes or it is back in stock.</p>
            <Link to="/marketplace" className="btn btn-primary">
              Go to the Marketplace
            </Link>
          </div>
        ) : shownListings.length === 0 ? (
          <p className="muted follow-empty">No crops match "{search}".</p>
        ) : (
          <div className="listing-grid">
            {shownListings.map((l) =>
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
        )
      )}

      {/* ---- Tab 2: Farmers ---- */}
      {!loading && !error && tab === "farmers" && (
        farmers.length === 0 ? (
          <div className="empty">
            <p>You don't follow any farmers yet.</p>
            <p className="muted">Open a farmer's profile and press "+ Follow" to see their new crops first.</p>
          </div>
        ) : shownFarmers.length === 0 ? (
          <p className="muted follow-empty">No farmers match "{search}".</p>
        ) : (
          <ul className="farmer-follow-grid">
            {shownFarmers.map((f) => (
              <li key={f.farmerId} className="farmer-follow-card card">
                <Avatar name={f.farmerName} photoUrl={f.farmerPhoto} size="xl" />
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
        )
      )}
    </section>
  );
}

export default Following;

// FarmerProfile.js: a farmer's public profile, at /farmers/<id> (added Dec 3).
// It shows who the farmer is, a few numbers that build trust (crops for sale, kilos for sale,
// completed sales, followers), the Follow and Message buttons for buyers, and ALL the farmer's
// crops that are for sale right now, as the same cards as the Marketplace.
// It uses GET /api/farmers/:id (farmersService.js), and listens for live changes, so a new crop
// from this farmer, or a new follower, shows without a reload.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getFarmer } from "../services/farmersService";
import { getCropPhotos } from "../services/wikipediaService";
import { listenForChanges } from "../services/liveService";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ListingCard from "../components/ListingCard";
import AddToCart from "../components/AddToCart";
import FollowButton from "../components/FollowButton";

function FarmerProfile({ user, cart, setCart, notify }) {
  const { id } = useParams(); // the farmer's ID from the address /farmers/<id>
  const [farmer, setFarmer] = useState(null);
  const [photos, setPhotos] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  // READ: GET /api/farmers/:id
  useEffect(() => {
    let stale = false;
    async function load() {
      setError("");
      try {
        const data = await getFarmer(id);
        if (stale) return;
        setFarmer(data);
        document.title = `${data.name} · AgosUgnayan`;
        const crops = [...new Set(data.listings.map((l) => l.crop))];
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
  }, [id, reloadCount]);

  // REAL-TIME: reload when a listing changes, or when something of this farmer changes (a follower)
  useEffect(() => {
    const stopListings = listenForChanges("listings", () => setReloadCount((n) => n + 1));
    const stopFarmer = listenForChanges("user_" + id, () => setReloadCount((n) => n + 1));
    return () => {
      stopListings();
      stopFarmer();
    };
  }, [id]);

  if (loading) return <Loading text="Loading the farmer's profile..." />;
  if (error) {
    return (
      <section>
        <Link to="/marketplace" className="back-link">
          ← Back to the Marketplace
        </Link>
        <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />
      </section>
    );
  }

  const isMe = farmer.id === user.uid;

  // When Follow or Unfollow works, change the button and the follower number right away
  function handleFollowChange(nowFollowing) {
    setFarmer((old) => ({
      ...old,
      following: nowFollowing,
      followerCount: old.followerCount + (nowFollowing ? 1 : -1),
    }));
  }

  return (
    <section>
      <Link to="/marketplace" className="back-link">
        ← Back to the Marketplace
      </Link>

      <div className="profile-head card">
        <span className="avatar avatar-xl" aria-hidden="true">
          {(farmer.name || "?")[0].toUpperCase()}
        </span>
        <div className="profile-head-text">
          <p className="eyebrow">Farmer</p>
          <h1>{farmer.name}</h1>
          <p className="muted">{farmer.towns.length > 0 ? `Sells from ${farmer.towns.join(", ")}, Iloilo` : "No crops for sale right now"}</p>
        </div>
        <div className="profile-head-actions">
          {user.role === "buyer" && (
            <>
              <FollowButton farmerId={farmer.id} farmerName={farmer.name} following={farmer.following} onChange={handleFollowChange} notify={notify} />
              <Link to={`/messages/${farmer.id}`} className="btn btn-secondary">
                Message
              </Link>
            </>
          )}
          {isMe && <span className="muted small">This is how buyers see your profile.</span>}
        </div>

        {/* 4 numbers. Each one has a label in words, so the number is never left unexplained. */}
        <dl className="profile-stats">
          <div>
            <dt>Crops for sale</dt>
            <dd>{farmer.listings.length}</dd>
          </div>
          <div>
            <dt>Kilos for sale</dt>
            <dd>{farmer.kgForSale.toLocaleString("en-PH")}</dd>
          </div>
          <div>
            <dt>Completed sales</dt>
            <dd>{farmer.completedOrders}</dd>
          </div>
          <div>
            <dt>Followers</dt>
            <dd>{farmer.followerCount}</dd>
          </div>
        </dl>
      </div>

      <h2 className="section-title">Crops for sale</h2>
      {farmer.listings.length === 0 ? (
        <div className="empty">
          <p>{farmer.name} has no crops for sale right now.</p>
          {user.role === "buyer" && !farmer.following && <p className="muted">Follow them to see their next harvest on your Following page.</p>}
        </div>
      ) : (
        <div className="listing-grid">
          {farmer.listings.map((listing) => (
            <ListingCard key={listing.id} listing={listing} photo={photos[listing.crop]} showFarmer={false}>
              {user.role === "buyer" && <AddToCart listing={listing} cart={cart} setCart={setCart} />}
            </ListingCard>
          ))}
        </div>
      )}
    </section>
  );
}

export default FarmerProfile;

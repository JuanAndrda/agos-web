// ListingDetails.js: the page of ONE listing, at /listings/<id> (added Dec 3).
// A buyer clicks a card on the Marketplace and sees everything about that crop and its seller:
//   - the big photo, the title, the price, the kilos, the town, the harvest date and the notes
//   - Add to cart (buyers) and "Message farmer"
//   - the seller box: the farmer's name, a link to their profile, and View farmer (Follow is on that page)
//   - "More from this farmer": up to 4 of their other crops
//   - Dec 3 (later): "Follow listing" for buyers, to hear when THIS crop gets a new price or
//     comes back in stock (POST or DELETE /api/listings/:id/follow). The photo now fills the
//     whole height of the left side, down to the seller box.
// It uses ONE endpoint: GET /api/listings/:id (listingsService.js), and Wikipedia for the photo
// when the farmer didn't add their own. useParams() reads the <id> from the address.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getListing, followListing, unfollowListing } from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { listenForChanges } from "../services/liveService";
import { formatPeso, cropLink, hasOwnTitle } from "../constants";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ListingCard from "../components/ListingCard";
import AddToCart from "../components/AddToCart";
import Avatar from "../components/Avatar";

// "2026-11-18" -> "Nov 18, 2026"
function formatDate(text) {
  if (!text) return "";
  const [year, month, day] = text.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

// user, cart, setCart and notify are props from App.js
function ListingDetails({ user, cart, setCart, notify }) {
  const { id } = useParams(); // the listing ID from the address /listings/<id>
  const [listing, setListing] = useState(null);
  const [more, setMore] = useState([]); // more from this farmer
  const [photos, setPhotos] = useState({}); // Wikipedia photos of "More from this farmer", by crop
  const [bigPhoto, setBigPhoto] = useState(""); // the big Wikipedia photo of this crop
  const [followingListing, setFollowingListing] = useState(false); // do I follow THIS listing?
  const [followBusy, setFollowBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  // READ: GET /api/listings/:id. Runs when the page opens, when the id changes (a click on
  // "More from this farmer"), and when a live signal says a listing changed.
  useEffect(() => {
    let stale = false;
    async function load() {
      setError("");
      try {
        const data = await getListing(id);
        if (stale) return;
        setListing(data.listing);
        setMore(data.moreFromFarmer);
        setFollowingListing(data.followingListing === true);
        document.title = `${hasOwnTitle(data.listing) ? data.listing.title : data.listing.crop} · AgosUgnayan`;
        // Wikipedia photos: a big one (500 px) for this crop, card size for the other crops
        getCropPhotos([data.listing.crop], 500).then((found) => !stale && setBigPhoto(found[data.listing.crop] || ""));
        const crops = [...new Set(data.moreFromFarmer.map((l) => l.crop))];
        if (crops.length > 0) getCropPhotos(crops).then((found) => !stale && setPhotos(found));
      } catch (err) {
        if (!stale) setError(err.message);
      } finally {
        if (!stale) setLoading(false);
      }
    }
    load();
    return () => {
      stale = true; // an old, slow answer must not replace a newer one
    };
  }, [id, reloadCount]);

  // REAL-TIME: reload when any listing changes (the stock may have gone down)
  useEffect(() => listenForChanges("listings", () => setReloadCount((n) => n + 1)), []);

  // Follow or unfollow THIS listing (one button that switches)
  async function toggleFollowListing() {
    setFollowBusy(true);
    try {
      if (followingListing) {
        await unfollowListing(listing.id);
        setFollowingListing(false);
        notify("You unfollowed this listing.");
      } else {
        await followListing(listing.id);
        setFollowingListing(true);
        notify("You follow this listing now. The bell tells you when its price changes or it is back in stock.");
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setFollowBusy(false);
    }
  }

  // Farmers have no Marketplace in their top bar, so their back link goes to My Listings
  const back = user.role === "farmer" ? { to: "/my-listings", text: "My Listings" } : { to: "/marketplace", text: "the Marketplace" };

  if (loading) return <Loading text="Loading the listing..." />;
  if (error) {
    return (
      <section>
        <Link to={back.to} className="back-link">
          ← Back to {back.text}
        </Link>
        <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />
      </section>
    );
  }

  const isMine = listing.ownerId === user.uid;
  const sold = listing.status === "sold";

  // The Follow listing button: a heart that is filled when I follow this listing, empty when not
  const followListingButton = (
    <button
      type="button"
      className={followingListing ? "btn btn-secondary follow-listing-btn is-following" : "btn btn-secondary follow-listing-btn"}
      aria-pressed={followingListing}
      disabled={followBusy}
      onClick={toggleFollowListing}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="heart-icon">
        <path
          d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.1 4.4 2.6.8-1.5 2.3-2.6 4.4-2.6 3.7 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z"
          fill={followingListing ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      {followingListing ? "Following" : "Follow"}
      {/* On small phones only the short word shows, so it fits beside Add to cart */}
      <span className="follow-listing-word"> listing</span>
    </button>
  );
  const photo = listing.photoUrl || bigPhoto;
  const heading = hasOwnTitle(listing) ? listing.title : listing.crop;

  return (
    <section className="details-page">
      <Link to={back.to} className="back-link">
        ← Back to {back.text}
      </Link>

      <div className="listing-detail">
        <div className="listing-detail-media">
          {photo ? (
            <img src={photo} alt={listing.photoUrl ? `${listing.crop} from ${listing.ownerName}` : `${listing.crop}, from Wikipedia`} />
          ) : (
            <span className="listing-photo-empty" aria-hidden="true">
              {listing.crop[0]}
            </span>
          )}
          {!listing.photoUrl && photo && <p className="photo-source">Sample photo from Wikipedia</p>}
        </div>

        <div className="listing-detail-info">
          <span className={sold ? "status status-sold" : "status status-available"}>
            {sold ? (listing.quantityKg === 0 ? "Sold out" : "Sold") : "Available"}
          </span>
          <h1>{heading}</h1>
          <Link to={cropLink(listing.crop)} className="listing-crop">
            {listing.crop}: see PSA prices →
          </Link>
          <p className="listing-price listing-price-big">
            ₱{formatPeso(listing.pricePerKg)} <span>/ kg</span>
          </p>

          <dl className="detail-facts">
            <div>
              <dt>Available</dt>
              <dd>{Number(listing.quantityKg).toLocaleString("en-PH")} kg</dd>
            </div>
            <div>
              <dt>Town</dt>
              <dd>{listing.town}</dd>
            </div>
            <div>
              <dt>Harvest</dt>
              <dd>{listing.harvestDate ? formatDate(listing.harvestDate) : "Not given"}</dd>
            </div>
            <div>
              <dt>Posted</dt>
              <dd>{listing.createdAt ? formatDate(listing.createdAt) : ""}</dd>
            </div>
          </dl>
          {/* The farmer's notes, under a "Description" label (Dec 3, Juan's ask) */}
          {listing.notes && (
            <div className="detail-description">
              <h2>Description</h2>
              <p>{listing.notes}</p>
            </div>
          )}

          {/* What I can do here depends on who I am */}
          <div className="detail-actions">
            {user.role === "buyer" && sold && <p className="muted">This crop is sold out. Follow this listing to hear when it is back in stock.</p>}
            {/* Follow listing sits in the same row as Add to cart and takes the free space */}
            {user.role === "buyer" && !sold && <AddToCart listing={listing} cart={cart} setCart={setCart} extra={followListingButton} />}
            {user.role === "buyer" && sold && followListingButton}
            {isMine && (
              <Link to="/my-listings" className="btn btn-secondary">
                This is your listing: manage it on My Listings
              </Link>
            )}
          </div>

          {/* The seller box */}
          <div className="seller-box">
            <Avatar name={listing.ownerName} photoUrl={listing.ownerPhoto} size="lg" />
            <div className="seller-box-text">
              <span className="muted small">Sold by</span>
              <Link to={`/farmers/${listing.ownerId}`} className="seller-box-name">
                {listing.ownerName}
              </Link>
            </div>
            {/* Dec 3 (Juan): "View farmer" opens the farmer's page (Follow is there). Messages are
                between a buyer and a farmer, so only buyers see these two buttons. */}
            {user.role === "buyer" && (
              <div className="seller-box-actions">
                <Link to={`/farmers/${listing.ownerId}`} className="btn btn-primary">
                  View farmer
                </Link>
                <Link to={`/messages/${listing.ownerId}`} className="btn btn-secondary">
                  Message farmer
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {more.length > 0 && (
        <div className="detail-more">
          <div className="section-head">
            <h2>More from {listing.ownerName}</h2>
            <Link to={`/farmers/${listing.ownerId}`}>See profile →</Link>
          </div>
          <div className="listing-grid">
            {more.map((l) => (
              <ListingCard key={l.id} listing={l} photo={photos[l.crop]} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default ListingDetails;

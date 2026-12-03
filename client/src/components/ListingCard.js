// ListingCard.js: one crop listing as a card, on the Marketplace.
// (Since Dec 2, My Listings shows the farmer's own listings as ROWS instead, see MyListings.js,
// because a farmer manages them like a list, while a buyer browses them like a shop.)
// "children" are extra things under the card, like the Add to cart box.
// "photo" is the crop's Wikipedia photo (the same one Crop Details shows). The page loads it
// and passes it in. Since Dec 2 a farmer can add their OWN photo (listing.photoUrl), which is
// shown first. With neither, the card shows the crop's first letter.
// The heading is the farmer's listing title (Dec 2); the crop name stays under it as a link.
// "showFarmer" = false hides the farmer's name and contact number.
// Dec 3: the card is CLICKABLE. The photo and the title open the listing's details page
// (/listings/<id>), and the farmer's name opens the farmer's profile (/farmers/<id>).
// Dec 3 (later, Juan's layout): SMALLER, squarer cards, 5 in a row on a laptop. A card shows only
// what a buyer needs to choose: photo, title, crop, price, kilos and town, and the farmer.
// The harvest date, notes and "Add to cart" are on the listing's own page (ListingDetails.js).
// "mine" = true on the farmer's own listing, which gets a small "Your listing" tag.
import { Link } from "react-router-dom";
import { formatPeso, cropLink, hasOwnTitle } from "../constants";

function ListingCard({ listing, photo, children, showFarmer = true, mine = false }) {
  const sold = listing.status === "sold";
  // Sold out = every kilo was ordered (the server marks it sold when the stock reaches 0 kg)
  const soldOut = sold && listing.quantityKg === 0;

  // The card reads top to bottom in the order a buyer decides:
  //   photo (with the status on it) -> title and crop -> PRICE -> kilos and town -> farmer
  return (
    <article className={sold ? "listing-card sold" : "listing-card"}>
      {/* The photo is a link to the details page. tabIndex -1 + aria-hidden: keyboard and screen
          reader users get ONE link per card (the title below), not two links to the same page. */}
      <Link to={`/listings/${listing.id}`} className="listing-media" tabIndex={-1} aria-hidden="true">
        {/* The SMALL copy of the farmer's photo (thumbUrl), else the crop's Wikipedia photo, else
            the crop's first letter. loading="lazy" = only when the card scrolls near the screen. */}
        {listing.photoUrl ? (
          <img className="listing-photo" src={listing.thumbUrl || listing.photoUrl} alt="" loading="lazy" decoding="async" width="300" height="225" />
        ) : photo ? (
          <img className="listing-photo" src={photo} alt="" loading="lazy" decoding="async" width="300" height="225" />
        ) : (
          <span className="listing-photo listing-photo-empty">{listing.crop[0]}</span>
        )}
        {/* The status is written in words, not shown by color alone */}
        <span className={sold ? "status status-sold" : "status status-available"}>
          {soldOut ? "Sold out" : sold ? "Sold" : "Available"}
        </span>
      </Link>

      <div className="listing-body">
        <div className="listing-title">
          {/* The farmer's title, or the crop for listings posted before titles existed.
              title="..." shows the whole name on hover when a long one is cut with "..." */}
          <h3 title={hasOwnTitle(listing) ? listing.title : listing.crop}>
            <Link to={`/listings/${listing.id}`} className="listing-link">
              {hasOwnTitle(listing) ? listing.title : listing.crop}
            </Link>
          </h3>
          {/* Test data made by server/demo/seed.js, so nobody takes it for a real farmer's listing */}
          {listing.demo && <span className="demo-badge">Demo</span>}
        </div>
        {hasOwnTitle(listing) && (
          <Link to={cropLink(listing.crop)} className="listing-crop">
            {listing.crop}
          </Link>
        )}

        <p className="listing-price">
          ₱{formatPeso(listing.pricePerKg)} <span>/ kg</span>
        </p>
        <p className="listing-meta">
          {Number(listing.quantityKg).toLocaleString("en-PH")} kg · {listing.town}
        </p>

        {showFarmer && (
          <div className="listing-seller">
            {mine ? (
              <span className="tag">Your listing</span>
            ) : (
              <Link to={`/farmers/${listing.ownerId}`} className="seller-name" title={`See ${listing.ownerName}'s profile`}>
                {listing.ownerName}
              </Link>
            )}
          </div>
        )}

        {children && <div className="listing-actions">{children}</div>}
      </div>
    </article>
  );
}

export default ListingCard;

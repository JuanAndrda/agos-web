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
import { Link } from "react-router-dom";
import { formatPeso, cropLink, hasOwnTitle } from "../constants";

// "2026-11-18" -> "Nov 18, 2026"
function formatDate(text) {
  if (!text) return "";
  const [year, month, day] = text.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// "09171234567" -> "0917 123 4567", easier to read (and "+639171234567" -> "+63 917 123 4567")
function formatPhone(number) {
  if (number.startsWith("+63")) {
    return `+63 ${number.slice(3, 6)} ${number.slice(6, 9)} ${number.slice(9)}`;
  }
  return `${number.slice(0, 4)} ${number.slice(4, 7)} ${number.slice(7)}`;
}

function ListingCard({ listing, photo, children, showFarmer = true }) {
  const sold = listing.status === "sold";
  // Sold out = every kilo was ordered (the server marks it sold when the stock reaches 0 kg)
  const soldOut = sold && listing.quantityKg === 0;

  // Dec 2 redesign. The card reads top to bottom in the order a buyer decides:
  //   photo -> crop name and status -> PRICE (the biggest text) -> kilos, town, harvest
  //   -> notes -> who sells it -> the buttons
  return (
    <article className={sold ? "listing-card sold" : "listing-card"}>
      {/* The crop photo from Wikipedia. The farmer never uploads a photo: we show the crop's own. */}
      {/* The photo is a link to the details page. tabIndex -1 + aria-hidden: keyboard and screen
          reader users get ONE link per card (the title below), not two links to the same page. */}
      <Link to={`/listings/${listing.id}`} className="listing-media" tabIndex={-1} aria-hidden="true">
        {/* Dec 3 (speed): the card loads the SMALL copy of the farmer's photo (thumbUrl, about 30 KB).
            loading="lazy" = only when the card scrolls near the screen; decoding="async" = the
            browser unpacks the picture without freezing the page. width/height keep the space. */}
        {listing.photoUrl ? (
          <img className="listing-photo" src={listing.thumbUrl || listing.photoUrl} alt={`${listing.crop} from ${listing.ownerName}`} loading="lazy" decoding="async" width="480" height="300" />
        ) : photo ? (
          <img className="listing-photo" src={photo} alt={`${listing.crop}, from Wikipedia`} loading="lazy" decoding="async" width="480" height="300" />
        ) : (
          <span className="listing-photo listing-photo-empty" aria-hidden="true">
            {listing.crop[0]}
          </span>
        )}
        {/* The status is written in words, not shown by color alone */}
        <span className={sold ? "status status-sold" : "status status-available"}>
          {soldOut ? "Sold out" : sold ? "Sold" : "Available"}
        </span>
      </Link>

      <div className="listing-body">
        <div className="listing-title">
          {/* The farmer's title, or the crop for listings posted before titles existed */}
          <h3>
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

        {/* Quantity, Town and Harvest: small labels above their values, side by side */}
        <dl className="listing-facts">
          <div>
            <dt>Available</dt>
            <dd>{Number(listing.quantityKg).toLocaleString("en-PH")} kg</dd>
          </div>
          <div>
            <dt>Town</dt>
            <dd>{listing.town}</dd>
          </div>
          {listing.harvestDate && (
            <div>
              <dt>Harvest</dt>
              <dd>{formatDate(listing.harvestDate)}</dd>
            </div>
          )}
        </dl>

        {listing.notes && <p className="listing-notes">"{listing.notes}"</p>}

        {/* The seller row: who sells it. Since Dec 2 the server sends the phone number only to the
            farmer who owns the listing; a buyer gets it on their order after the farmer accepts. */}
        {showFarmer && (
          <div className="listing-seller">
            <Link to={`/farmers/${listing.ownerId}`} className="seller-name" title={`See ${listing.ownerName}'s profile`}>
              <strong>{listing.ownerName}</strong>
            </Link>
            {listing.contactNumber ? (
              // "tel:" opens the phone app on a phone, so it can call or text in one tap
              <a href={`tel:${listing.contactNumber}`} className="contact-link">
                {formatPhone(listing.contactNumber)}
              </a>
            ) : (
              <span className="muted small">Contact shared after the farmer accepts</span>
            )}
          </div>
        )}

        {children && <div className="listing-actions">{children}</div>}
      </div>
    </article>
  );
}

export default ListingCard;

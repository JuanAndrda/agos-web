// Cart.js: the buyer's cart. Change the kilos, remove items, see the total, then send everything
// as order requests with ONE call: POST /api/orders. The server checks the stock again inside a
// Firestore transaction (server/orders.js), because another buyer may have ordered in the meantime.
// Remove has an Undo button in its pop-up message. "Clear cart" removes everything, so it asks first.
//
// Dec 3: the cart is saved in the browser, so an item may be old: the farmer may have changed the
// price, sold some kilos, or deleted the listing since. So when the Cart opens (and when any listing
// changes, through the live signal), it asks GET /api/listings/:id for each item and uses the NEW
// price and kilos. A changed price gets a note; a sold-out or deleted item must be removed before
// sending (Nielsen: visibility of system status, error prevention).
//
// Dec 3 (later, Juan's layout): each item has a CHECKMARK on the left and the crop's photo next to
// it. The photo and the name open the listing's page. Only the CHECKED items count in the Summary
// and are sent with "Send order request"; the unchecked ones stay in the cart for later.
// The checkmark is saved on the item itself ("selected: false" when unchecked), so it is
// remembered with the cart in the browser. A sold-out or deleted item can't be checked.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { placeOrders } from "../services/ordersService";
import { getListing } from "../services/listingsService";
import { listenForChanges } from "../services/liveService";
import { formatPeso, kilosProblem } from "../constants";
import { getCropPhotos } from "../services/wikipediaService";
import CropThumb from "../components/CropThumb";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";

// Checks one cart item. Returns a message, or "" when it is OK.
// "check" is what the Cart learned from the server: { gone: true } or { soldOut: true } (or nothing).
function checkItem(item, check) {
  if (check && check.gone) return "The farmer deleted this listing. Remove it to send the rest.";
  if (check && check.soldOut) return "This crop is sold out now. Remove it to send the rest.";
  const kilos = item.quantityKg;
  const problem = kilosProblem(kilos); // Dec 3: up to 2 decimals, like 1.5 kg
  if (problem) return problem;
  if (kilos > item.listing.quantityKg) return `Only ${item.listing.quantityKg} kg left.`;
  return "";
}

// cart, setCart and notify are props from App.js
function Cart({ cart, setCart, notify }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sentCount, setSentCount] = useState(0); // how many orders were sent (0 = none yet)
  const [askClear, setAskClear] = useState(false); // true = the "Clear your cart?" box is open
  const [checks, setChecks] = useState({}); // what changed per item, like { abc123: { oldPrice: 50 } }
  const [refreshCount, setRefreshCount] = useState(0); // +1 = check the items again
  const [photos, setPhotos] = useState({}); // Wikipedia photos by crop, for items without the farmer's photo

  useEffect(() => {
    document.title = "Cart · AgosUgnayan";
  }, []);

  // REAL-TIME: a listing changed somewhere (a sale, a new price): check the items again
  useEffect(() => listenForChanges("listings", () => setRefreshCount((n) => n + 1)), []);

  // Check every item with the server: GET /api/listings/:id for each one, all at the same time.
  // Promise.allSettled waits for ALL of them, even when some fail (Promise.all would stop at the
  // first failure). A 404 means the farmer deleted the listing.
  useEffect(() => {
    if (cart.length === 0) return;
    let stale = false;
    const ids = cart.map((item) => item.listing.id);
    Promise.allSettled(ids.map((id) => getListing(id))).then((results) => {
      if (stale) return;
      const fresh = {}; // id -> the listing as it is now
      const newChecks = {};
      results.forEach((result, i) => {
        const id = ids[i];
        const old = cart.find((item) => item.listing.id === id);
        if (result.status === "fulfilled") {
          const listing = result.value.listing;
          fresh[id] = listing;
          const check = {};
          // Keep the FIRST price the buyer saw, so the note still shows after the next check
          const firstPrice = checks[id] && checks[id].oldPrice !== undefined ? checks[id].oldPrice : old.listing.pricePerKg;
          if (firstPrice !== listing.pricePerKg) check.oldPrice = firstPrice;
          if (listing.status !== "available" || listing.quantityKg <= 0) check.soldOut = true;
          newChecks[id] = check;
        } else if (result.reason.status === 404) {
          newChecks[id] = { gone: true };
        }
        // Any other problem (like no internet): keep the saved copy, the server checks again on send
      });
      setChecks(newChecks);
      // Put the new price and kilos in the cart. The updater gets the newest cart, so a kilos box
      // the buyer changed meanwhile is kept.
      setCart((current) => current.map((item) => (fresh[item.listing.id] ? { ...item, listing: { ...item.listing, ...fresh[item.listing.id] } } : item)));
    });
    return () => {
      stale = true;
    };
    // Only when the page opens and on each live signal, not on every kilos change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshCount]);

  // The crops' Wikipedia photos, once per crop (for items without the farmer's own photo)
  const cropNames = [...new Set(cart.map((item) => item.listing.crop))].sort().join(",");
  useEffect(() => {
    if (!cropNames) return;
    let stale = false;
    getCropPhotos(cropNames.split(",")).then((found) => !stale && setPhotos(found));
    return () => {
      stale = true;
    };
  }, [cropNames]);

  // Change the kilos of one item (the number box). "...item" keeps its checkmark.
  function changeQuantity(listingId, quantityKg) {
    setCart(cart.map((item) => (item.listing.id === listingId ? { ...item, quantityKg: quantityKg } : item)));
  }

  // The checkmarks. An item is checked unless it says selected: false.
  function isChecked(item) {
    return item.selected !== false && !unavailable(item);
  }
  function toggleItem(listingId) {
    setCart(cart.map((item) => (item.listing.id === listingId ? { ...item, selected: item.selected === false } : item)));
  }
  // "Select all" checks every item, or unchecks every item when all are checked already
  function toggleAll() {
    const allOn = cart.every((item) => unavailable(item) || item.selected !== false);
    setCart(cart.map((item) => ({ ...item, selected: !allOn })));
  }

  // Remove one item: keep every item except this one. The pop-up message has an Undo button
  // that puts the SAME cart back (we keep a copy of it in "before").
  function removeFromCart(listingId) {
    const before = cart;
    const removed = cart.find((item) => item.listing.id === listingId);
    setCart(cart.filter((item) => item.listing.id !== listingId));
    notify(`${removed.listing.crop} was removed from your cart.`, "success", "Undo", () => setCart(before));
  }

  // Runs when the buyer presses "Clear cart" INSIDE the "Clear your cart?" box
  function clearCart() {
    setCart([]);
    setAskClear(false);
    notify("Your cart is empty now.");
  }

  // The total of the whole cart: add up kilos × price of every item with reduce()
  // Items the farmer deleted or sold out don't count in the total
  function unavailable(item) {
    const check = checks[item.listing.id];
    return Boolean(check && (check.gone || check.soldOut));
  }
  // Only the CHECKED items count: the Summary, the total and what is sent
  const chosen = cart.filter((item) => isChecked(item));
  const total = chosen.reduce((sum, item) => sum + (item.quantityKg || 0) * item.listing.pricePerKg, 0);
  const hasProblem = chosen.some((item) => checkItem(item, checks[item.listing.id]) !== "");
  const canCheck = cart.filter((item) => !unavailable(item));
  const allChecked = canCheck.length > 0 && canCheck.every((item) => item.selected !== false);
  const changedCount = cart.filter((item) => {
    const check = checks[item.listing.id];
    return check && (check.gone || check.soldOut || check.oldPrice !== undefined);
  }).length;

  async function handleCheckout() {
    setSending(true);
    setError("");
    try {
      const orders = await placeOrders(chosen); // CREATE: POST /api/orders -> 201 Created
      // The checked items are sent, so they leave the cart. The unchecked ones stay.
      const sentIds = chosen.map((item) => item.listing.id);
      setCart((current) => current.filter((item) => !sentIds.includes(item.listing.id)));
      setSentCount(orders.length);
      notify(orders.length === 1 ? "Your order request was sent." : `Your ${orders.length} order requests were sent.`);
    } catch (err) {
      console.error(err);
      setError(err.message); // 409 Conflict, like "Only 3 kg of Tomato from Ana Reyes is left. Lower the quantity."
      setRefreshCount((n) => n + 1); // get the newest kilos and prices, so the cart shows what changed
    } finally {
      setSending(false);
    }
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Your cart</h1>
          <p>Send an order request. When the farmer accepts, you get their number and the pickup and payment details.</p>
        </div>
      </header>

      {sentCount > 0 && (
        <p className="success-box" role="status">
          {sentCount === 1 ? "Your order request was sent." : `Your ${sentCount} order requests were sent.`} The farmer
          will accept or decline it. <Link to="/orders">See your orders</Link>
        </p>
      )}
      {error && <ErrorMessage message={error} />}
      {changedCount > 0 && (
        <p className="notice-box" role="status">
          {changedCount === 1 ? "1 item changed" : `${changedCount} items changed`} since you added {changedCount === 1 ? "it" : "them"}. The
          cart now shows the farmers' newest prices and kilos. See the notes below.
        </p>
      )}

      {cart.length === 0 ? (
        <div className="empty">
          <p>Your cart is empty.</p>
          <Link to="/marketplace" className="btn btn-primary">
            Go to the Marketplace
          </Link>
        </div>
      ) : (
        // Two columns on a laptop: the items (left) and the summary with the total and the button
        // (right, it stays in view while you scroll). On a phone the summary goes under the items.
        <div className="cart-layout">
          <div className="cart-list-wrap">
          {/* One checkbox for all the items */}
          <label className="cart-select-all">
            <input type="checkbox" checked={allChecked} onChange={toggleAll} disabled={canCheck.length === 0} />
            Select all ({canCheck.length})
          </label>
          <ul className="cart-list">
            {cart.map((item) => {
              const { listing } = item;
              const check = checks[listing.id] || {};
              const problem = checkItem(item, check);
              const inputId = `cart-kilos-${listing.id}`;
              return (
                <li key={listing.id} className={check.gone || check.soldOut ? "cart-item is-unavailable" : "cart-item"}>
                  {/* The checkmark: checked items count in the Summary and are sent */}
                  <input
                    type="checkbox"
                    className="cart-check"
                    checked={isChecked(item)}
                    disabled={unavailable(item)}
                    onChange={() => toggleItem(listing.id)}
                    aria-label={`Include ${listing.title || listing.crop} in this order`}
                  />
                  {/* The photo opens the listing's page. tabIndex -1: the name below is the keyboard link. */}
                  <Link to={`/listings/${listing.id}`} className="cart-photo" tabIndex={-1} aria-hidden="true">
                    <CropThumb crop={listing.crop} src={listing.thumbUrl || listing.photoUrl} fallback={photos[listing.crop]} size={64} />
                  </Link>
                  <div className="cart-item-info">
                    <Link to={`/listings/${listing.id}`} className="cart-item-name">
                      {listing.title || listing.crop}
                    </Link>
                    <span className="muted">
                      {listing.title ? `${listing.crop} · ` : ""}
                      {listing.ownerName} · {listing.town}
                    </span>
                    <span className="muted small">₱{formatPeso(listing.pricePerKg)} per kg · {listing.quantityKg} kg available</span>
                    {/* Deleted or sold out: the message goes under the crop name, where there is room */}
                    {unavailable(item) && (
                      <p id={`${inputId}-error`} className="field-error">
                        {problem}
                      </p>
                    )}
                    {check.oldPrice !== undefined && (
                      <span className="cart-note">
                        The price changed from ₱{formatPeso(check.oldPrice)} to ₱{formatPeso(listing.pricePerKg)} per kg.
                      </span>
                    )}
                  </div>
                  <div className="cart-item-kilos">
                    <label htmlFor={inputId}>Kilos</label>
                    <input
                      id={inputId}
                      type="number"
                      min="0"
                      max={listing.quantityKg}
                      step="0.01"
                      inputMode="decimal"
                      // An empty box is saved as 0, so checkItem() asks for a number
                      value={item.quantityKg || ""}
                      disabled={check.gone || check.soldOut}
                      onChange={(e) => changeQuantity(listing.id, Number(e.target.value))}
                      aria-invalid={Boolean(problem)}
                      aria-describedby={problem ? `${inputId}-error` : undefined}
                    />
                    {/* A wrong kilos number: the message goes under the box */}
                    {problem && !unavailable(item) && (
                      <p id={`${inputId}-error`} className="field-error">
                        {problem}
                      </p>
                    )}
                  </div>
                  <p className="cart-item-total">
                    <span className="cell-label">Subtotal</span>
                    {unavailable(item) ? "Not counted" : `₱${formatPeso((item.quantityKg || 0) * listing.pricePerKg)}`}
                  </p>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small cart-remove"
                    onClick={() => removeFromCart(listing.id)}
                    aria-label={`Remove ${listing.crop} from your cart`}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
          </div>

          <aside className="cart-summary" aria-label="Order summary">
            <h2>Summary</h2>
            <dl>
              <div>
                <dt>Items</dt>
                <dd>
                  {chosen.length} of {cart.length}
                </dd>
              </div>
              <div>
                <dt>Farmers</dt>
                {/* new Set() keeps each farmer once, so .size = how many different farmers */}
                <dd>{new Set(chosen.map((item) => item.listing.ownerId)).size}</dd>
              </div>
              <div className="cart-total">
                <dt>Total</dt>
                <dd>₱{formatPeso(total)}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-primary btn-block" onClick={handleCheckout} disabled={sending || hasProblem || chosen.length === 0}>
              {sending ? "Sending..." : "Send order request"}
            </button>
            {chosen.length === 0 && <p className="help">Check at least one item to send.</p>}
            <p className="help">No payment in the app. Each farmer shares the pickup and payment details when they accept.</p>
            <button type="button" className="link-button cart-clear" onClick={() => setAskClear(true)} disabled={sending}>
              Clear cart
            </button>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={askClear}
        title="Clear your cart?"
        message={<p>All {cart.length} item{cart.length === 1 ? "" : "s"} will be removed. No order requests will be sent.</p>}
        confirmText="Clear cart"
        danger
        onConfirm={clearCart}
        onCancel={() => setAskClear(false)}
      />
    </section>
  );
}

export default Cart;

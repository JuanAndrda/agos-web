// Cart.js: the buyer's cart. Change the kilos, remove items, see the total, then send everything
// as order requests with ONE call: POST /api/orders. The server checks the stock again inside a
// Firestore transaction (server/orders.js), because another buyer may have ordered in the meantime.
// Remove has an Undo button in its pop-up message. "Clear cart" removes everything, so it asks first.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { placeOrders } from "../services/ordersService";
import { formatPeso } from "../constants";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";

// Checks one cart item. Returns a message, or "" when it is OK.
function checkItem(item) {
  const kilos = item.quantityKg;
  if (!Number.isInteger(kilos) || kilos <= 0) return "Enter whole kilos, more than 0.";
  if (kilos > item.listing.quantityKg) return `Only ${item.listing.quantityKg} kg left.`;
  return "";
}

// cart, setCart and notify are props from App.js
function Cart({ cart, setCart, notify }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sentCount, setSentCount] = useState(0); // how many orders were sent (0 = none yet)
  const [askClear, setAskClear] = useState(false); // true = the "Clear your cart?" box is open

  useEffect(() => {
    document.title = "Cart · AgosUgnayan";
  }, []);

  // Change the kilos of one item (the number box)
  function changeQuantity(listingId, quantityKg) {
    setCart(cart.map((item) => (item.listing.id === listingId ? { listing: item.listing, quantityKg: quantityKg } : item)));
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
  const total = cart.reduce((sum, item) => sum + (item.quantityKg || 0) * item.listing.pricePerKg, 0);
  const hasProblem = cart.some((item) => checkItem(item) !== "");

  async function handleCheckout() {
    setSending(true);
    setError("");
    try {
      const orders = await placeOrders(cart); // CREATE: POST /api/orders -> 201 Created
      setCart([]); // the orders are sent, so empty the cart
      setSentCount(orders.length);
      notify(orders.length === 1 ? "Your order request was sent." : `Your ${orders.length} order requests were sent.`);
    } catch (err) {
      console.error(err);
      setError(err.message); // 409 Conflict, like "Only 3 kg of Tomato from Ana Reyes is left. Lower the quantity."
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
          <ul className="cart-list">
            {cart.map((item) => {
              const { listing } = item;
              const problem = checkItem(item);
              const inputId = `cart-kilos-${listing.id}`;
              return (
                <li key={listing.id} className="cart-item">
                  <div className="cart-item-info">
                    <strong>{listing.title || listing.crop}</strong>
                    <span className="muted">
                      {listing.title ? `${listing.crop} · ` : ""}
                      {listing.ownerName} · {listing.town}
                    </span>
                    <span className="muted small">₱{formatPeso(listing.pricePerKg)} per kg · {listing.quantityKg} kg available</span>
                  </div>
                  <div className="cart-item-kilos">
                    <label htmlFor={inputId}>Kilos</label>
                    <input
                      id={inputId}
                      type="number"
                      min="1"
                      max={listing.quantityKg}
                      step="1"
                      inputMode="numeric"
                      // An empty box is saved as 0, so checkItem() asks for a number
                      value={item.quantityKg || ""}
                      onChange={(e) => changeQuantity(listing.id, Number(e.target.value))}
                      aria-invalid={Boolean(problem)}
                      aria-describedby={problem ? `${inputId}-error` : undefined}
                    />
                    {problem && (
                      <p id={`${inputId}-error`} className="field-error">
                        {problem}
                      </p>
                    )}
                  </div>
                  <p className="cart-item-total">
                    <span className="cell-label">Subtotal</span>₱{formatPeso((item.quantityKg || 0) * listing.pricePerKg)}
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

          <aside className="cart-summary" aria-label="Order summary">
            <h2>Summary</h2>
            <dl>
              <div>
                <dt>Items</dt>
                <dd>{cart.length}</dd>
              </div>
              <div>
                <dt>Farmers</dt>
                {/* new Set() keeps each farmer once, so .size = how many different farmers */}
                <dd>{new Set(cart.map((item) => item.listing.ownerId)).size}</dd>
              </div>
              <div className="cart-total">
                <dt>Total</dt>
                <dd>₱{formatPeso(total)}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-primary btn-block" onClick={handleCheckout} disabled={sending || hasProblem}>
              {sending ? "Sending..." : "Send order request"}
            </button>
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

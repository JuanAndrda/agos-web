// OfferForm.js: the farmer's "Send an offer" box inside a chat (added Dec 3).
// The farmer picks one of their listings that is for sale, the kilos, the price per kg (the
// listing price to start with, but they may give a deal), and where to pick up and how to pay.
// The total is worked out while they type. It uses the same "Are you sure?" box (ConfirmDialog)
// as the Accept order box on the Orders page, with the form inside.
// "preset" can fill the form from a buyer request: { crop: "Tomato", kg: 50 }.
import { useEffect, useState } from "react";
import { getMyListings } from "../services/listingsService";
import { sendOffer } from "../services/messagesService";
import { formatPeso, hasOwnTitle } from "../constants";
import ConfirmDialog from "./ConfirmDialog";

function OfferForm({ open, buyer, preset, onClose, onSent }) {
  const [listings, setListings] = useState(null); // my listings that are for sale
  const [listingId, setListingId] = useState("");
  const [kg, setKg] = useState("");
  const [price, setPrice] = useState("");
  const [pickup, setPickup] = useState("");
  const [payment, setPayment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // When the box opens: load my listings (GET /api/listings/mine) and fill the form
  useEffect(() => {
    if (!open) return;
    setError("");
    getMyListings()
      .then((all) => {
        const forSale = all.filter((l) => l.status === "available" && l.quantityKg > 0);
        setListings(forSale);
        // From a buyer request: pick my listing of that crop, and the kilos they asked for
        const match = preset ? forSale.find((l) => l.crop === preset.crop) : null;
        const first = match || forSale[0];
        if (first) {
          setListingId(first.id);
          setPrice(String(first.pricePerKg));
          setKg(preset && match ? String(Math.min(preset.kg, first.quantityKg)) : "");
        }
      })
      .catch((err) => setError(err.message));
  }, [open, preset]);

  const listing = listings ? listings.find((l) => l.id === listingId) : null;
  const total = Number(kg) * Number(price);

  // A new listing chosen: start with its own price
  function chooseListing(id) {
    setListingId(id);
    const chosen = listings.find((l) => l.id === id);
    if (chosen) setPrice(String(chosen.pricePerKg));
  }

  // Checks the form, then sends it: POST /api/messages/with/<buyer id>/offers
  async function handleSend() {
    const wanted = Number(kg);
    if (!listing) return setError("Choose one of your listings.");
    if (!Number.isInteger(wanted) || wanted <= 0) return setError("Enter a whole number of kilos, more than 0.");
    if (wanted > listing.quantityKg) return setError(`You only have ${listing.quantityKg} kg of ${listing.crop}.`);
    if (!(Number(price) > 0 && Number(price) <= 10000)) return setError("Enter a price above ₱0 and up to ₱10,000.");
    if (pickup.trim().length < 5) return setError("Write where and when the buyer can pick up (at least 5 characters).");
    if (payment.trim().length < 5) return setError("Write how the buyer should pay (at least 5 characters).");
    setBusy(true);
    setError("");
    try {
      await sendOffer(buyer.id, {
        listingId: listing.id,
        quantityKg: wanted,
        pricePerKg: Number(price),
        pickupDetails: pickup.trim(),
        paymentDetails: payment.trim(),
      });
      onSent();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={open}
      title={`Send an offer to ${buyer ? buyer.name : ""}`}
      message={
        <div className="accept-form offer-form">
          {listings === null && !error && <p className="help">Loading your listings...</p>}
          {listings && listings.length === 0 && <p className="lock-note">You have no listings for sale. Post or restock one on My Listings first.</p>}
          {listings && listings.length > 0 && (
            <>
              <div className="field">
                <label htmlFor="offer-listing">From my listing</label>
                <select id="offer-listing" value={listingId} onChange={(e) => chooseListing(e.target.value)}>
                  {listings.map((l) => (
                    <option key={l.id} value={l.id}>
                      {hasOwnTitle(l) ? `${l.title} (${l.crop})` : l.crop} · {l.quantityKg} kg left · ₱{formatPeso(l.pricePerKg)}/kg
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="offer-kg">Kilos</label>
                  <input id="offer-kg" type="number" inputMode="numeric" min="1" step="1" max={listing ? listing.quantityKg : undefined} value={kg} onChange={(e) => setKg(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="offer-price">Price per kg (₱)</label>
                  <input id="offer-price" type="number" inputMode="decimal" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="offer-pickup">Pickup: where and when</label>
                <textarea id="offer-pickup" rows="2" maxLength={300} value={pickup} onChange={(e) => setPickup(e.target.value)} placeholder="e.g. At my farm in Anilao, Saturday 7 to 10 AM" />
              </div>
              <div className="field">
                <label htmlFor="offer-payment">Payment: how to pay</label>
                <textarea id="offer-payment" rows="2" maxLength={300} value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="e.g. Cash on pickup, or GCash 0917 123 4567" />
              </div>
              <p className="offer-total">
                Total: <strong>₱{formatPeso(total > 0 ? total : 0)}</strong>
              </p>
              <p className="help">The kilos are taken from your listing only when the buyer accepts. Then it becomes an accepted order.</p>
            </>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      }
      confirmText="Send offer"
      cancelText="Go back"
      busy={busy}
      onConfirm={handleSend}
      onCancel={onClose}
    />
  );
}

export default OfferForm;

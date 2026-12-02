// MyListings.js: a farmer's own listings, with all four CRUD actions:
// Create (Post a crop), Read (the list), Update (Edit, or Mark as sold) and Delete.
// Delete first asks "Are you sure?" in a ConfirmDialog. After every action a pop-up message (toast)
// says what happened, and "Mark as sold" has an Undo button in case it was a wrong click.
import { useEffect, useState } from "react";
import {
  getMyListings,
  addListing,
  updateListing,
  markSold,
  deleteListing,
} from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { Link } from "react-router-dom";
import { formatPeso, cropLink } from "../constants";
import ListingForm from "../components/ListingForm";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";

// Available listings first, then the newest first.
// The server sends the time as text like "2026-11-15T12:30:00.000Z", and Date.parse makes it a number.
function sortListings(list) {
  const time = (l) => (l.createdAt ? Date.parse(l.createdAt) : Date.now());
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === "available" ? -1 : 1;
    return time(b) - time(a);
  });
}

// "2026-11-18" -> "Nov 18" (the year is left out to keep the row short)
function formatDay(text) {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

// notify is a prop from App.js: it shows the pop-up message (Toast.js)
function MyListings({ notify }) {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formMode, setFormMode] = useState(null); // null (no form), "add", or the listing being edited
  const [busyId, setBusyId] = useState(null); // the listing that is being changed right now
  const [toDelete, setToDelete] = useState(null); // the listing in the "Delete?" box, or null
  const [photos, setPhotos] = useState({}); // like { Tomato: "https://upload.wikimedia.org/..." }

  // The name in the browser tab
  useEffect(() => {
    document.title = "My Listings · AgosUgnayan";
  }, []);

  // READ: GET /api/listings/mine. A plain async function with try / catch / finally.
  async function loadListings() {
    setLoading(true);
    setError("");
    try {
      const data = await getMyListings(); // 200 OK: my listings
      setListings(sortListings(data));
      setLoading(false); // show the cards now; the photos come after
      loadPhotos(data);
    } catch (err) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // GET Wikipedia for the photo of each crop I sell (once per crop, not once per card)
  async function loadPhotos(list) {
    const crops = [];
    for (const listing of list) {
      if (!crops.includes(listing.crop)) crops.push(listing.crop);
    }
    setPhotos(await getCropPhotos(crops));
  }

  // Load my listings once, when the page opens
  useEffect(() => {
    loadListings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openForm(mode) {
    setFormMode(mode);
  }

  // Called by ListingForm after its checks pass. If this throws, the form shows the error.
  async function handleSave(form) {
    try {
      if (formMode === "add") {
        await addListing(form); // CREATE: POST /api/listings
        notify(`Your ${form.crop} listing is posted. Buyers can see it in the Marketplace now.`);
      } else {
        await updateListing(formMode.id, form); // UPDATE: PATCH /api/listings/:id
        notify(`Your ${form.crop} listing is updated.`);
      }
    } catch (err) {
      console.error(err);
      throw err; // ListingForm catches it and shows the message, like "Only farmers can do this." (403)
    }
    setFormMode(null);
    loadListings();
  }

  // Runs one action (mark sold or delete) on one listing. Gives back true when it worked.
  // The result shows as a pop-up message: green when it worked, red with the reason when it didn't.
  async function runAction(listing, action, successText, actionText, onAction) {
    setBusyId(listing.id);
    try {
      await action(listing.id);
      notify(successText, "success", actionText, onAction);
      await loadListings();
      return true;
    } catch (err) {
      console.error(err);
      notify(err.message, "error");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  // Mark as sold is easy to undo, so we don't ask first. The message has an Undo button instead,
  // which puts the status back to "available" (UPDATE: PATCH /api/listings/:id).
  function handleMarkSold(listing) {
    runAction(
      listing,
      markSold, // UPDATE: PATCH
      `Your ${listing.crop} listing is marked as sold.`,
      "Undo",
      () => runAction(listing, (id) => updateListing(id, { status: "available" }), `Your ${listing.crop} listing is available again.`)
    );
  }

  // Runs when the farmer presses "Delete" INSIDE the "Delete?" box. Deleting can't be undone.
  async function confirmDelete() {
    const listing = toDelete;
    await runAction(listing, deleteListing, `Your ${listing.crop} listing is deleted.`); // DELETE: DELETE /api/listings/:id
    setToDelete(null);
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>My Listings</h1>
          <p>The crops you are selling. Only you can change them.</p>
        </div>
        {formMode === null && (
          <button type="button" className="btn btn-primary" onClick={() => openForm("add")}>
            + Post a crop
          </button>
        )}
      </header>

      {formMode !== null && (
        <ListingForm
          key={formMode === "add" ? "add" : formMode.id}
          initialValues={formMode === "add" ? undefined : formMode}
          saveText={formMode === "add" ? "Post listing" : "Save changes"}
          // Locked = buyers have waiting or accepted orders on it, so crop, price and town can't change
          locked={formMode !== "add" && formMode.pendingOrders + formMode.acceptedOrders > 0}
          onSave={handleSave}
          onCancel={() => setFormMode(null)}
        />
      )}

      {loading && <Loading text="Loading your listings..." />}
      {error && <ErrorMessage message={error} onRetry={loadListings} />}

      {!loading && !error && listings.length === 0 && formMode === null && (
        <div className="empty">
          <p>You haven't posted any crops yet. Post your first crop so buyers can find it.</p>
          <button type="button" className="btn btn-primary" onClick={() => openForm("add")}>
            + Post a crop
          </button>
        </div>
      )}

      {!loading && !error && listings.length > 0 && (
        // One ROW per listing (a farmer manages a list, so rows are easier to scan than cards).
        // On a laptop the row is: photo + crop | price | stock | town | buttons.
        // On a phone App.css stacks the parts on top of each other.
        <ul className="manage-list">
          {listings.map((listing) => {
            const busy = busyId === listing.id;
            const sold = listing.status === "sold";
            // The server tells us how many orders are still open on this listing (GET /api/listings/mine)
            const openOrders = listing.pendingOrders + listing.acceptedOrders;
            return (
              <li key={listing.id} className={sold ? "manage-row sold" : "manage-row"}>
                <div className="manage-item">
                  {photos[listing.crop] ? (
                    <img className="manage-thumb" src={photos[listing.crop]} alt="" />
                  ) : (
                    <span className="manage-thumb" aria-hidden="true">
                      {listing.crop[0]}
                    </span>
                  )}
                  <div>
                    <h3>
                      <Link to={cropLink(listing.crop)}>{listing.crop}</Link>
                      {listing.demo && <span className="demo-badge">Demo</span>}
                    </h3>
                    {/* The status in words, so it doesn't rely on color alone */}
                    <span className={sold ? "status status-sold" : "status status-available"}>
                      {sold && listing.quantityKg === 0 ? "Sold out" : sold ? "Sold" : "Available"}
                    </span>
                  </div>
                </div>

                {/* Each value has a small label, so the row reads like a table */}
                <dl className="manage-facts">
                  <div>
                    <dt>Price</dt>
                    <dd className="manage-price">₱{formatPeso(listing.pricePerKg)}/kg</dd>
                  </div>
                  <div>
                    <dt>In stock</dt>
                    <dd>{Number(listing.quantityKg).toLocaleString("en-PH")} kg</dd>
                  </div>
                  <div>
                    <dt>Town</dt>
                    <dd>{listing.town}</dd>
                  </div>
                  <div>
                    <dt>Harvest</dt>
                    <dd>{listing.harvestDate ? formatDay(listing.harvestDate) : "—"}</dd>
                  </div>
                </dl>

                <div className="manage-actions">
                  <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => openForm(listing)}>
                    Edit
                  </button>
                  {listing.status === "available" && (
                    <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => handleMarkSold(listing)}>
                      Mark as sold
                    </button>
                  )}
                  {/* The server also says no (409), but we turn the button off so the farmer sees why first */}
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    disabled={busy || openOrders > 0}
                    title={openOrders > 0 ? "This listing has open orders, so it can't be deleted yet." : undefined}
                    onClick={() => setToDelete(listing)}
                    aria-label={`Delete the ${listing.crop} listing`}
                  >
                    Delete
                  </button>
                </div>

                {openOrders > 0 && (
                  <p className="lock-note">
                    {listing.pendingOrders > 0 && `${listing.pendingOrders} order${listing.pendingOrders === 1 ? "" : "s"} waiting. `}
                    {listing.acceptedOrders > 0 && `${listing.acceptedOrders} accepted. `}
                    The crop, price and town are locked, and it can't be deleted until the orders are finished.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* The "Are you sure?" box for Delete. It only opens when toDelete is a listing. */}
      <ConfirmDialog
        open={toDelete !== null}
        title={toDelete ? `Delete your ${toDelete.crop} listing?` : ""}
        message={
          <p>
            Buyers won't see it in the Marketplace anymore, and <strong>this can't be undone</strong>. If you only
            ran out of stock, use <strong>Mark as sold</strong> instead, so you can sell it again later.
          </p>
        }
        confirmText="Delete listing"
        danger
        busy={toDelete !== null && busyId === toDelete.id}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </section>
  );
}

export default MyListings;

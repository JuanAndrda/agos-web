// MyListings.js: a farmer's own listings, with all four CRUD actions:
// Create (Post a crop), Read (the list), Update (Edit, or Mark as sold) and Delete.
// Delete first asks "Are you sure?" in a ConfirmDialog. After every action a pop-up message (toast)
// says what happened, and "Mark as sold" has an Undo button in case it was a wrong click.
// Dec 2: a SOLD listing has a "Restock" button: the farmer enters the kilos they have now and the
// listing goes back on the Marketplace. The page also updates by itself (real-time) when a buyer
// orders, or when the farmer changes a listing in another tab (listenForChanges, liveService.js).
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  getMyListings,
  addListing,
  updateListing,
  markSold,
  deleteListing,
} from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { Link } from "react-router-dom";
import { formatPeso, hasOwnTitle } from "../constants";
import ListingForm from "../components/ListingForm";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";
import { listenForChanges } from "../services/liveService";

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

// user and notify are props from App.js. notify shows the pop-up message (Toast.js).
function MyListings({ user, notify }) {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formMode, setFormMode] = useState(null); // null (no form), "add", or the listing being edited
  const [restocking, setRestocking] = useState(false); // true = the form is in Restock mode
  const [busyId, setBusyId] = useState(null); // the listing that is being changed right now
  const [toDelete, setToDelete] = useState(null); // the listing in the "Delete?" box, or null
  const [cantDelete, setCantDelete] = useState(null); // the listing in the "Can't delete yet" box, or null
  const [photos, setPhotos] = useState({}); // like { Tomato: "https://upload.wikimedia.org/..." }
  // Dec 3: /my-listings?newCrop=Tomato (from "Post Tomato first" on the Demand page) opens the
  // "Post a crop" form with Tomato already chosen. We remove ?newCrop= right away, so a reload
  // or the Back button doesn't open the form again.
  const [searchParams, setSearchParams] = useSearchParams();
  const [startCrop, setStartCrop] = useState("");
  // Dec 3 (Juan's ask): two tabs. "active" = for sale now, "sold" = sold out (0 kg left) or marked
  // as sold. A listing moves to Sold Out BY ITSELF when its stock reaches 0 kg: the server sets its
  // status to "sold" (orders.js, messages.js) and this page reloads in real time.
  const [tab, setTab] = useState("active");
  useEffect(() => {
    const crop = searchParams.get("newCrop");
    if (crop) {
      setStartCrop(crop);
      setFormMode("add");
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The name in the browser tab
  useEffect(() => {
    document.title = "My Listings · AgosUgnayan";
  }, []);

  // READ: GET /api/listings/mine. A plain async function with try / catch / finally.
  // quiet = true for the real-time reloads: the list stays on screen (no "Loading..." flash).
  async function loadListings(quiet = false) {
    if (!quiet) setLoading(true);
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

  // REAL-TIME: listen to MY signal ("user_" + my uid). It changes when a buyer orders one of my
  // crops, or when I change a listing in another tab. Then we load the list again, quietly.
  // The "return" stops listening when the page closes, so there is only ever ONE listener.
  useEffect(() => {
    const stopListening = listenForChanges("user_" + user.uid, () => loadListings(true));
    return stopListening;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid]);

  // mode: "add" for a new listing, or the listing to edit. restock = true for "Restock".
  function openForm(mode, restock = false) {
    if (mode !== "add" && mode !== null) {
      mode = {
        ...mode,
        // Listings posted before Dec 2 have no title: start with the crop name, the farmer can change it
        title: mode.title || mode.crop,
        // Restock starts with an EMPTY kilos box, so the farmer types the kilos they have now
        quantityKg: restock ? "" : mode.quantityKg,
      };
    }
    setRestocking(restock);
    setFormMode(mode);
  }

  // Called by ListingForm after its checks pass. If this throws, the form shows the error.
  async function handleSave(form) {
    try {
      if (formMode === "add") {
        await addListing(form); // CREATE: POST /api/listings
        notify(`Your ${form.crop} listing is posted. Buyers can see it in the Marketplace now.`);
      } else if (restocking) {
        await updateListing(formMode.id, form); // UPDATE: PATCH with the new kilos and status "available"
        notify(`Your ${form.crop} listing is back on the Marketplace with ${form.quantityKg} kg.`);
      } else {
        await updateListing(formMode.id, form); // UPDATE: PATCH /api/listings/:id
        notify(`Your ${form.crop} listing is updated.`);
      }
    } catch (err) {
      console.error(err);
      throw err; // ListingForm catches it and shows the message, like "Only farmers can do this." (403)
    }
    // A new or restocked listing is for sale, so show the Active tab (an edit keeps the tab)
    if (formMode === "add" || restocking) setTab("active");
    setFormMode(null);
    setStartCrop("");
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
      // Undo sends the same kilos back with the status, because the server only puts a sold
      // listing back on sale together with its stock (see "RESTOCK" in server/listings.js)
      () =>
        runAction(
          listing,
          (id) => updateListing(id, { status: "available", quantityKg: listing.quantityKg }),
          `Your ${listing.crop} listing is available again.`
        )
    );
  }

  // Runs when the farmer presses "Delete" INSIDE the "Delete?" box. Deleting can't be undone.
  async function confirmDelete() {
    const listing = toDelete;
    await runAction(listing, deleteListing, `Your ${listing.crop} listing is deleted.`); // DELETE: DELETE /api/listings/:id
    setToDelete(null);
  }

  // The listings of the open tab
  const activeCount = listings.filter((l) => l.status === "available").length;
  const shownListings = listings.filter((l) => (tab === "active" ? l.status === "available" : l.status !== "available"));

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>My Listings</h1>
          <p>The crops you are selling.</p>
        </div>
        {formMode === null && (
          <button type="button" className="btn btn-primary" onClick={() => openForm("add")}>
            + Post a crop
          </button>
        )}
      </header>

      {formMode !== null && (
        <ListingForm
          key={formMode === "add" ? "add" : formMode.id + (restocking ? "-restock" : "")}
          initialValues={formMode === "add" ? undefined : formMode}
          saveText={formMode === "add" ? "Post listing" : restocking ? "Put back on sale" : "Save changes"}
          restock={restocking}
          startCrop={formMode === "add" ? startCrop : ""}
          // Locked = buyers have waiting or accepted orders on it, so crop, price and town can't change
          locked={formMode !== "add" && formMode.pendingOrders + formMode.acceptedOrders > 0}
          onSave={handleSave}
          onCancel={() => {
            setFormMode(null);
            setStartCrop(""); // the next "+ Post a crop" starts empty
          }}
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

      {/* The two tabs, with how many listings each one has */}
      {!loading && !error && listings.length > 0 && (
        <div className="tabs" role="tablist" aria-label="My listings">
          <button type="button" role="tab" aria-selected={tab === "active"} className={tab === "active" ? "tab active" : "tab"} onClick={() => setTab("active")}>
            Active <span className="tab-total">{activeCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "sold"} className={tab === "sold" ? "tab active" : "tab"} onClick={() => setTab("sold")}>
            Sold Out <span className="tab-total">{listings.length - activeCount}</span>
          </button>
        </div>
      )}

      {!loading && !error && listings.length > 0 && shownListings.length === 0 && (
        <div className="empty">
          <p>{tab === "active" ? "Nothing is for sale right now. Restock a listing from the Sold Out tab, or post a new crop." : "No sold out listings yet. When a listing reaches 0 kg, it moves here."}</p>
        </div>
      )}

      {!loading && !error && shownListings.length > 0 && (
        // One ROW per listing (a farmer manages a list, so rows are easier to scan than cards).
        // On a laptop the row is: photo + crop | price | stock | town | buttons.
        // On a phone App.css stacks the parts on top of each other.
        <ul className="manage-list">
          {shownListings.map((listing) => {
            const busy = busyId === listing.id;
            const sold = listing.status === "sold";
            // The server tells us how many orders are still open on this listing (GET /api/listings/mine)
            const openOrders = listing.pendingOrders + listing.acceptedOrders;
            return (
              <li key={listing.id} className={sold ? "manage-row sold" : "manage-row"}>
                <div className="manage-item">
                  {/* Dec 3 night (Juan): the photo and the name open the listing's own page, the same
                      page buyers see from the Marketplace (/listings/<id>) */}
                  <Link to={`/listings/${listing.id}`} className="manage-thumb-link" aria-hidden="true" tabIndex={-1}>
                    {/* The farmer's own photo first, else the crop's Wikipedia photo, else a letter */}
                    {listing.photoUrl || photos[listing.crop] ? (
                      <img className="manage-thumb" src={listing.thumbUrl || listing.photoUrl || photos[listing.crop]} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="manage-thumb">{listing.crop[0]}</span>
                    )}
                  </Link>
                  <div className="manage-name">
                    {/* The title (or the crop, for listings from before titles), then the crop */}
                    <h3>
                      <Link to={`/listings/${listing.id}`} className="manage-title-link">
                        {hasOwnTitle(listing) ? listing.title : listing.crop}
                      </Link>
                      {listing.demo && <span className="demo-badge">Demo</span>}
                    </h3>
                    {hasOwnTitle(listing) && <span className="manage-crop">{listing.crop}</span>}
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
                  {listing.status === "available" ? (
                    <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => handleMarkSold(listing)}>
                      Mark as sold
                    </button>
                  ) : (
                    // A sold listing can go back on sale: the farmer enters the kilos they have now
                    <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => openForm(listing, true)}>
                      Restock
                    </button>
                  )}
                  {/* The server also says no (409), but we turn the button off so the farmer sees why first */}
                  <button
                    type="button"
                    className="btn btn-danger btn-small"
                    disabled={busy}
                    // With open orders we show WHY it can't be deleted; the server also says no (409)
                    onClick={() => (openOrders > 0 ? setCantDelete(listing) : setToDelete(listing))}
                    aria-label={`Delete the ${listing.crop} listing`}
                  >
                    Delete
                  </button>
                </div>

              </li>
            );
          })}
        </ul>
      )}

      {/* The "Can't delete yet" box: only shows when the farmer tries to delete a listing that
          still has waiting or accepted orders. The numbers come from GET /api/listings/mine. */}
      <ConfirmDialog
        open={cantDelete !== null}
        title={cantDelete ? `You can't delete your ${cantDelete.crop} listing yet` : ""}
        message={cantDelete && <OpenOrdersNote listing={cantDelete} />}
        cancelText="OK"
        danger
        onCancel={() => setCantDelete(null)}
      />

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

// The words for the "Can't delete yet" box, with the right number of orders
function OpenOrdersNote({ listing }) {
  const accepted = listing.acceptedOrders;
  const waiting = listing.pendingOrders;
  return (
    <>
      {accepted > 0 && (
        <p>
          You have {accepted} accepted order{accepted === 1 ? "" : "s"} for this crop listing. This cannot be deleted
          until the order{accepted === 1 ? " is" : "s are"} complete.
        </p>
      )}
      {waiting > 0 && (
        <p>
          You have {waiting} order{waiting === 1 ? "" : "s"} waiting for this crop listing. This cannot be deleted until
          the order{waiting === 1 ? " is" : "s are"} finished.
        </p>
      )}
    </>
  );
}

export default MyListings;

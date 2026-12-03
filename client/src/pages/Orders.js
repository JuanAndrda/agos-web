// Orders.js: the order requests. What you see depends on your role:
// - a buyer sees "My orders" (what I asked to buy, with Cancel)
// - a farmer sees "Orders received" (requests for their crops, with Accept and Decline)
// Each button sends PATCH /api/orders/:id with the new status. Decline and Cancel put the kilos
// back on the listing (the server does it in server/orders.js).
// Since Nov 20 the orders come ONE PAGE at a time from the server (GET /api/orders/...?page=2&limit=6),
// with status buttons (All, Waiting, Accepted, ...) and the page buttons from Pagination.js.
// Since Dec 2:
// - Accept, Decline, Cancel and Mark as completed first ask "Are you sure?" (ConfirmDialog),
//   because none of them can be undone.
// - Orders are NEVER deleted (they are the record of a sale). Instead, a finished order
//   (declined, cancelled or completed) can be HIDDEN from your own list, one at a time or all at
//   once with "Clear finished orders". "Show hidden orders" lists them again, with "Unhide".
// Later on Dec 2 (order flow):
// - Contact details are private until the farmer ACCEPTS: the buyer gets the farmer's number,
//   and the farmer gets the buyer's email, only on accepted (and completed) orders.
// - To accept, the farmer writes the PICKUP details (where and when) and the PAYMENT details
//   (how to pay). Both people see them on the order.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  setOrderKilos,
  getMyOrders,
  getReceivedOrders,
  setOrderStatus,
  setOrderHidden,
  hideFinishedOrders,
} from "../services/ordersService";
import { formatPeso, kilosProblem } from "../constants";
import PickupPaymentFields, { startPickupPayment, pickupPaymentProblem } from "../components/PickupPaymentFields";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import Pagination from "../components/Pagination";
import ConfirmDialog from "../components/ConfirmDialog";
import { listenForChanges } from "../services/liveService";
import { getCropPhotos } from "../services/wikipediaService";
import CropThumb from "../components/CropThumb";

// The words we show for each status
const STATUS_TEXT = {
  pending: "Pending",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
};

// Dec 3 (Juan's order): the tabs above the list. There is no "All" tab anymore, and Declined and
// Cancelled share ONE tab, because both mean "this order didn't happen".
// "statuses" is what we ask the server for: ?status=declined,cancelled
const STATUS_TABS = [
  { key: "pending", label: "Pending", statuses: ["pending"] },
  { key: "accepted", label: "Accepted", statuses: ["accepted"] },
  { key: "completed", label: "Completed", statuses: ["completed"] },
  { key: "ended", label: "Declined / Cancelled", statuses: ["declined", "cancelled"] },
];

// Finished orders can't change anymore, so they are the only ones you can hide
const FINISHED = ["declined", "cancelled", "completed"];

// "2026-11-17T12:30:00.000Z" -> "Nov 17, 2026"
function formatDay(text) {
  return text ? new Date(text).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "";
}

// One order as a row. Dec 2 redesign: on a laptop the row has 5 columns, like a table:
//   ORDER (crop, kilos x price, date) | BUYER or FARMER (name, contact) | TOTAL | STATUS | buttons
// "partyLabel" is "Buyer" (the farmer's view) or "Farmer" (the buyer's view), and "who" is that
// person's name and contact. On a phone App.css stacks the columns, and the small labels show.
// Dec 3: a small crop picture on the left of each order (CropThumb.js): the farmer's own photo
// of the listing, else the crop's Wikipedia photo ("cropPhoto"), else the crop's first letter.
// Dec 3 (Juan's ask): the order buttons are ICONS. Each one has:
//   - aria-label: the full meaning, read out by screen readers (like "Accept Ana's Tomato order")
//   - data-tip: a short name that pops up when you hover over the icon or reach it with the Tab key
//     (the CSS in App.css, ".icon-action::after", shows it)
// With "to" it is a link (Message); without it, a button.
const ICONS = {
  accept: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  decline: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  complete: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.8 2.8L16.5 9.5" />
    </>
  ),
  cancel: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.7 5.7l12.6 12.6" />
    </>
  ),
  kilos: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  message: <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 20 12z" />,
  hide: <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A9.5 9.5 0 0 1 12 5c6 0 9.5 7 9.5 7a16 16 0 0 1-2.6 3.5M6.2 6.2C3.8 7.9 2.5 12 2.5 12s3.5 7 9.5 7a9.4 9.4 0 0 0 4.9-1.3" />,
  unhide: (
    <>
      <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

function ActionIcon({ icon, tip, label, variant = "", to, onClick, disabled }) {
  const className = variant ? `icon-action icon-${variant}` : "icon-action";
  const picture = (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {ICONS[icon]}
    </svg>
  );
  if (to) {
    return (
      <Link to={to} className={className} aria-label={label || tip} data-tip={tip}>
        {picture}
      </Link>
    );
  }
  return (
    <button type="button" className={className} aria-label={label || tip} data-tip={tip} disabled={disabled} onClick={onClick}>
      {picture}
    </button>
  );
}

function OrderRow({ order, partyLabel, who, cropPhoto, children }) {
  return (
    <li className="order-row">
      <div className="order-item">
        <CropThumb crop={order.crop} src={order.thumbUrl} fallback={cropPhoto} size={48} />
        <div className="order-item-text">
        <span className="order-crop">
          {order.crop}
          {/* The farmer's listing title, for orders sent after Dec 2 */}
          {order.title && order.title !== order.crop && <span className="order-title"> · {order.title}</span>}
          {/* Test data (server/demo/seed.js), not a real order */}
          {order.demo && <span className="demo-badge">Demo</span>}
        </span>
        <span className="order-sub">
          {order.quantityKg} kg × ₱{formatPeso(order.pricePerKg)} · {formatDay(order.createdAt)}
        </span>
        </div>
      </div>
      <div className="order-party">
        <span className="cell-label">{partyLabel}</span>
        {who}
      </div>
      <div className="order-total">
        <span className="cell-label">Total</span>₱{formatPeso(order.total)}
      </div>
      <div className="order-state">
        {/* The status in words, so it doesn't rely on color alone */}
        <span className={`order-status order-${order.status}`}>{STATUS_TEXT[order.status]}</span>
      </div>
      <div className="order-actions">{children}</div>
      {/* Dec 3: why it was declined or cancelled, who did it, and what happened to the kilos */}
      {(order.status === "declined" || order.status === "cancelled") && order.changedBy && (
        <p className="order-reason">
          {order.status === "declined" ? "Declined by the farmer" : `Cancelled by the ${order.changedBy}`}
          {order.statusReason ? `: "${order.statusReason}"` : "."}
          {order.stockReturned === false && " The kilos were not put back on the listing."}
        </p>
      )}
      {/* After the farmer accepts: the pickup and payment details, for both people */}
      {(order.status === "accepted" || order.status === "completed") && order.pickupDetails && (
        <dl className="order-details">
          {/* Dec 3: the chosen place, the notes and the payment method. Older orders only have
              the two lines of text (pickupDetails, paymentDetails). */}
          <div>
            <dt>Pickup location</dt>
            <dd>{order.pickupLocation || order.pickupDetails}</dd>
          </div>
          <div>
            <dt>Payment method</dt>
            <dd>{order.paymentMethod || order.paymentDetails}</dd>
          </div>
          {order.pickupNotes && (
            <div className="order-details-wide">
              <dt>Pickup notes</dt>
              <dd>{order.pickupNotes}</dd>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}

// user and notify are props from App.js
function Orders({ user, notify }) {
  const isFarmer = user.role === "farmer";
  const [orders, setOrders] = useState([]); // only the orders on THIS page
  // The page, the status filter, and the numbers the server sends back
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(6); // orders per page: 6, 12 or 24
  const [status, setStatus] = useState("pending"); // the open tab (STATUS_TABS): pending first
  const [total, setTotal] = useState(0); // orders with this status, on all pages
  const [totalPages, setTotalPages] = useState(1);
  const [totalAll, setTotalAll] = useState(0); // all my orders, any status
  const [counts, setCounts] = useState({}); // like { pending: 3, accepted: 1 }
  const [showHidden, setShowHidden] = useState(false); // true = we are looking at the hidden orders
  const [hiddenCount, setHiddenCount] = useState(0); // how many orders I hid
  const [finishedCount, setFinishedCount] = useState(0); // finished orders still on my list
  // The page and page size of the orders ON SCREEN (from the server's answer), see Marketplace.js
  const [shownPage, setShownPage] = useState(1);
  const [shownLimit, setShownLimit] = useState(6);
  const [reloadCount, setReloadCount] = useState(0); // +1 = load this page again
  const [loading, setLoading] = useState(true); // waiting for the server right now
  const [loadedOnce, setLoadedOnce] = useState(false); // the first page has arrived
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null); // the order that is being changed right now
  // The "Are you sure?" box: null when closed. Else { title, message, confirmText, danger, run }
  // where run is the function that does the action after the person confirms.
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  // The "Accept order" box: the order being accepted (or null), and the two text boxes in it
  const [acceptOrder, setAcceptOrder] = useState(null);
  const [pickupPayment, setPickupPayment] = useState(startPickupPayment("")); // Dec 3: chosen from lists
  const [acceptError, setAcceptError] = useState("");
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [cropPhotos, setCropPhotos] = useState({}); // small Wikipedia photos, like { Tomato: "https://..." }
  // Dec 3: the box for Decline and Cancel, with a reason. null when closed. Else
  // { order, status, required, title, text, confirmText, stockChoice, successText }
  const [reasonBox, setReasonBox] = useState(null);
  const [reason, setReason] = useState("");
  const [returnStock, setReturnStock] = useState(true); // the farmer's choice when cancelling an accepted order
  const [reasonError, setReasonError] = useState("");
  const [reasonBusy, setReasonBusy] = useState(false);
  // Dec 3: the "Change kilos" box for a waiting order (buyers). null when closed.
  const [kilosOrder, setKilosOrder] = useState(null);
  const [kilos, setKilos] = useState("");
  const [kilosError, setKilosError] = useState("");
  const [kilosBusy, setKilosBusy] = useState(false);

  useEffect(() => {
    document.title = "Orders · AgosUgnayan";
  }, []);

  // READ: GET one page of orders. It runs when the page opens, and again when the page, the
  // page size, the status filter or reloadCount changes (the list in [ ] at the end).
  // "stale" makes sure an old, slow answer never replaces a newer one.
  useEffect(() => {
    let stale = false;
    async function loadOrders() {
      setLoading(true);
      setError("");
      try {
        // The tab's statuses, like "declined,cancelled" for the Declined / Cancelled tab
        const tab = STATUS_TABS.find((t) => t.key === status) || STATUS_TABS[0];
        const options = { page: page, limit: limit, status: tab.statuses.join(","), hidden: showHidden ? "true" : "" };
        const data = isFarmer
          ? await getReceivedOrders(options) // READ: GET /api/orders/received?page=...
          : await getMyOrders(options); // READ: GET /api/orders/mine?page=...
        if (stale) return;
        setOrders(data.orders);
        setTotal(data.total);
        setTotalPages(data.totalPages);
        setTotalAll(data.totalAll);
        setCounts(data.counts);
        setHiddenCount(data.hiddenCount || 0);
        setFinishedCount(data.finishedCount || 0);
        setShownPage(data.page);
        setShownLimit(data.limit);
        setLoadedOnce(true);
        if (data.page !== page) setPage(data.page); // the page we asked for no longer exists
      } catch (err) {
        console.error(err);
        if (!stale) setError(err.message);
      } finally {
        if (!stale) setLoading(false);
      }
    }
    loadOrders();
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, status, showHidden, reloadCount]);

  // The small crop photos for the orders on this page (250 px wide, remembered by
  // wikipediaService.js). Only for crops whose order has no photo of the farmer's own.
  const cropsWithoutPhoto = [...new Set(orders.filter((o) => !o.thumbUrl).map((o) => o.crop))].join(",");
  useEffect(() => {
    if (cropsWithoutPhoto) getCropPhotos(cropsWithoutPhoto.split(","), 250).then(setCropPhotos);
  }, [cropsWithoutPhoto]);

  // REAL-TIME (Dec 2): listen to MY signal ("user_" + my uid). It changes when the other person
  // changes one of my orders (a buyer orders or cancels, a farmer accepts...), or when I change
  // one in another tab. Then we load this page of orders again. "return" stops listening when
  // the page closes, so there is only ever ONE listener.
  useEffect(() => {
    const stopListening = listenForChanges("user_" + user.uid, () => setReloadCount((n) => n + 1));
    return stopListening;
  }, [user.uid]);

  function changeStatusFilter(value) {
    setStatus(value);
    setPage(1); // a new filter starts on page 1
  }

  function goToPage(n) {
    setPage(n);
    document.getElementById("order-results").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Switch between my list and the hidden orders. Hidden orders are always finished, so that view
  // starts on Completed; my list starts on Pending.
  function toggleHidden() {
    setShowHidden(!showHidden);
    setStatus(showHidden ? "pending" : "completed");
    setPage(1);
  }

  function changeLimit(n) {
    setLimit(n);
    setPage(1);
  }

  // Accept, Decline, Cancel or Complete one order: UPDATE with PATCH /api/orders/:id
  // Gives back true when it worked. "details" is only for Accept: the pickup and payment text.
  async function changeStatus(order, status, successText, details) {
    setBusyId(order.id);
    try {
      await setOrderStatus(order.id, status, details);
      notify(successText);
      setReloadCount((n) => n + 1); // load this page again, so the change and the counts show
      return true;
    } catch (err) {
      console.error(err);
      notify(err.message, "error"); // like "This order is already accepted, so it can't be cancelled."
      return false;
    } finally {
      setBusyId(null);
    }
  }

  // Hide one finished order from my list, or show it again (PATCH /api/orders/:id/hidden).
  // Hiding is easy to undo, so it doesn't ask first: the message has an Undo button instead.
  async function changeHidden(order, hidden) {
    setBusyId(order.id);
    try {
      await setOrderHidden(order.id, hidden);
      setReloadCount((n) => n + 1);
      if (hidden) {
        notify(`The ${order.crop} order is hidden from your list.`, "success", "Undo", () => changeHidden(order, false));
      } else {
        notify(`The ${order.crop} order is back on your list.`);
      }
    } catch (err) {
      console.error(err);
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  // "Clear finished orders": hides every declined, cancelled and completed order at once
  async function clearFinished() {
    try {
      const result = await hideFinishedOrders(); // POST /api/orders/hide-finished
      notify(`${result.hidden} finished order${result.hidden === 1 ? " is" : "s are"} hidden. Open "Show hidden orders" to see them again.`);
      setStatus("pending");
      setPage(1);
      setReloadCount((n) => n + 1);
    } catch (err) {
      console.error(err);
      notify(err.message, "error");
    }
  }

  // Opens the "Are you sure?" box. "run" is the action to do if the person says yes.
  function ask(title, message, confirmText, danger, run) {
    setConfirm({ title: title, message: message, confirmText: confirmText, danger: danger, run: run });
  }

  // The person pressed the confirm button inside the box: do the action, then close the box
  async function handleConfirm() {
    setConfirmBusy(true);
    await confirm.run();
    setConfirmBusy(false);
    setConfirm(null);
  }

  // The 4 actions that change an order's status. Each one asks first, because none can be undone.
  // ACCEPT has its own box, because the farmer also writes the pickup and payment details
  function askAccept(order) {
    setAcceptOrder(order);
    setPickupPayment(startPickupPayment(order.town)); // the pickup places of the order's town
    setAcceptError("");
  }

  // The farmer pressed "Accept order" inside the box: check the two boxes, then send PATCH
  async function confirmAccept() {
    const problem = pickupPaymentProblem(pickupPayment);
    if (problem) {
      setAcceptError(problem);
      return;
    }
    setAcceptBusy(true);
    const order = acceptOrder;
    const worked = await changeStatus(
      order,
      "accepted",
      `You accepted ${order.buyerName}'s order. They can now see your number and the pickup details.`,
      { pickupLocation: pickupPayment.pickupLocation, pickupNotes: pickupPayment.pickupNotes.trim(), paymentMethod: pickupPayment.paymentMethod }
    );
    setAcceptBusy(false);
    if (worked) setAcceptOrder(null); // on an error the box stays open, with what was typed
  }

  // DECLINE, CANCEL (Dec 3): one box for both, with a reason. The reason is optional for a
  // waiting order and required for an accepted one, because the other person already planned
  // the pickup. The other person gets the reason in an automatic chat notice.
  function openReasonBox(box) {
    setReasonBox(box);
    setReason("");
    setReturnStock(true);
    setReasonError("");
  }

  function askDecline(order) {
    openReasonBox({
      order: order,
      status: "declined",
      required: false,
      title: `Decline ${order.buyerName}'s order?`,
      text: `The ${order.quantityKg} kg go back to your ${order.crop} listing so other buyers can order them. This can't be undone.`,
      confirmText: "Decline order",
      successText: `You declined the order. ${order.quantityKg} kg went back to your ${order.crop} listing.`,
    });
  }

  // The buyer cancels a waiting OR an accepted order
  function askCancel(order) {
    const accepted = order.status === "accepted";
    openReasonBox({
      order: order,
      status: "cancelled",
      required: accepted,
      title: `Cancel your ${order.crop} order?`,
      text: accepted
        ? `${order.farmerName} already accepted it and is expecting you. Tell them why. This can't be undone.`
        : `${order.farmerName} won't get your request for ${order.quantityKg} kg anymore. This can't be undone, but you can order again from the Marketplace.`,
      confirmText: "Cancel order",
      successText: `Your ${order.crop} order is cancelled. ${order.farmerName} was told in Messages.`,
    });
  }

  // The farmer cancels an ACCEPTED order, like when the buyer didn't come or the crop got damaged
  function askFarmerCancel(order) {
    openReasonBox({
      order: order,
      status: "cancelled",
      required: true,
      stockChoice: true,
      title: `Cancel ${order.buyerName}'s accepted order?`,
      text: `Tell ${order.buyerName} why, like "you didn't come for the pickup" or "the crop got damaged". This can't be undone.`,
      confirmText: "Cancel order",
      successText: `The order is cancelled. ${order.buyerName} was told in Messages.`,
    });
  }

  // "Cancel order" or "Decline order" pressed INSIDE the box: check the reason, then PATCH
  async function confirmReason() {
    const text = reason.trim();
    if (reasonBox.required && text.length < 5) {
      setReasonError("Write a short reason (at least 5 characters).");
      return;
    }
    setReasonBusy(true);
    const details = { reason: text };
    if (reasonBox.stockChoice) details.returnStock = returnStock;
    const worked = await changeStatus(reasonBox.order, reasonBox.status, reasonBox.successText, details);
    setReasonBusy(false);
    if (worked) setReasonBox(null);
  }

  // CHANGE KILOS (Dec 3): the buyer changes a waiting order instead of cancelling and ordering again
  function askKilos(order) {
    setKilosOrder(order);
    setKilos(String(order.quantityKg));
    setKilosError("");
  }

  async function confirmKilos() {
    const wanted = Number(kilos);
    const problem = kilosProblem(kilos); // Dec 3: decimals like 2.5 kg are OK
    if (problem) {
      setKilosError(problem);
      return;
    }
    if (wanted === kilosOrder.quantityKg) {
      setKilosOrder(null); // nothing changed
      return;
    }
    setKilosBusy(true);
    try {
      await setOrderKilos(kilosOrder.id, wanted); // PATCH /api/orders/:id/quantity
      notify(`Your ${kilosOrder.crop} order is now ${wanted} kg. ${kilosOrder.farmerName} was told in Messages.`);
      setKilosOrder(null);
      setReloadCount((n) => n + 1);
    } catch (err) {
      setKilosError(err.message); // like "The farmer only has 3 kg more."
    } finally {
      setKilosBusy(false);
    }
  }

  function askComplete(order) {
    ask(
      "Mark this order as completed?",
      <p>
        Only do this after {order.buyerName} picked up the {order.crop} and paid. <strong>This can't be undone.</strong>
      </p>,
      "Mark as completed",
      false,
      () => changeStatus(order, "completed", `The ${order.crop} order is completed. Thank you!`)
    );
  }

  function askClearFinished() {
    ask(
      "Clear finished orders?",
      <p>
        Your {finishedCount} declined, cancelled and completed order{finishedCount === 1 ? "" : "s"} will be hidden
        from this list. They are <strong>not deleted</strong>: you can see them again with "Show hidden orders".
      </p>,
      "Clear finished orders",
      false,
      clearFinished
    );
  }

  // The "Hide" or "Unhide" button, only for finished orders
  function hideButton(order) {
    if (!FINISHED.includes(order.status)) return null;
    return (
      <ActionIcon
        icon={showHidden ? "unhide" : "hide"}
        tip={showHidden ? "Show in my list again" : "Hide from my list"}
        label={`${showHidden ? "Unhide" : "Hide"} the ${order.crop} order`}
        disabled={busyId === order.id}
        onClick={() => changeHidden(order, !showHidden)}
      />
    );
  }

  // The status buttons: Pending (3), Accepted (2), Completed (5), Declined / Cancelled (1).
  // The numbers come from the server; the last one adds the declined and cancelled counts.
  const statusButtons =
    totalAll > 0 ? (
      <div className="category-chips" role="group" aria-label="Show orders by status">
        {STATUS_TABS.map((tab) => (
          <button key={tab.key} type="button" className="chip" aria-pressed={status === tab.key} onClick={() => changeStatusFilter(tab.key)}>
            {tab.label} <span>{tab.statuses.reduce((sum, s) => sum + (counts[s] || 0), 0)}</span>
          </button>
        ))}
      </div>
    ) : null;

  const pagination = (
    <Pagination
      id="orders"
      page={shownPage}
      totalPages={totalPages}
      total={total}
      limit={shownLimit}
      itemName="orders"
      onPageChange={goToPage}
      onLimitChange={changeLimit}
    />
  );

  return (
    <section>
      <header className="page-header">
        <div>
          <h1>Orders</h1>
          <p>
            {isFarmer
              ? "Order requests from buyers for your crops."
              : "Your order requests. The farmer accepts or declines each one."}
          </p>
        </div>
      </header>

      {/* Help: what each status means, in plain words (open it only if you need it) */}
      <details className="help-panel">
        <summary>How do orders work?</summary>
        <ol>
          <li>
            <strong>Pending</strong>: the buyer sent a request and is waiting for the farmer.{" "}
            {isFarmer ? "Accept or decline it." : "You can still cancel it."}
          </li>
          <li>
            <strong>Accepted</strong>: the farmer agreed and chose the pickup location and payment method. Now you both see
            each other's contact. It can still be cancelled, but only with a reason, which the other person sees.
          </li>
          <li>
            <strong>Completed</strong>: the buyer picked up and paid. The farmer marks this.
          </li>
          <li>
            <strong>Declined</strong> or <strong>Cancelled</strong>: the order stopped, and the kilos went back to the
            listing.
          </li>
        </ol>
        <p className="muted small">
          Orders are never deleted, because they are the record of a sale. You can hide finished orders to keep your
          list short.
        </p>
      </details>

      <div id="order-results" />
      {/* "Loading" only for the first page; after that the old page stays (dimmed) until the new one comes */}
      {loading && !loadedOnce && <Loading text="Loading orders..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount(reloadCount + 1)} />}

      {loadedOnce && !error && (
        <div className="card orders-card">
          <div className="orders-head">
            <h2>{showHidden ? "Hidden orders" : isFarmer ? "Orders received" : "My orders"}</h2>
            {/* The tools for the list: clear finished orders, and switch to the hidden ones and back */}
            <div className="orders-tools">
              {!showHidden && finishedCount > 0 && (
                <button type="button" className="btn btn-ghost" onClick={askClearFinished}>
                  Clear finished orders ({finishedCount})
                </button>
              )}
              {(showHidden || hiddenCount > 0) && (
                <button type="button" className="btn btn-ghost" onClick={toggleHidden}>
                  {showHidden ? "← Back to my orders" : `Show hidden orders (${hiddenCount})`}
                </button>
              )}
            </div>
          </div>
          {showHidden && (
            <p className="muted small">These orders are hidden from your list. Press Unhide to bring one back.</p>
          )}
          {statusButtons}

          {orders.length === 0 ? (
            <div className="empty empty-inline">
              {showHidden ? (
                <p>You have no hidden orders.</p>
              ) : totalAll > 0 ? (
                <p>No {(STATUS_TABS.find((t) => t.key === status) || STATUS_TABS[0]).label.toLowerCase()} orders.</p>
              ) : isFarmer ? (
                <p>No one has ordered your crops yet. Buyers find your crops in the Marketplace.</p>
              ) : (
                <>
                  <p>You haven't ordered anything yet.</p>
                  <Link to="/marketplace" className="btn btn-primary">
                    Browse the Marketplace
                  </Link>
                </>
              )}
            </div>
          ) : (
            <>
            {/* Column names above the rows (laptop only; on a phone each value has its own small label) */}
            <div className="order-head" aria-hidden="true">
              <span>Order</span>
              <span>{isFarmer ? "Buyer" : "Farmer"}</span>
              <span>Total</span>
              <span>Status</span>
              <span></span>
            </div>
            <ul className={loading ? "order-list results-loading" : "order-list"} aria-busy={loading}>
              {orders.map((order) =>
                isFarmer ? (
                  <OrderRow
                    key={order.id}
                    order={order}
                    cropPhoto={cropPhotos[order.crop]}
                    partyLabel="Buyer"
                    who={
                      <>
                        <strong>{order.buyerName}</strong>
                        {/* The server sends the email only after you accept (privacy) */}
                        {order.buyerEmail ? (
                          <a href={`mailto:${order.buyerEmail}`}>{order.buyerEmail}</a>
                        ) : (
                          order.status === "pending" && <span className="muted">Email shows after you accept</span>
                        )}
                      </>
                    }
                  >
                    {order.status === "pending" && (
                      <>
                        <ActionIcon icon="accept" variant="primary" tip="Accept" label={`Accept ${order.buyerName}'s ${order.crop} order`} disabled={busyId === order.id} onClick={() => askAccept(order)} />
                        <ActionIcon icon="decline" variant="danger" tip="Decline" label={`Decline ${order.buyerName}'s ${order.crop} order`} disabled={busyId === order.id} onClick={() => askDecline(order)} />
                      </>
                    )}
                    {/* An accepted order can't be declined anymore. When the buyer has picked up and paid,
                        the farmer marks it completed. If the deal falls through, "Cancel order" asks for a
                        reason and whether to put the kilos back on the listing. */}
                    {order.status === "accepted" && (
                      <>
                        <ActionIcon icon="complete" variant="primary" tip="Mark as completed" label={`Mark ${order.buyerName}'s ${order.crop} order as completed`} disabled={busyId === order.id} onClick={() => askComplete(order)} />
                        <ActionIcon icon="cancel" variant="danger" tip="Cancel order" label={`Cancel ${order.buyerName}'s ${order.crop} order`} disabled={busyId === order.id} onClick={() => askFarmerCancel(order)} />
                      </>
                    )}
                    <ActionIcon icon="message" tip={`Message ${order.buyerName}`} to={`/messages/${order.buyerId}`} />
                    {hideButton(order)}
                  </OrderRow>
                ) : (
                  <OrderRow
                    key={order.id}
                    order={order}
                    cropPhoto={cropPhotos[order.crop]}
                    partyLabel="Farmer"
                    who={
                      <>
                        <strong>{order.farmerName}</strong>
                        <span className="muted">{order.town}</span>
                        {/* The server sends the number only after the farmer accepts (privacy) */}
                        {order.farmerContact ? (
                          <a href={`tel:${order.farmerContact}`}>{order.farmerContact}</a>
                        ) : (
                          order.status === "pending" && <span className="muted">Number shows after the farmer accepts</span>
                        )}
                      </>
                    }
                  >
                    {order.status === "pending" && (
                      <ActionIcon icon="kilos" tip="Change kilos" label={`Change the kilos of your ${order.crop} order`} disabled={busyId === order.id} onClick={() => askKilos(order)} />
                    )}
                    {(order.status === "pending" || order.status === "accepted") && (
                      <ActionIcon icon="cancel" variant="danger" tip="Cancel order" label={`Cancel your ${order.crop} order`} disabled={busyId === order.id} onClick={() => askCancel(order)} />
                    )}
                    <ActionIcon icon="message" tip={`Message ${order.farmerName}`} to={`/messages/${order.farmerId}`} />
                    {hideButton(order)}
                  </OrderRow>
                )
              )}
            </ul>
            </>
          )}
          {totalAll > 0 && pagination}
        </div>
      )}

      {/* The "Accept order" box: an "Are you sure?" box with the pickup and payment boxes inside */}
      <ConfirmDialog
        open={acceptOrder !== null}
        title={acceptOrder ? `Accept ${acceptOrder.buyerName}'s order?` : ""}
        message={
          acceptOrder && (
            <div className="accept-form">
              <p>
                {acceptOrder.quantityKg} kg {acceptOrder.crop} for <strong>₱{formatPeso(acceptOrder.total)}</strong>. After you
                accept, the buyer sees your number and these details. After that you can only cancel it with a reason.
              </p>
              <PickupPaymentFields idPrefix="accept" town={acceptOrder.town} value={pickupPayment} onChange={setPickupPayment} />
              {acceptError && (
                <p className="form-error" role="alert">
                  {acceptError}
                </p>
              )}
            </div>
          )
        }
        confirmText="Accept order"
        cancelText="Go back"
        busy={acceptBusy}
        onConfirm={confirmAccept}
        onCancel={() => setAcceptOrder(null)}
      />

      {/* Dec 3: the Decline / Cancel box, with the reason (and the farmer's stock choice) */}
      <ConfirmDialog
        open={reasonBox !== null}
        title={reasonBox ? reasonBox.title : ""}
        message={
          reasonBox && (
            <div className="accept-form">
              <p>{reasonBox.text}</p>
              <div className="field">
                <label htmlFor="order-reason">Reason {reasonBox.required ? "" : "(optional)"}</label>
                <textarea
                  id="order-reason"
                  rows="2"
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={reasonBox.order.buyerId === user.uid ? "e.g. I found the crop nearer to me" : "e.g. Sold out at the market today"}
                />
              </div>
              {reasonBox.stockChoice && (
                <label className="check-row">
                  <input type="checkbox" checked={returnStock} onChange={(e) => setReturnStock(e.target.checked)} />
                  Put the {reasonBox.order.quantityKg} kg back on my {reasonBox.order.crop} listing (uncheck if the crop can't be sold anymore)
                </label>
              )}
              {reasonError && (
                <p className="form-error" role="alert">
                  {reasonError}
                </p>
              )}
            </div>
          )
        }
        confirmText={reasonBox ? reasonBox.confirmText : ""}
        cancelText="Go back"
        danger
        busy={reasonBusy}
        onConfirm={confirmReason}
        onCancel={() => setReasonBox(null)}
      />

      {/* Dec 3: the Change kilos box (buyers, waiting orders only) */}
      <ConfirmDialog
        open={kilosOrder !== null}
        title={kilosOrder ? `Change your ${kilosOrder.crop} order` : ""}
        message={
          kilosOrder && (
            <div className="accept-form">
              <p>
                Now {kilosOrder.quantityKg} kg × ₱{formatPeso(kilosOrder.pricePerKg)}. The farmer hasn't answered yet, so you
                can still change it.
              </p>
              <div className="field">
                <label htmlFor="order-kilos">Kilos</label>
                <input id="order-kilos" type="number" inputMode="decimal" min="0" step="0.01" value={kilos} onChange={(e) => setKilos(e.target.value)} />
              </div>
              <p className="offer-total">
                New total: <strong>₱{formatPeso(Number(kilos) > 0 ? Math.round(Number(kilos) * kilosOrder.pricePerKg * 100) / 100 : 0)}</strong>
              </p>
              {kilosError && (
                <p className="form-error" role="alert">
                  {kilosError}
                </p>
              )}
            </div>
          )
        }
        confirmText="Save kilos"
        cancelText="Go back"
        busy={kilosBusy}
        onConfirm={confirmKilos}
        onCancel={() => setKilosOrder(null)}
      />

      {/* One "Are you sure?" box for every order action. It opens when "confirm" is set by ask(). */}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? confirm.title : ""}
        message={confirm ? confirm.message : ""}
        confirmText={confirm ? confirm.confirmText : ""}
        cancelText="Go back"
        danger={confirm ? confirm.danger : false}
        busy={confirmBusy}
        onConfirm={handleConfirm}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}

export default Orders;

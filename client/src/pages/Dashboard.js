// Dashboard.js: the first page after logging in, at "/" (added Dec 3).
// Visitors who are NOT logged in still see the landing page (Home.js); App.js decides which.
// It is DIFFERENT for each role, because a farmer and a buyer come to do different things:
//   farmer: how many listings and kilos they have, orders (and which ones wait for an answer),
//           sales, followers, and what buyers are asking for (crop demand)
//   buyer:  their orders and spending, new crops from the farmers they follow, and their requests
// All numbers come from REAL data: ONE request, GET /api/dashboard (server/dashboard.js), which
// counts everything on the server. Real-time: the page reloads when an order, listing, request
// or message changes (live signals, see liveService.js).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getDashboard } from "../services/dashboardService";
import { listenForChanges } from "../services/liveService";
import { formatPeso, hasOwnTitle } from "../constants";
import Loading from "../components/Loading";
import CropThumb from "../components/CropThumb";
import { getCropPhotos } from "../services/wikipediaService";
import ErrorMessage from "../components/ErrorMessage";

const STATUS_TEXT = {
  pending: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
};

// "Good morning" before 12 noon, "Good afternoon" before 6 PM, else "Good evening"
function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

// "2026-12-03T05:30:00.000Z" -> "Dec 3"
function shortDay(text) {
  return text ? new Date(text).toLocaleDateString("en-PH", { month: "short", day: "numeric" }) : "";
}

// One number box. "to" makes the whole box a link to the page with the details.
// "alert" colors it gold when something needs attention (like orders waiting for an answer).
function Stat({ label, value, note, to, alert }) {
  const inside = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <span className="stat-note">{note}</span>}
    </>
  );
  const className = alert ? "stat stat-alert" : "stat";
  return to ? (
    <Link to={to} className={className}>
      {inside}
    </Link>
  ) : (
    <div className={className}>{inside}</div>
  );
}

// A white panel with a heading, a "See all" link, and its content
function Panel({ title, link, linkText = "See all", children }) {
  return (
    <section className="dash-panel card">
      <div className="section-head">
        <h2>{title}</h2>
        {link && <Link to={link}>{linkText} →</Link>}
      </div>
      {children}
    </section>
  );
}

// A short order line: crop picture, crop, kilos, total, status.
// "photos" = the small Wikipedia crop photos, for orders without the farmer's own photo.
function OrderLine({ order, who, photos }) {
  return (
    <li className="dash-row">
      <div className="dash-row-crop">
        <CropThumb crop={order.crop} src={order.thumbUrl} fallback={photos[order.crop]} size={40} />
        <div>
        <span className="dash-row-title">
          {order.quantityKg} kg {order.crop}
        </span>
        <span className="muted small">
          {who} · {shortDay(order.createdAt)}
        </span>
        </div>
      </div>
      <div className="dash-row-end">
        <strong>₱{formatPeso(order.total)}</strong>
        <span className={`order-status order-${order.status}`}>{STATUS_TEXT[order.status]}</span>
      </div>
    </li>
  );
}

// A buyer request line, for the farmer's demand panel and the buyer's own requests
function RequestLine({ request, showBuyer }) {
  return (
    <li className="dash-row">
      <div>
        <span className="dash-row-title">
          {request.quantityKg} kg {request.crop}
        </span>
        <span className="muted small">
          {showBuyer ? `${request.buyerName} · ` : ""}
          {request.town}
          {request.neededBy ? ` · by ${shortDay(request.neededBy)}` : ""}
        </span>
      </div>
      <div className="dash-row-end">
        {request.maxPricePerKg ? <strong>up to ₱{formatPeso(request.maxPricePerKg)}/kg</strong> : <span className="muted small">Any price</span>}
      </div>
    </li>
  );
}

function FarmerDashboard({ data, photos }) {
  const s = data.stats;
  return (
    <>
      <div className="stat-grid">
        <Stat label="Active listings" value={s.activeListings} note={`${s.soldOutListings} sold out`} to="/my-listings" />
        <Stat label="Stock for sale" value={`${s.stockKg.toLocaleString("en-PH")} kg`} to="/my-listings" />
        <Stat label="Total orders" value={s.totalOrders} note={`${s.completedOrders} completed`} to="/orders" />
        <Stat label="Waiting for you" value={s.pendingOrders} note="orders to accept or decline" to="/orders" alert={s.pendingOrders > 0} />
        <Stat label="Sales" value={`₱${formatPeso(s.sales)}`} note="accepted + completed" />
        <Stat label="Buyer requests" value={s.openRequestsForMyCrops} note="for crops you sell" to="/demand" alert={s.openRequestsForMyCrops > 0} />
      </div>

      <div className="dash-grid">
        <Panel title="Orders waiting for your answer" link="/orders">
          {data.pendingOrders.length === 0 ? (
            <p className="empty empty-inline">No orders are waiting. New ones show here right away.</p>
          ) : (
            <ul className="dash-list">
              {data.pendingOrders.map((o) => (
                <OrderLine key={o.id} order={o} who={o.buyerName} photos={photos} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Buyer demand for your crops" link="/demand">
          {data.demandForMyCrops.length === 0 ? (
            <p className="empty empty-inline">No buyer is asking for the crops you sell right now.</p>
          ) : (
            <ul className="dash-list">
              {data.demandForMyCrops.map((r) => (
                <RequestLine key={r.id} request={r} showBuyer />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Most wanted crops" link="/demand">
          {data.topDemand.length === 0 ? (
            <p className="empty empty-inline">No open buyer requests yet.</p>
          ) : (
            <ul className="demand-bars">
              {data.topDemand.map((d) => (
                <li key={d.crop}>
                  <span className="demand-bar-label">
                    {d.crop}
                    {d.youSellThis && <span className="tag">You sell this</span>}
                  </span>
                  {/* The bar's width compares this crop with the most wanted one (100%) */}
                  <span className="demand-bar">
                    <span style={{ width: `${(d.kg / data.topDemand[0].kg) * 100}%` }}></span>
                  </span>
                  <span className="demand-bar-kg">{d.kg.toLocaleString("en-PH")} kg</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Running low" link="/my-listings" linkText="Restock">
          {data.lowStock.length === 0 ? (
            <p className="empty empty-inline">None of your listings is below 10 kg.</p>
          ) : (
            <ul className="dash-list">
              {data.lowStock.map((l) => (
                <li key={l.id} className="dash-row">
                  <Link to={`/listings/${l.id}`} className="dash-row-title">
                    {hasOwnTitle(l) ? l.title : l.crop}
                  </Link>
                  <strong className="low-kg">{l.quantityKg} kg left</strong>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function BuyerDashboard({ data, photos }) {
  const s = data.stats;
  return (
    <>
      <div className="stat-grid">
        <Stat label="My orders" value={s.totalOrders} note={`${s.completedOrders} completed`} to="/orders" />
        <Stat label="Waiting for farmers" value={s.pendingOrders} note="not answered yet" to="/orders" />
        <Stat label="Accepted" value={s.acceptedOrders} note="ready to pick up" to="/orders" alert={s.acceptedOrders > 0} />
        <Stat label="Spent" value={`₱${formatPeso(s.spent)}`} note={`${s.kgBought.toLocaleString("en-PH")} kg, accepted + completed`} />
        <Stat label="Following" value={s.following} note="farmers" to="/following" />
        <Stat label="My open requests" value={s.openRequests} to="/requests" />
      </div>

      <div className="dash-grid">
        <Panel title="Recent orders" link="/orders">
          {data.recentOrders.length === 0 ? (
            <p className="empty empty-inline">
              No orders yet. <Link to="/marketplace">Find crops on the Marketplace</Link>.
            </p>
          ) : (
            <ul className="dash-list">
              {data.recentOrders.map((o) => (
                <OrderLine key={o.id} order={o} who={o.farmerName} photos={photos} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="New from farmers you follow" link="/following">
          {data.newFromFollowed.length === 0 ? (
            <p className="empty empty-inline">
              {s.following === 0 ? "Follow farmers to see their new crops here." : "The farmers you follow have no crops for sale right now."}
            </p>
          ) : (
            <ul className="dash-list">
              {data.newFromFollowed.map((l) => (
                <li key={l.id} className="dash-row">
                  <div>
                    <Link to={`/listings/${l.id}`} className="dash-row-title">
                      {hasOwnTitle(l) ? l.title : l.crop}
                    </Link>
                    <span className="muted small">
                      {l.ownerName} · {l.town}
                    </span>
                  </div>
                  <strong>₱{formatPeso(l.pricePerKg)}/kg</strong>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Farmers you follow" link="/following">
          {data.following.length === 0 ? (
            <p className="empty empty-inline">You don't follow any farmers yet.</p>
          ) : (
            <ul className="dash-list">
              {data.following.map((f) => (
                <li key={f.farmerId} className="dash-row">
                  <Link to={`/farmers/${f.farmerId}`} className="dash-row-title">
                    {f.farmerName}
                  </Link>
                  <span className="muted small">{f.listingCount || 0} for sale</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="My open requests" link="/requests" linkText="Manage">
          {data.myOpenRequests.length === 0 ? (
            <p className="empty empty-inline">
              Can't find a crop? <Link to="/requests">Post a request</Link> and farmers will see it.
            </p>
          ) : (
            <ul className="dash-list">
              {data.myOpenRequests.map((r) => (
                <RequestLine key={r.id} request={r} />
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

function Dashboard({ user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const isFarmer = user.role === "farmer";

  useEffect(() => {
    document.title = "Dashboard · AgosUgnayan";
  }, []);

  // READ: GET /api/dashboard
  useEffect(() => {
    let stale = false;
    getDashboard()
      .then((answer) => {
        if (!stale) {
          setData(answer);
          setError("");
        }
      })
      .catch((err) => !stale && setError(err.message));
    return () => {
      stale = true;
    };
  }, [reloadCount]);

  // REAL-TIME: my orders or messages changed, any listing changed, or a request changed
  useEffect(() => {
    const reload = () => setReloadCount((n) => n + 1);
    const stops = [listenForChanges("user_" + user.uid, reload), listenForChanges("listings", reload), listenForChanges("requests", reload)];
    return () => stops.forEach((stop) => stop());
  }, [user.uid]);

  // The small crop photos for the order lines (Wikipedia, 250 px), only for orders that have
  // no photo of the farmer's own. "cropNames" is a text like "Mango,Tomato".
  const [photos, setPhotos] = useState({});
  const shownOrders = data ? data.pendingOrders || data.recentOrders || [] : [];
  const cropNames = [...new Set(shownOrders.filter((o) => !o.thumbUrl).map((o) => o.crop))].join(",");
  useEffect(() => {
    if (cropNames) getCropPhotos(cropNames.split(","), 250).then(setPhotos);
  }, [cropNames]);

  const firstName = (user.name || "").split(" ")[0];

  return (
    <section>
      <div className="page-header">
        <div>
          <p className="eyebrow">{isFarmer ? "Farmer dashboard" : "Buyer dashboard"}</p>
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ""}!
          </h1>
          <p>{isFarmer ? "Your listings, orders and what buyers are looking for, at a glance." : "Your orders, the farmers you follow and your crop requests, at a glance."}</p>
        </div>
        <div className="page-header-actions">
          {data && data.stats.unreadMessages > 0 && (
            <Link to="/messages" className="btn btn-secondary">
              {data.stats.unreadMessages} unread message{data.stats.unreadMessages === 1 ? "" : "s"}
            </Link>
          )}
          {isFarmer ? (
            <Link to="/my-listings" className="btn btn-primary">
              + Post a crop
            </Link>
          ) : (
            <Link to="/marketplace" className="btn btn-primary">
              Shop the Marketplace
            </Link>
          )}
        </div>
      </div>

      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}
      {!data && !error && <Loading text="Loading your dashboard..." />}
      {data && (isFarmer ? <FarmerDashboard data={data} photos={photos} /> : <BuyerDashboard data={data} photos={photos} />)}
    </section>
  );
}

export default Dashboard;

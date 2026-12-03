// Demand.js: what buyers are looking for, at /demand (added Dec 3, farmers only).
// It lists every OPEN buyer request (from Requests.js), newest first. A farmer sees which crops
// are in demand, and can answer a buyer with "Message" or "Send offer" (both open Messages).
// Requests for crops the farmer already sells are marked "You sell this", and the filter
// "For my crops" shows only those. Requests posted since the farmer's last visit are marked "New"
// (the time of the last visit is saved in this browser with localStorage, like the cart).
// Endpoint: GET /api/requests (requestsService.js). Real-time: the live signal "requests".
// Dec 3: each card shows a small photo of the crop (CropThumb.js, from Wikipedia).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getOpenRequests } from "../services/requestsService";
import { listenForChanges } from "../services/liveService";
import { getCropPhotos } from "../services/wikipediaService";
import CropThumb from "../components/CropThumb";
import { formatPeso, cropLink } from "../constants";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";

// "2026-12-10" -> "Dec 10"
function shortDate(text) {
  if (!text) return "";
  const [y, m, d] = text.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

// The last time this farmer opened the Demand page, saved in the browser
function seenKey(uid) {
  return "agos-demand-seen-" + uid;
}
function readSeen(uid) {
  try {
    return localStorage.getItem(seenKey(uid)) || "";
  } catch {
    return ""; // the browser blocked localStorage: nothing is "new" then
  }
}

function Demand({ user }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [onlyMine, setOnlyMine] = useState(false); // the "For my crops" filter
  const [search, setSearch] = useState("");
  const [cropPhotos, setCropPhotos] = useState({}); // small Wikipedia photos, like { Tomato: "https://..." }
  // Read the last visit ONCE when the page opens (useState with a function runs it only once)
  const [seenBefore] = useState(() => readSeen(user.uid));

  useEffect(() => {
    document.title = "Buyer demand · AgosUgnayan";
    // Remember this visit, so the next time only newer requests are marked "New"
    try {
      localStorage.setItem(seenKey(user.uid), new Date().toISOString());
    } catch {
      // ignore: the page still works
    }
  }, [user.uid]);

  // READ: GET /api/requests
  useEffect(() => {
    let stale = false;
    getOpenRequests()
      .then((data) => {
        if (!stale) {
          setRequests(data);
          setError("");
        }
      })
      .catch((err) => !stale && setError(err.message))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [reloadCount]);

  // The small crop photos (250 px, remembered by wikipediaService.js), one per different crop.
  // "cropNames" is a text like "Mango,Tomato", so the effect runs only when the crops change.
  const cropNames = [...new Set(requests.map((r) => r.crop))].join(",");
  useEffect(() => {
    if (cropNames) getCropPhotos(cropNames.split(","), 250).then(setCropPhotos);
  }, [cropNames]);

  // REAL-TIME: a buyer posted, closed or deleted a request
  useEffect(() => listenForChanges("requests", () => setReloadCount((n) => n + 1)), []);

  const mineCount = requests.filter((r) => r.youSellThis).length;
  const shown = requests.filter((r) => {
    if (onlyMine && !r.youSellThis) return false;
    if (search && !r.crop.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Buyer demand</h1>
          <p>Crops that buyers are asking for right now. Message the buyer, or send an offer from one of your listings.</p>
        </div>
      </div>

      <div className="toolbar demand-toolbar">
        <div className="field">
          <label htmlFor="demand-search">Search a crop</label>
          <input id="demand-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. Tomato" />
        </div>
        <div className="category-chips" role="group" aria-label="Show">
          <button type="button" className="chip" aria-pressed={!onlyMine} onClick={() => setOnlyMine(false)}>
            All requests <span>{requests.length}</span>
          </button>
          <button type="button" className="chip" aria-pressed={onlyMine} onClick={() => setOnlyMine(true)}>
            For crops I sell <span>{mineCount}</span>
          </button>
        </div>
      </div>

      {loading && <Loading text="Loading buyer requests..." />}
      {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}

      {!loading && !error && shown.length === 0 && (
        <div className="empty">
          <p>{requests.length === 0 ? "No buyer requests right now. New ones show up here by themselves." : "No requests match. Try another crop or show all requests."}</p>
        </div>
      )}

      <ul className="request-list request-grid">
        {shown.map((r) => {
          const isNew = seenBefore && r.createdAt > seenBefore;
          // "Send offer" opens the chat with the offer form ready, for this crop and amount
          const offerLink = `/messages/${r.buyerId}?offerCrop=${encodeURIComponent(r.crop)}&offerKg=${r.quantityKg}`;
          return (
            <li key={r.id} className="request-card card">
              <div className="request-top">
                <div className="request-crop">
                  <CropThumb crop={r.crop} fallback={cropPhotos[r.crop]} size={44} />
                  <div>
                    <h3>
                      {r.quantityKg.toLocaleString("en-PH")} kg <Link to={cropLink(r.crop)}>{r.crop}</Link>
                    </h3>
                    <p className="muted small">
                      {r.buyerName} · {r.town}
                    </p>
                  </div>
                </div>
                <div className="request-tags">
                  {isNew && <span className="tag tag-new">New</span>}
                  {r.youSellThis && <span className="tag">You sell this</span>}
                </div>
              </div>
              <dl className="request-facts">
                <div>
                  <dt>Price</dt>
                  <dd>{r.maxPricePerKg ? `up to ₱${formatPeso(r.maxPricePerKg)}/kg` : "Open to offers"}</dd>
                </div>
                <div>
                  <dt>Needed by</dt>
                  <dd>{r.neededBy ? shortDate(r.neededBy) : "Anytime"}</dd>
                </div>
                <div>
                  <dt>Posted</dt>
                  <dd>{shortDate(r.createdAt)}</dd>
                </div>
              </dl>
              {r.notes && <p className="listing-notes">"{r.notes}"</p>}
              <div className="request-actions">
                <Link to={`/messages/${r.buyerId}`} className="btn btn-secondary btn-small">
                  Message
                </Link>
                {r.youSellThis ? (
                  <Link to={offerLink} className="btn btn-primary btn-small">
                    Send offer
                  </Link>
                ) : (
                  <Link to={`/my-listings?newCrop=${encodeURIComponent(r.crop)}`} className="btn btn-secondary btn-small" title={`Post a ${r.crop} listing first, then you can send an offer`}>
                    Post {r.crop} first
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default Demand;

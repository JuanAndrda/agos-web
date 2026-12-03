// Home.js: the landing page at "/" for visitors who are NOT logged in (logged-in people see
// their Dashboard there instead, see App.js). It uses three APIs we already have:
//   1. our server's GET /api/listings/preview: the 8 newest crops for sale (no login needed)
//   2. our server's GET /api/crops: our crop catalog with PSA prices (no login needed)
//   3. Wikipedia, for real photos of the crops (getCropPhotos, shared with Market Prices)
//
// Dec 3 redesign, top to bottom:
//   1. The hero: what AgosUgnayan is + the buttons (left), and real crop photos (right).
//   2. Fresh on the Marketplace: the newest listings with their photo, price, kilos and town.
//   3. Farmgate prices: this month's PSA price for the popular crops, each with its photo.
//   4. How it works: 3 numbered steps.
//   5. Who it is for: one column for farmers, one for buyers.
// While something loads, grey boxes of the same size hold its place, so the page doesn't jump.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getCrops } from "../services/cropsService";
import { getListingsPreview } from "../services/listingsService";
import { getCropPhotos } from "../services/wikipediaService";
import { TOWNS, formatPeso, cropLink, hasOwnTitle } from "../constants";
import ErrorMessage from "../components/ErrorMessage";

// The crops in the hero photos (all are in our catalog and have a clear Wikipedia photo)
const HERO_CROPS = ["Mango", "Tomato", "Eggplant"];

// The 3 steps in "How it works"
const STEPS = [
  { title: "Check the fair price", text: "See PSA's latest farmgate price per kilo for each crop in Iloilo." },
  { title: "Find a crop and order", text: "Search the Marketplace by crop, town and price, then send an order request." },
  { title: "Agree with the farmer", text: "The farmer accepts and shares the pickup and payment details." },
];

const BOARD_SIZE = 6; // how many crops the price tiles show

// user is a prop from App.js: null when nobody is logged in
function Home({ user }) {
  const [crops, setCrops] = useState([]); // every crop in our catalog
  const [board, setBoard] = useState([]); // the popular crops with a PSA price
  const [pricesLoading, setPricesLoading] = useState(true);
  const [pricesError, setPricesError] = useState("");
  const [preview, setPreview] = useState(null); // { listings, stats } from the server
  const [previewError, setPreviewError] = useState("");
  const [heroPhotos, setHeroPhotos] = useState({}); // big photos (500 px) for the hero
  const [photos, setPhotos] = useState({}); // card photos (330 px), like { Tomato: "https://..." }

  // The name in the browser tab
  useEffect(() => {
    document.title = "AgosUgnayan · Iloilo crop prices and marketplace";
  }, []);

  // The hero photos come from Wikipedia. They are remembered for 7 days (wikipediaService.js),
  // so a second visit shows them at once.
  useEffect(() => {
    getCropPhotos(HERO_CROPS, 500).then(setHeroPhotos);
  }, []);

  // PRICES: GET /api/crops. A plain async function with try / catch / finally, like fetchDogs()
  // in our class activity.
  async function loadPrices() {
    setPricesLoading(true);
    setPricesError("");
    try {
      const data = await getCrops(); // every crop with its newest price
      setCrops(data.crops);
      setBoard(data.crops.filter((c) => c.popular && c.latest).slice(0, BOARD_SIZE));
    } catch (err) {
      console.error(err);
      setPricesError(err.message);
    } finally {
      setPricesLoading(false);
    }
  }

  // MARKETPLACE PREVIEW: GET /api/listings/preview
  async function loadPreview() {
    setPreviewError("");
    try {
      setPreview(await getListingsPreview());
    } catch (err) {
      console.error(err);
      setPreviewError(err.message);
    }
  }

  // Both requests start at the same time, when the page opens ([] = run only once)
  useEffect(() => {
    loadPrices();
    loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When both lists are here: ONE Wikipedia call for the photos the cards still need.
  // A listing with the farmer's own photo (thumbUrl) doesn't need one.
  useEffect(() => {
    const needed = board.map((c) => c.name);
    if (preview) {
      for (const l of preview.listings) if (!l.thumbUrl) needed.push(l.crop);
    }
    if (needed.length > 0) getCropPhotos(needed).then(setPhotos);
  }, [board, preview]);

  const boardMonth = board.length > 0 ? board[0].latest.month : ""; // like "September 2026"
  const stats = preview ? preview.stats : null;
  // Where a listing card goes: its details page (a visitor is asked to log in first)
  const shopLink = user ? "/marketplace" : "/register";

  return (
    <div className="home">
      {/* 1. The hero */}
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">Iloilo farmgate prices · Direct from farmers</p>
          <h1>Know the fair price. Buy straight from the farm.</h1>
          <p className="hero-lead">
            AgosUgnayan shows PSA's latest farmgate prices for Iloilo crops, and connects buyers with
            the farmers who grow them.
          </p>
          <div className="hero-actions">
            {user ? (
              <>
                <Link to="/marketplace" className="btn btn-primary btn-lg">
                  Go to the Marketplace
                </Link>
                <Link to="/prices" className="btn btn-secondary btn-lg">
                  See market prices
                </Link>
              </>
            ) : (
              <>
                <Link to="/register" className="btn btn-primary btn-lg">
                  Create a free account
                </Link>
                <Link to="/login" className="btn btn-secondary btn-lg">
                  Log in
                </Link>
              </>
            )}
          </div>
          {/* Small facts under the buttons. Real numbers once the preview is here. */}
          <ul className="hero-facts">
            {stats && stats.listings > 0 ? (
              <>
                <li>{stats.listings} crops for sale now</li>
                <li>
                  {stats.farmers} farmer{stats.farmers === 1 ? "" : "s"} in {stats.towns} town{stats.towns === 1 ? "" : "s"}
                </li>
              </>
            ) : (
              <>
                <li>{crops.length || 71} crops tracked</li>
                <li>{TOWNS.length} towns and cities</li>
              </>
            )}
            <li>Free for farmers and buyers</li>
          </ul>
        </div>

        {/* Real crop photos. alt describes each photo for screen readers. */}
        <div className="hero-photos">
          {HERO_CROPS.map((crop, i) => (
            <figure key={crop} className={`hero-photo hero-photo-${i + 1}`}>
              {heroPhotos[crop] && <img src={heroPhotos[crop]} alt={`Fresh ${crop.toLowerCase()}`} decoding="async" />}
              <figcaption>{crop}</figcaption>
            </figure>
          ))}
          {/* A small floating card with a real PSA price */}
          {board[0] && (
            <Link to={cropLink(board[0].name)} className="hero-price-chip">
              <span className="muted small">{board[0].name} · PSA farmgate</span>
              <strong>₱{formatPeso(board[0].latest.pricePerKg)}/kg</strong>
            </Link>
          )}
        </div>
      </section>

      {/* 2. Fresh on the Marketplace: the newest listings for sale */}
      <section className="home-section" aria-labelledby="fresh-title">
        <div className="home-head">
          <div>
            <p className="eyebrow">Live from the Marketplace</p>
            <h2 id="fresh-title">Fresh crops for sale</h2>
          </div>
          <Link to={shopLink}>{user ? "See all listings →" : "Sign up to see all →"}</Link>
        </div>

        {previewError && <ErrorMessage message={previewError} onRetry={loadPreview} />}

        {/* Loading: 4 grey cards */}
        {!preview && !previewError && (
          <ul className="fresh-grid" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="fresh-card fresh-card-skeleton">
                <span className="fresh-photo" />
                <span className="skeleton-line" />
              </li>
            ))}
          </ul>
        )}

        {preview && preview.listings.length === 0 && (
          <div className="empty">
            <p>No crops for sale yet. Farmers: post the first one!</p>
          </div>
        )}

        {preview && preview.listings.length > 0 && (
          <ul className="fresh-grid">
            {preview.listings.map((l) => {
              const photo = l.thumbUrl || photos[l.crop];
              return (
                <li key={l.id}>
                  <Link to={`/listings/${l.id}`} className="fresh-card">
                    <span className="fresh-photo">
                      {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">{l.crop[0]}</span>}
                      <span className="fresh-price">₱{formatPeso(l.pricePerKg)}/kg</span>
                    </span>
                    <span className="fresh-body">
                      <strong>{hasOwnTitle(l) ? l.title : l.crop}</strong>
                      <span className="muted small">
                        {l.quantityKg.toLocaleString("en-PH")} kg · {l.town}
                        {l.farmer && ` · ${l.farmer}`}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Farmgate prices: this month's PSA prices, each with a crop photo */}
      <section className="home-section" aria-labelledby="prices-title">
        <div className="home-head">
          <div>
            <p className="eyebrow">{boardMonth ? `PSA OpenSTAT · ${boardMonth}` : "PSA OpenSTAT"}</p>
            <h2 id="prices-title">Farmgate prices in Iloilo</h2>
          </div>
          <Link to="/prices">All {crops.length || ""} crops →</Link>
        </div>

        {pricesError && <ErrorMessage message={pricesError} onRetry={loadPrices} />}

        {pricesLoading && (
          <ul className="price-tiles" aria-hidden="true">
            {Array.from({ length: BOARD_SIZE }).map((_, i) => (
              <li key={i} className="price-tile price-tile-skeleton">
                <span className="price-tile-photo" />
              </li>
            ))}
          </ul>
        )}

        {!pricesLoading && !pricesError && board.length === 0 && (
          <div className="empty">
            <p>PSA's prices aren't available right now. Please check again later.</p>
          </div>
        )}

        {!pricesLoading && !pricesError && board.length > 0 && (
          <ul className="price-tiles">
            {board.map((c) => (
              <li key={c.name}>
                <Link to={cropLink(c.name)} className="price-tile">
                  <span className="price-tile-photo">
                    {photos[c.name] ? <img src={photos[c.name]} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">{c.name[0]}</span>}
                  </span>
                  <span className="price-tile-name">{c.name}</span>
                  <span className="price-tile-price">
                    ₱{formatPeso(c.latest.pricePerKg)} <small>/kg</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small home-note">Monthly prices from the Philippine Statistics Authority, not real-time.</p>
      </section>

      {/* 4. How it works: 3 numbered steps. The numbers come from the <ol> list itself. */}
      <section className="home-section" aria-labelledby="how-title">
        <div className="home-head">
          <h2 id="how-title">How it works</h2>
        </div>
        <ol className="steps">
          {STEPS.map((step) => (
            <li key={step.title} className="step">
              <strong>{step.title}</strong>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 5. Who it is for: farmers on the left, buyers on the right */}
      <section className="home-section audience" aria-label="Who AgosUgnayan is for">
        <div className="audience-col">
          <p className="eyebrow">For farmers</p>
          <h2>Sell at a price you can explain</h2>
          <ul className="check-list">
            <li>Post a crop in a minute. We show PSA's price beside yours.</li>
            <li>See what buyers are asking for, and send them an offer.</li>
            <li>Accept or decline each order request.</li>
          </ul>
        </div>
        <div className="audience-col">
          <p className="eyebrow">For buyers</p>
          <h2>Buy fresh crops near you</h2>
          <ul className="check-list">
            <li>Filter by crop, town and price per kilo.</li>
            <li>Follow your favorite farmers and message them.</li>
            <li>Order from several farmers in one cart.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

export default Home;

// Home.js: the landing page at "/", the first page a visitor sees. Anyone can open it, even
// before logging in. It uses two APIs we already have:
//   1. our server's GET /api/crops (our crop catalog with PSA prices), which doesn't need a login
//   2. Wikipedia, for a small photo of each crop (getCropPhotos, shared with Market Prices)
//
// Dec 2 redesign: the page has 3 parts, top to bottom:
//   1. The hero: what AgosUgnayan is + the buttons (left), and a "price board" with this month's
//      PSA prices for the popular crops (right). Real data, so the page is useful at first glance.
//   2. How it works: 3 numbered steps in a row.
//   3. Who it is for: one column for farmers, one for buyers.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getCrops } from "../services/cropsService";
import { getCropPhotos } from "../services/wikipediaService";
import { TOWNS, formatPeso, cropLink } from "../constants";
import ErrorMessage from "../components/ErrorMessage";

// The 3 steps in "How it works"
const STEPS = [
  { title: "Check the fair price", text: "See PSA's latest farmgate price per kilo for each crop in Iloilo." },
  { title: "Find a crop and order", text: "Search the Marketplace by crop, town and price, then send an order request." },
  { title: "Agree with the farmer", text: "The farmer accepts and shares the pickup and payment details." },
];

const BOARD_SIZE = 6; // how many crops the price board shows

// user is a prop from App.js: null when nobody is logged in
function Home({ user }) {
  const [crops, setCrops] = useState([]); // every crop in our catalog
  const [board, setBoard] = useState([]); // the popular crops on the price board
  const [photos, setPhotos] = useState({}); // like { Tomato: "https://upload.wikimedia.org/..." }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // The name in the browser tab
  useEffect(() => {
    document.title = "AgosUgnayan · Iloilo crop prices and marketplace";
  }, []);

  // Gets the prices from our server, then the photos from Wikipedia.
  // A plain async function with try / catch / finally, like fetchDogs() in our class activity.
  async function loadCrops() {
    setLoading(true);
    setError("");
    try {
      const data = await getCrops(); // GET /api/crops -> every crop with its newest price
      // Only popular crops that HAVE a PSA price go on the board
      const popularCrops = data.crops.filter((c) => c.popular && c.latest).slice(0, BOARD_SIZE);
      setCrops(data.crops);
      setBoard(popularCrops);
      setLoading(false); // show the prices now; the photos come after
      setPhotos(await getCropPhotos(popularCrops.map((c) => c.name))); // GET Wikipedia
    } catch (err) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Load the crops once, when the page opens ([] = run only once)
  useEffect(() => {
    loadCrops();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The month of the board's prices, like "September 2026" (the newest month on the board)
  const boardMonth = board.length > 0 ? board[0].latest.month : "";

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
          {/* Small facts under the buttons, separated by dots */}
          <ul className="hero-facts">
            <li>{crops.length || 71} crops tracked</li>
            <li>{TOWNS.length} towns and cities</li>
            <li>Free for farmers and buyers</li>
          </ul>
        </div>

        {/* The price board: this month's PSA price for the popular crops */}
        <div className="price-board" aria-labelledby="board-title">
          <div className="price-board-head">
            <h2 id="board-title">Farmgate prices</h2>
            <span className="muted small">{boardMonth ? `PSA · ${boardMonth}` : "PSA OpenSTAT"}</span>
          </div>

          {/* While loading: grey placeholder rows of the same size, so the page doesn't jump */}
          {loading && (
            <ul className="board-list" aria-hidden="true">
              {Array.from({ length: BOARD_SIZE }).map((_, i) => (
                <li key={i} className="board-row board-row-skeleton">
                  <span className="board-thumb" />
                  <span className="skeleton-line" />
                </li>
              ))}
            </ul>
          )}
          {error && <ErrorMessage message={error} onRetry={loadCrops} />}

          {!loading && !error && (
            <ul className="board-list">
              {board.map((c) => (
                <li key={c.name}>
                  <Link to={cropLink(c.name)} className="board-row">
                    {photos[c.name] ? (
                      <img className="board-thumb" src={photos[c.name]} alt="" />
                    ) : (
                      <span className="board-thumb" aria-hidden="true">
                        {c.name[0]}
                      </span>
                    )}
                    <span className="board-name">
                      {c.name}
                      <small>{c.category}</small>
                    </span>
                    <span className="board-price">
                      ₱{formatPeso(c.latest.pricePerKg)}
                      <small>per kg</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div className="price-board-foot">
            <span className="muted small">Monthly prices, not real-time</span>
            <Link to="/prices">All {crops.length || ""} crops →</Link>
          </div>
        </div>
      </section>

      {/* 2. How it works: 3 numbered steps. The numbers come from the <ol> list itself. */}
      <section className="home-section" aria-labelledby="how-title">
        <h2 id="how-title" className="section-title">
          How it works
        </h2>
        <ol className="steps">
          {STEPS.map((step) => (
            <li key={step.title} className="step">
              <strong>{step.title}</strong>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 3. Who it is for: farmers on the left, buyers on the right */}
      <section className="home-section audience" aria-label="Who AgosUgnayan is for">
        <div className="audience-col">
          <p className="eyebrow">For farmers</p>
          <h2>Sell at a price you can explain</h2>
          <ul className="check-list">
            <li>Post a crop in a minute. We show PSA's price beside yours.</li>
            <li>Buyers get your number only after you accept their order.</li>
            <li>Accept or decline each order request.</li>
          </ul>
        </div>
        <div className="audience-col">
          <p className="eyebrow">For buyers</p>
          <h2>Buy fresh crops near you</h2>
          <ul className="check-list">
            <li>Filter by crop, town and price per kilo.</li>
            <li>See each farmer's town and price before you order.</li>
            <li>Order from several farmers in one cart.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

export default Home;

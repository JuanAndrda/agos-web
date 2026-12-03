// CropThumb.js: a small square crop picture for lists, like Orders, Demand and My requests (Dec 3).
// It shows, in this order:
//   1. "src": the farmer's own photo of the listing (orders made after Dec 3 remember it), else
//   2. "fallback": the crop's Wikipedia photo (the page loads it once for all crops), else
//   3. the crop's first letter on a grey square.
// If a photo fails to load (for example, the listing was deleted), onError moves to the next one,
// so a broken picture icon never shows.
import { useState } from "react";

function CropThumb({ crop, src, fallback, size = 56 }) {
  const [failed, setFailed] = useState([]); // the addresses that didn't load
  const choice = [src, fallback].find((url) => url && !failed.includes(url));

  if (!choice) {
    return (
      <span className="crop-thumb crop-thumb-empty" style={{ width: size, height: size }} aria-hidden="true">
        {crop ? crop[0] : "?"}
      </span>
    );
  }
  return (
    <img
      className="crop-thumb"
      src={choice}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed((old) => [...old, choice])}
    />
  );
}

export default CropThumb;

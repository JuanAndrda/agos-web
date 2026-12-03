// photos.js: the farmer's own crop photo for a listing (optional, added Dec 2).
//
// Our Firebase project has no Storage bucket (that needs the paid Blaze plan), so the photo is
// kept in Firestore instead:
//   - React makes the photo small first (about 1000 px wide, JPEG), so it is usually 100-200 KB.
//   - React sends it as a "data URL": text like "data:image/jpeg;base64,/9j/4AAQ..."
//   - We save it in its OWN collection, listingPhotos/<listing id>, not inside the listing, so
//     loading the Marketplace never downloads every photo as part of the listing data.
//   - The listing only keeps photoVersion (a number that changes when the photo changes).
//   - The browser shows it with <img src="/api/listings/<id>/photo?v=<photoVersion>">.
//     Because the address changes with every new photo, the browser may keep (cache) each one.
const MAX_BYTES = 700 * 1024; // a Firestore document can hold up to 1 MB; we keep it well under
const PHOTO_PATTERN = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

// Checks a photo that React sent. Gives back { contentType, data } or { error }.
export function checkPhoto(dataUrl) {
  const match = typeof dataUrl === "string" ? dataUrl.match(PHOTO_PATTERN) : null;
  if (!match) {
    return { error: "The photo must be a JPG, PNG or WebP image." };
  }
  // Base64 uses 4 characters for every 3 bytes, so this is the real size of the picture
  const bytes = Math.floor((match[2].length * 3) / 4);
  if (bytes > MAX_BYTES) {
    return { error: "The photo is too big. Please choose a smaller photo." };
  }
  return { contentType: "image/" + match[1], data: match[2] };
}

// Dec 3 (speed): React also sends a THUMBNAIL, the same photo about 480 px wide (about 30 KB
// instead of 150 KB). Cards and small pictures load the thumbnail; the details page loads the
// big photo. Gives back { contentType, data }, { error }, or null when no thumbnail was sent.
const MAX_THUMB_BYTES = 150 * 1024;
export function checkThumb(dataUrl) {
  if (!dataUrl) return null;
  const match = typeof dataUrl === "string" ? dataUrl.match(PHOTO_PATTERN) : null;
  if (!match || Math.floor((match[2].length * 3) / 4) > MAX_THUMB_BYTES) {
    return { error: "The small copy of the photo is not valid. Please choose the photo again." };
  }
  return { contentType: "image/" + match[1], data: match[2] };
}

// The address React uses for a listing's photo, or null when it has none.
// small = true gives the thumbnail address (old photos without a thumbnail send the big one).
export function photoUrl(listingId, photoVersion, small = false) {
  if (!photoVersion) return null;
  return `/api/listings/${listingId}/photo?v=${photoVersion}` + (small ? "&size=small" : "");
}

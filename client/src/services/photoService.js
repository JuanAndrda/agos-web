// photoService.js: gets a farmer's crop photo ready to send to our server (added Dec 2).
// Phone photos are often 3-8 MB, too big to send and store. So, in the browser:
//   1. check the file type (JPG, PNG or WebP) and size (up to 5 MB),
//   2. draw the photo smaller (at most 1000 px wide or tall) on a <canvas>,
//   3. save the canvas as a JPEG "data URL" (text like "data:image/jpeg;base64,...").
// The result is usually 100-200 KB. The server checks it again (server/photos.js).

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE = 5 * 1024 * 1024; // 5 MB
const MAX_SIDE = 1000; // px
const MAX_RESULT = 600 * 1024; // the server allows 700 KB; we stay under it

// Opens the file as an <img>, so the canvas can draw it. Gives back a Promise.
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file); // a temporary address for the file
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("We couldn't open this photo. Please choose another one."));
    };
    img.src = url;
  });
}

// file: what the farmer chose in <input type="file">. Gives back the small photo as a data URL.
// It throws an Error with a friendly message when the file is wrong (the form shows it).
export async function makeSmallPhoto(file) {
  if (!TYPES.includes(file.type)) {
    throw new Error("Please choose a JPG, PNG or WebP photo.");
  }
  if (file.size > MAX_FILE) {
    throw new Error("This photo is bigger than 5 MB. Please choose a smaller one.");
  }

  const img = await loadImage(file);
  // The new size keeps the same shape: a 4000 x 3000 photo becomes 1000 x 750
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff"; // a white background for see-through PNGs (JPEG has no see-through)
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Quality 0.8 first; if it is still too big, try a lower quality
  let dataUrl = canvas.toDataURL("image/jpeg", 0.8);
  if (dataUrl.length * 0.75 > MAX_RESULT) dataUrl = canvas.toDataURL("image/jpeg", 0.6);
  if (dataUrl.length * 0.75 > MAX_RESULT) {
    throw new Error("This photo is too detailed to send. Please choose another one.");
  }
  return dataUrl;
}

// Dec 3 (speed): makes a THUMBNAIL from the small photo above: at most 480 px, JPEG quality 0.7,
// usually 25-40 KB. The Marketplace cards load this one, so 12 cards download about 0.4 MB
// instead of about 2 MB. The big photo is still used on the listing's details page.
export function makeThumbnail(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 480 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => reject(new Error("We couldn't prepare this photo. Please choose another one."));
    img.src = dataUrl;
  });
}

// Dec 3 (Edit profile): a PROFILE PICTURE. It cuts the middle SQUARE out of the photo (avatars are
// round, so a square fits best) and makes it 320 x 320 px, JPEG quality 0.8: usually 20-40 KB.
export async function makeProfilePhoto(file) {
  if (!TYPES.includes(file.type)) {
    throw new Error("Please choose a JPG, PNG or WebP picture.");
  }
  if (file.size > MAX_FILE) {
    throw new Error("This picture is bigger than 5 MB. Please choose a smaller one.");
  }
  const img = await loadImage(file);
  const side = Math.min(img.width, img.height); // the biggest square that fits
  const sx = Math.round((img.width - side) / 2); // start from the middle
  const sy = Math.round((img.height - side) / 2);
  const SIZE = 320;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, SIZE, SIZE);
  // drawImage(picture, from x, from y, from width, from height, to x, to y, to width, to height)
  context.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
  return canvas.toDataURL("image/jpeg", 0.8);
}

// ListingForm.js: the form to post a new crop or edit one. It checks every field
// before saving and explains what to fix. My Listings decides what "save" does.
// The crop is chosen with CropPicker (search + groups), and the crop list comes from our
// server's crop catalog: GET /api/crops.
// Dec 2:
// - a required TITLE, the farmer's own name for the listing (like "Juan's Farm: Fresh Pechay")
// - an optional PHOTO of the farmer's own crop (made small in the browser, see photoService.js)
// - the Town is a box you can type in (SearchSelect.js) instead of a list of 44 towns
// - RESTOCK mode: a sold listing goes back on the Marketplace when the farmer enters new kilos
import { useEffect, useState } from "react";
import { TOWNS, formatPeso, kilosProblem } from "../constants";
import { getCrops } from "../services/cropsService";
import { getCropInfo } from "../services/wikipediaService";
import CropPicker from "./CropPicker";
import SearchSelect from "./SearchSelect";
import { makeSmallPhoto, makeThumbnail } from "../services/photoService";
import ConfirmDialog from "./ConfirmDialog";

const EMPTY_FORM = {
  title: "",
  crop: "",
  quantityKg: "",
  pricePerKg: "",
  town: "",
  harvestDate: "",
  contactNumber: "",
  notes: "",
  status: "available",
};

// The fields in the order they appear on screen, so we can find the first one with a problem
const FIELD_ORDER = ["title", "crop", "town", "quantityKg", "pricePerKg", "contactNumber", "notes"];

// "0917 123-4567" -> "09171234567": we keep only the digits (and a + at the start)
function cleanNumber(text) {
  return text.replace(/[^\d+]/g, "");
}

// Returns an object with one message per wrong field, like { pricePerKg: "..." }
// "crops" is the crop catalog from our server (null if it didn't load).
function checkForm(form, crops) {
  const errors = {};
  const title = form.title.trim();
  if (title.length < 3 || title.length > 80) {
    errors.title = `Give your listing a title of 3 to 80 characters, like "Juan's Farm: Fresh Pechay".`;
  }
  const quantity = Number(form.quantityKg);
  const price = Number(form.pricePerKg);

  if (!crops) {
    errors.crop = "The crop list didn't load. Press Try again above the form.";
  } else if (!crops.find((crop) => crop.name === form.crop)) {
    errors.crop = "Choose a crop from the list.";
  }
  if (form.quantityKg === "" || !(quantity > 0)) {
    errors.quantityKg = "Enter how many kilos you have, more than 0.";
  } else if (quantity > 100000) {
    errors.quantityKg = "That's too many kilos. Please check the number.";
  } else if (kilosProblem(form.quantityKg)) {
    errors.quantityKg = kilosProblem(form.quantityKg); // Dec 3: at most 2 decimals, like 12.5 kg
  }
  if (form.pricePerKg === "" || !(price > 0)) {
    errors.pricePerKg = "Enter your price per kilo, more than ₱0.";
  } else if (price > 10000) {
    errors.pricePerKg = "That price looks too high. Please check the number.";
  }
  if (!TOWNS.includes(form.town)) errors.town = "Choose your town.";
  // A Philippine mobile number: 09XXXXXXXXX (11 digits) or +639XXXXXXXXX
  if (!/^(09\d{9}|\+639\d{9})$/.test(cleanNumber(form.contactNumber))) {
    errors.contactNumber = "Enter your mobile number, like 0917 123 4567.";
  }
  if (form.notes.length > 200) errors.notes = "Notes can be up to 200 characters.";
  return errors;
}

// "locked" is true when buyers have waiting or accepted orders on this listing (from My Listings).
// Then the crop, price and town boxes are turned off, because the server won't allow changing them.
// restock = true when the farmer pressed "Restock" on a sold listing (see MyListings.js)
// startCrop (Dec 3): a NEW listing that starts with this crop chosen, like "Tomato" when the farmer
// came from "Post Tomato first" on the Demand page. The farmer can still change it.
function ListingForm({ initialValues, onSave, onCancel, saveText, locked, restock = false, startCrop = "" }) {
  const editing = Boolean(initialValues);
  const startValues = { ...EMPTY_FORM, ...(startCrop ? { crop: startCrop, title: startCrop } : {}), ...initialValues };
  const [form, setForm] = useState(startValues);
  const [askDiscard, setAskDiscard] = useState(false); // true = the "Discard your changes?" box is open
  // The farmer's own photo. "newPhoto" = a photo chosen now (a small data URL), "removePhoto" =
  // the old photo should go. "currentPhoto" = the photo the listing already has (edit form only).
  const currentPhoto = initialValues ? initialValues.photoUrl : null;
  const [newPhoto, setNewPhoto] = useState(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  // The crop catalog from GET /api/crops: every crop with its category and newest PSA price,
  // like [{ name: "Tomato", category: "Fruit vegetables", latest: { pricePerKg: 38.81, month: "June 2026" } }].
  // null means "not loaded (yet)".
  const [crops, setCrops] = useState(null);
  const [categories, setCategories] = useState([]);
  const [cropsError, setCropsError] = useState("");
  const [pricesWorking, setPricesWorking] = useState(true); // false = PSA is down right now
  // The Wikipedia photo of the chosen crop, so the farmer sees it without uploading anything.
  // "" means no photo (yet).
  const [cropPhoto, setCropPhoto] = useState("");

  // Load the crop catalog: GET /api/crops (our Express server adds PSA's newest prices).
  // If PSA is down, the server still sends every crop (without prices), so the farmer can still
  // choose any crop and type a price. Only if OUR server is down do we show an error.
  async function loadCrops() {
    setCropsError("");
    try {
      const data = await getCrops();
      setCrops(data.crops);
      setCategories(data.categories);
      setPricesWorking(data.pricesWorking);
    } catch (err) {
      console.error(err);
      setCropsError(err.message);
    }
  }

  // Load the crops once, when the form opens
  useEffect(() => {
    loadCrops();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Whenever the farmer chooses a crop, GET its photo from Wikipedia (the same call Crop Details uses).
  // If Wikipedia is down or has no photo, the preview just stays hidden.
  useEffect(() => {
    setCropPhoto("");
    if (form.crop === "") return;
    getCropInfo(form.crop)
      .then((info) => {
        if (info && info.photo) setCropPhoto(info.photo);
      })
      .catch((err) => console.error("No crop photo:", err));
  }, [form.crop]);

  // When the form opens, scroll to it so the farmer sees it (the Edit button may be far below)
  useEffect(() => {
    document.getElementById("listing-form").scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // One change handler for every field: the input's "name" says which field to update
  function handleChange(event) {
    const { name, value } = event.target;
    setForm({ ...form, [name]: value });
    // The person is fixing this field, so its old error message goes away
    // (copy the errors, remove this field's message, save the copy)
    if (errors[name]) {
      const otherErrors = { ...errors };
      delete otherErrors[name];
      setErrors(otherErrors);
    }
  }

  // CropPicker gives us the chosen crop's name
  function handleCropChange(name) {
    setForm({ ...form, crop: name });
    if (errors.crop) {
      const otherErrors = { ...errors };
      delete otherErrors.crop; // a crop is chosen now
      setErrors(otherErrors);
    }
  }

  // "Use this price" copies PSA's price into the price box. The farmer can still change it.
  function applySuggestedPrice() {
    setForm({ ...form, pricePerKg: String(suggestion.pricePerKg) });
    const otherErrors = { ...errors };
    delete otherErrors.pricePerKg; // the price is fine now
    setErrors(otherErrors);
  }

  // The chosen crop from the catalog, and its newest PSA price (null when PSA has no recent price)
  const chosenCrop = crops ? crops.find((crop) => crop.name === form.crop) : undefined;
  const suggestion = chosenCrop ? chosenCrop.latest : null;

  // The farmer chose a photo: check it and make it small (photoService.js). A wrong file shows a
  // message under the photo field, and the form keeps the photo it had.
  async function handlePhoto(event) {
    const file = event.target.files[0];
    event.target.value = ""; // so choosing the same file again still counts as a change
    if (!file) return;
    setPhotoError("");
    setPhotoBusy(true);
    try {
      setNewPhoto(await makeSmallPhoto(file));
      setRemovePhoto(false);
    } catch (err) {
      setPhotoError(err.message);
    } finally {
      setPhotoBusy(false);
    }
  }

  // "Remove photo": forget a new photo, or mark the saved one to be removed when saving
  function handleRemovePhoto() {
    setNewPhoto(null);
    if (currentPhoto) setRemovePhoto(true);
  }

  // The photo to show in the form right now: the new one, else the saved one (unless removed)
  const shownPhoto = newPhoto || (removePhoto ? null : currentPhoto);

  // Did the farmer type or change anything? We compare each field with how the form started.
  function hasChanges() {
    const start = startValues;
    if (newPhoto || removePhoto) return true;
    return Object.keys(EMPTY_FORM).some((name) => String(form[name] || "") !== String(start[name] || ""));
  }

  // Cancel: if something was typed, ask first, so the work isn't lost by one wrong click
  function handleCancel() {
    if (hasChanges()) setAskDiscard(true);
    else onCancel();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const problems = checkForm(form, crops);
    setErrors(problems);
    // Something needs fixing: put the cursor in the first wrong field, and stop.
    // This helps people who use the keyboard or a screen reader find the problem.
    const firstProblem = FIELD_ORDER.find((name) => problems[name]);
    if (firstProblem) {
      document.getElementById(firstProblem).focus();
      return;
    }

    // The listing we send to the server, with the numbers as real numbers
    const listing = {
      title: form.title.trim(),
      crop: form.crop,
      quantityKg: Number(form.quantityKg),
      pricePerKg: Number(form.pricePerKg),
      town: form.town,
      harvestDate: form.harvestDate,
      contactNumber: cleanNumber(form.contactNumber),
      notes: form.notes.trim(),
    };
    // The status: Restock puts a sold listing back on the Marketplace (with the new kilos above).
    // A normal edit keeps the status it had. A new listing gets "available" from the server.
    if (restock) listing.status = "available";
    else if (editing) listing.status = form.status;
    // The photo: only sent when it changed
    if (newPhoto) listing.photo = newPhoto;
    else if (removePhoto) listing.removePhoto = true;

    setSaving(true);
    setSaveError("");
    try {
      // Dec 3: a small copy of the new photo for the Marketplace cards (photoService.js)
      if (newPhoto) listing.photoThumb = await makeThumbnail(newPhoto);
      await onSave(listing); // My Listings sends POST or PATCH
    } catch (err) {
      setSaveError(err.message);
      setSaving(false);
    }
  }

  // Shows the message under a field when it has a problem
  function fieldError(name) {
    return errors[name] ? (
      <p id={`${name}-error`} className="field-error">
        {errors[name]}
      </p>
    ) : null;
  }

  return (
    <form id="listing-form" className="card listing-form" onSubmit={handleSubmit} noValidate>
      <h2>
        {restock
          ? `Restock your ${initialValues.crop} listing`
          : editing
          ? `Edit your ${initialValues.crop} listing`
          : "Post a crop"}
      </h2>
      {restock && (
        <p className="help restock-help">
          Enter how many kilos you have now. When you save, the listing goes back on the Marketplace.
        </p>
      )}

      {locked && (
        <p className="lock-note">
          🔒 Buyers have open orders on this listing, so the crop, price and town are locked. You can still
          change the title, kilos, harvest date, contact number, notes and photo.
        </p>
      )}
      {Object.keys(errors).length > 0 && (
        <p className="form-error" role="alert">
          Please fix the fields marked below.
        </p>
      )}
      {saveError && (
        <p className="form-error" role="alert">
          {saveError}
        </p>
      )}

      <div className="form-grid">
        {/* The listing title: the farmer's own name for it. The crop stays its own field below. */}
        <div className="field field-wide">
          <label htmlFor="title">Listing title</label>
          <input
            id="title"
            name="title"
            maxLength={80}
            value={form.title}
            onChange={handleChange}
            placeholder="e.g. Juan's Farm: Fresh Pechay"
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "title-error" : "title-help"}
          />
          {fieldError("title") || (
            <p id="title-help" className="help">
              Buyers see this name first. Make it your own, like your farm's name and the crop.
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="crop">Crop</label>
          {/* Our searchable, grouped crop list (CropPicker.js). The crop catalog comes from GET /api/crops. */}
          {cropsError ? (
            <p className="form-error" role="alert">
              {cropsError}{" "}
              <button type="button" className="link-button" onClick={loadCrops}>
                Try again
              </button>
            </p>
          ) : crops === null ? (
            <p className="help">Loading the crop list...</p>
          ) : (
            <CropPicker
              id="crop"
              crops={crops}
              categories={categories}
              value={form.crop}
              onChange={handleCropChange}
              disabled={locked}
              invalid={Boolean(errors.crop)}
              describedBy={errors.crop ? "crop-error" : undefined}
            />
          )}
          {fieldError("crop")}
          {cropPhoto && (
            <div className="crop-preview">
              <img src={cropPhoto} alt={`${form.crop}, from Wikipedia`} />
              <span className="help">If you don't add your own photo below, buyers see this photo of {form.crop}.</span>
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="town">Town</label>
          {/* 44 towns: a box you can type in instead of a long list (SearchSelect.js) */}
          <SearchSelect
            id="town"
            options={TOWNS}
            value={form.town}
            onChange={(town) => {
              setForm({ ...form, town: town });
              if (errors.town) {
                const otherErrors = { ...errors };
                delete otherErrors.town; // a town is chosen now
                setErrors(otherErrors);
              }
            }}
            placeholder="Type your town"
            disabled={locked}
            invalid={Boolean(errors.town)}
            describedBy={errors.town ? "town-error" : undefined}
          />
          {fieldError("town")}
        </div>

        <div className="field">
          <label htmlFor="quantityKg">{restock ? "Kilos you have now" : "Quantity (kg)"}</label>
          <input
            id="quantityKg"
            name="quantityKg"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={form.quantityKg}
            onChange={handleChange}
            aria-invalid={Boolean(errors.quantityKg)}
            aria-describedby={errors.quantityKg ? "quantityKg-error" : undefined}
          />
          {fieldError("quantityKg")}
        </div>

        <div className="field">
          <label htmlFor="pricePerKg">Price per kg (₱)</label>
          <input
            id="pricePerKg"
            name="pricePerKg"
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={form.pricePerKg}
            onChange={handleChange}
            disabled={locked}
            aria-invalid={Boolean(errors.pricePerKg)}
            aria-describedby={errors.pricePerKg ? "pricePerKg-error pricePerKg-help" : "pricePerKg-help"}
          />
          {fieldError("pricePerKg")}
          {/* PSA's price shows even when the price box has an error, because it helps fix it */}
          {suggestion ? (
            // The suggested price box: PSA's farmgate price for this crop, and a button to use it
            <div id="pricePerKg-help" className="price-suggestion">
              <p>
                PSA farmgate price for {form.crop}: <strong>₱{formatPeso(suggestion.pricePerKg)}/kg</strong>{" "}
                <span className="muted">({suggestion.month})</span>
              </p>
              {/* "older": PSA has no price for this crop in its newest month, so we say so */}
              {suggestion.older && (
                <p className="older-note">
                  This is an older price. PSA's latest price for {form.crop} is from {suggestion.month}, so check
                  today's market before you use it.
                </p>
              )}
              <button type="button" className="btn btn-secondary btn-small" onClick={applySuggestedPrice} disabled={locked}>
                Use this price
              </button>
            </div>
          ) : (
            !errors.pricePerKg && (
              <p id="pricePerKg-help" className="help">
                {form.crop && !pricesWorking
                  ? "PSA's prices aren't available right now. You can still type your own price."
                  : form.crop
                  ? `PSA has no recent Iloilo price for ${form.crop}. You can still post it with your own price.`
                  : "Choose a crop to see PSA's farmgate price."}
              </p>
            )
          )}
        </div>

        <div className="field">
          <label htmlFor="harvestDate">
            Harvest date <span className="optional">(optional)</span>
          </label>
          <input
            id="harvestDate"
            name="harvestDate"
            type="date"
            value={form.harvestDate}
            onChange={handleChange}
          />
        </div>

        <div className="field">
          <label htmlFor="contactNumber">Contact number</label>
          <input
            id="contactNumber"
            name="contactNumber"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={16}
            value={form.contactNumber}
            onChange={handleChange}
            placeholder="0917 123 4567"
            aria-invalid={Boolean(errors.contactNumber)}
            aria-describedby={errors.contactNumber ? "contactNumber-error" : "contactNumber-help"}
          />
          {fieldError("contactNumber") || (
            <p id="contactNumber-help" className="help">
              Buyers see it only after you accept their order.
            </p>
          )}
        </div>

        {/* The photo: optional. Without one, buyers see the crop's Wikipedia photo. */}
        <div className="field field-wide">
          <label htmlFor="photo">
            Photo of your crop <span className="optional">(optional)</span>
          </label>
          <div className="photo-field">
            {shownPhoto ? (
              <img className="photo-preview" src={shownPhoto} alt="Your crop" />
            ) : (
              <span className="photo-preview photo-preview-empty" aria-hidden="true">
                No photo
              </span>
            )}
            <div className="photo-actions">
              {/* The real file box is hidden; the label below looks like a button and opens it */}
              <input
                id="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="visually-hidden"
                onChange={handlePhoto}
                aria-describedby="photo-help"
              />
              <label htmlFor="photo" className="btn btn-secondary btn-small">
                {photoBusy ? "Preparing..." : shownPhoto ? "Change photo" : "Add a photo"}
              </label>
              {shownPhoto && (
                <button type="button" className="btn btn-ghost btn-small" onClick={handleRemovePhoto}>
                  Remove photo
                </button>
              )}
              <p id="photo-help" className="help">
                JPG, PNG or WebP, up to 5 MB. We make it smaller before sending.
              </p>
              {photoError && (
                <p className="field-error" role="alert">
                  {photoError}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="field field-wide">
          <label htmlFor="notes">
            Notes for buyers <span className="optional">(optional)</span>
          </label>
          <textarea
            id="notes"
            name="notes"
            rows="3"
            maxLength={200}
            value={form.notes}
            onChange={handleChange}
            placeholder="e.g. Firm and ripe, sorted by size"
            aria-describedby="notes-count"
          />
          <p id="notes-count" className="help">
            {form.notes.length}/200 characters
          </p>
          {fieldError("notes")}
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving || photoBusy}>
          {saving ? "Saving..." : saveText}
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleCancel} disabled={saving}>
          Cancel
        </button>
      </div>

      <ConfirmDialog
        open={askDiscard}
        title="Discard your changes?"
        message={<p>What you typed in this form will be lost.</p>}
        confirmText="Discard changes"
        cancelText="Keep editing"
        danger
        onConfirm={onCancel}
        onCancel={() => setAskDiscard(false)}
      />
    </form>
  );
}

export default ListingForm;

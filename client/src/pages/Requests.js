// Requests.js: the buyer's crop requests, at /requests (added Dec 3, buyers only).
// "I need 50 kg of Tomato in Oton by Dec 10, up to ₱60 per kg." Farmers see open requests on
// their Demand page (Demand.js) and can answer with a message or an offer.
// The page has two parts: the form to post a request, and the list of my requests, where I can
// edit a request (open or closed), close it (when I found what I needed), open it again, or delete it.
// Editing uses the SAME form: "Edit" fills the form with the request, and "Save changes" sends
// PATCH /api/requests/:id with the new fields instead of POST.
// Endpoints (requestsService.js): GET /api/requests/mine, POST, PATCH and DELETE /api/requests.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getMyRequests, addRequest, updateRequest, deleteRequest } from "../services/requestsService";
import { getCrops } from "../services/cropsService";
import { listenForChanges } from "../services/liveService";
import { getCropPhotos } from "../services/wikipediaService";
import CropThumb from "../components/CropThumb";
import { TOWNS, formatPeso, cropLink } from "../constants";
import CropPicker from "../components/CropPicker";
import SearchSelect from "../components/SearchSelect";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";

const EMPTY_FORM = { crop: "", quantityKg: "", maxPricePerKg: "", town: "", neededBy: "", notes: "" };

// Today as "2026-12-03", for the date box's "min" (no dates in the past)
function todayText() {
  return new Date().toLocaleDateString("en-CA");
}

// "2026-12-10" -> "Dec 10, 2026"
function formatDate(text) {
  if (!text) return "";
  const [y, m, d] = text.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

// Checks the form the same way the server does (server/requests.js). Gives back { field: "message" }.
function checkForm(form) {
  const errors = {};
  if (!form.crop) errors.crop = "Choose the crop you need.";
  const kg = Number(form.quantityKg);
  if (!form.quantityKg) errors.quantityKg = "Enter how many kilos you need.";
  else if (!Number.isInteger(kg) || kg <= 0 || kg > 100000) errors.quantityKg = "Use a whole number of kilos, from 1 to 100,000.";
  if (form.maxPricePerKg !== "") {
    const price = Number(form.maxPricePerKg);
    if (!(price > 0 && price <= 10000)) errors.maxPricePerKg = "Use a price above ₱0 and up to ₱10,000, or leave it empty.";
  }
  if (!form.town) errors.town = "Choose the town where you need it.";
  if (form.neededBy && form.neededBy < todayText()) errors.neededBy = "The date can't be in the past.";
  if (form.notes.length > 200) errors.notes = "Notes can be up to 200 characters.";
  return errors;
}

function Requests({ user, notify }) {
  const [requests, setRequests] = useState([]);
  const [cropPhotos, setCropPhotos] = useState({}); // small Wikipedia photos of the requested crops
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [crops, setCrops] = useState(null); // the crop catalog for the CropPicker
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [askDelete, setAskDelete] = useState(null); // the request to delete, or null
  const [editing, setEditing] = useState(null); // the request being edited, or null = posting a new one
  const formRef = useRef(null); // the form, so "Edit" can scroll to it on a phone

  useEffect(() => {
    document.title = "My requests · AgosUgnayan";
    getCrops()
      .then((data) => {
        setCrops(data.crops);
        setCategories(data.categories);
      })
      .catch(() => setCrops([]));
  }, []);

  // READ: GET /api/requests/mine
  useEffect(() => {
    let stale = false;
    getMyRequests()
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

  // Dec 3: the small crop photos on the cards (250 px, remembered by wikipediaService.js).
  // "cropNames" is a text like "Mango,Tomato", so the effect runs only when the crops change.
  const cropNames = [...new Set(requests.map((r) => r.crop))].join(",");
  useEffect(() => {
    if (cropNames) getCropPhotos(cropNames.split(","), 250).then(setCropPhotos);
  }, [cropNames]);

  // REAL-TIME: my requests changed in another tab
  useEffect(() => listenForChanges("user_" + user.uid, () => setReloadCount((n) => n + 1)), [user.uid]);

  // Changes one field and removes its error message
  function setField(name, value) {
    setForm({ ...form, [name]: value });
    if (errors[name]) {
      const rest = { ...errors };
      delete rest[name];
      setErrors(rest);
    }
  }

  // "Edit": fill the form with this request. Empty boxes stay empty (no price = "any price").
  function startEdit(request) {
    setEditing(request);
    setForm({
      crop: request.crop,
      quantityKg: String(request.quantityKg),
      maxPricePerKg: request.maxPricePerKg ? String(request.maxPricePerKg) : "",
      town: request.town,
      neededBy: request.neededBy || "",
      notes: request.notes || "",
    });
    setErrors({});
    setSaveError("");
    if (formRef.current) formRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // "Cancel" while editing: back to an empty "Post a request" form, nothing is saved
  function stopEdit() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setSaveError("");
  }

  // CREATE: POST /api/requests, or UPDATE: PATCH /api/requests/:id when editing
  async function handleSubmit(event) {
    event.preventDefault();
    const found = checkForm(form);
    setErrors(found);
    setSaveError("");
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const data = { ...form, quantityKg: Number(form.quantityKg) };
      if (editing) {
        await updateRequest(editing.id, data); // the status (open or closed) stays the same
        notify(`Your ${form.crop} request is saved.`);
        setEditing(null);
      } else {
        await addRequest(data);
        notify(`Your request for ${form.crop} is posted. Farmers can see it now.`);
      }
      setForm(EMPTY_FORM);
      setReloadCount((n) => n + 1);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // UPDATE: PATCH /api/requests/:id with { status: "closed" } or { status: "open" }
  async function changeStatus(request, status) {
    setBusyId(request.id);
    try {
      await updateRequest(request.id, { status: status });
      notify(status === "closed" ? `Closed. Farmers no longer see your ${request.crop} request.` : `Your ${request.crop} request is open again.`);
      setReloadCount((n) => n + 1);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  // DELETE: DELETE /api/requests/:id (after "Are you sure?")
  async function handleDelete() {
    const request = askDelete;
    setBusyId(request.id);
    try {
      await deleteRequest(request.id);
      setAskDelete(null);
      if (editing && editing.id === request.id) stopEdit(); // it's gone, so stop editing it
      notify(`Your ${request.crop} request was deleted.`);
      setReloadCount((n) => n + 1);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  function fieldError(name) {
    return errors[name] ? (
      <p id={`req-${name}-error`} className="field-error">
        {errors[name]}
      </p>
    ) : null;
  }

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>My crop requests</h1>
          <p>Can't find a crop on the Marketplace? Tell farmers what you need. They can message you or send you an offer.</p>
        </div>
      </div>

      <div className="requests-layout">
        <form ref={formRef} className={editing ? "card request-form is-editing" : "card request-form"} onSubmit={handleSubmit} noValidate>
          <h2>{editing ? "Edit your request" : "Post a request"}</h2>
          {editing && editing.status === "closed" && <p className="help">This request is closed. Saving keeps it closed. Press "Open again" on it if farmers should see it.</p>}
          {saveError && (
            <p className="form-error" role="alert">
              {saveError}
            </p>
          )}
          <div className="field">
            <label htmlFor="req-crop">Crop you need</label>
            {crops === null ? (
              <p className="help">Loading the crop list...</p>
            ) : (
              <CropPicker id="req-crop" crops={crops} categories={categories} value={form.crop} onChange={(name) => setField("crop", name)} invalid={Boolean(errors.crop)} describedBy={errors.crop ? "req-crop-error" : undefined} />
            )}
            {fieldError("crop")}
          </div>
          <div className="form-row-2">
            <div className="field">
              <label htmlFor="req-kg">Kilos</label>
              <input id="req-kg" type="number" inputMode="numeric" min="1" step="1" value={form.quantityKg} onChange={(e) => setField("quantityKg", e.target.value)} placeholder="e.g. 50" aria-invalid={Boolean(errors.quantityKg)} aria-describedby={errors.quantityKg ? "req-quantityKg-error" : undefined} />
              {fieldError("quantityKg")}
            </div>
            <div className="field">
              <label htmlFor="req-price">
                Highest price per kg <span className="optional">(optional)</span>
              </label>
              <input id="req-price" type="number" inputMode="decimal" min="0" step="0.01" value={form.maxPricePerKg} onChange={(e) => setField("maxPricePerKg", e.target.value)} placeholder="₱" aria-invalid={Boolean(errors.maxPricePerKg)} aria-describedby={errors.maxPricePerKg ? "req-maxPricePerKg-error" : undefined} />
              {fieldError("maxPricePerKg")}
            </div>
          </div>
          <div className="form-row-2">
            <div className="field">
              <label htmlFor="req-town">Town</label>
              <SearchSelect id="req-town" options={TOWNS} value={form.town} onChange={(town) => setField("town", town)} placeholder="Type a town" invalid={Boolean(errors.town)} describedBy={errors.town ? "req-town-error" : undefined} />
              {fieldError("town")}
            </div>
            <div className="field">
              <label htmlFor="req-date">
                Needed by <span className="optional">(optional)</span>
              </label>
              <input id="req-date" type="date" min={todayText()} value={form.neededBy} onChange={(e) => setField("neededBy", e.target.value)} aria-invalid={Boolean(errors.neededBy)} aria-describedby={errors.neededBy ? "req-neededBy-error" : undefined} />
              {fieldError("neededBy")}
            </div>
          </div>
          <div className="field">
            <label htmlFor="req-notes">
              Notes <span className="optional">(optional)</span>
            </label>
            <textarea id="req-notes" rows="2" maxLength={200} value={form.notes} onChange={(e) => setField("notes", e.target.value)} placeholder="e.g. For my carinderia, ripe but firm" />
            <p className="help">{form.notes.length} / 200</p>
            {fieldError("notes")}
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {editing ? (saving ? "Saving..." : "Save changes") : saving ? "Posting..." : "Post request"}
            </button>
            {editing && (
              <button type="button" className="btn btn-secondary" disabled={saving} onClick={stopEdit}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <div>
          <h2 className="section-title">Your requests</h2>
          {loading && <Loading text="Loading your requests..." />}
          {error && <ErrorMessage message={error} onRetry={() => setReloadCount((n) => n + 1)} />}
          {!loading && !error && requests.length === 0 && (
            <div className="empty">
              <p>You have no requests yet. Post one with the form.</p>
            </div>
          )}
          <ul className="request-list">
            {requests.map((r) => {
              const state = r.status === "closed" ? "Closed" : r.expired ? "Past the date" : "Open";
              return (
                <li key={r.id} className={r.status === "open" && !r.expired ? "request-card card" : "request-card card is-closed"}>
                  <div className="request-top">
                    <div className="request-crop">
                      <CropThumb crop={r.crop} fallback={cropPhotos[r.crop]} size={44} />
                      <div>
                      <h3>
                        {r.quantityKg.toLocaleString("en-PH")} kg <Link to={cropLink(r.crop)}>{r.crop}</Link>
                      </h3>
                      <p className="muted small">
                        {r.town}
                        {r.neededBy && ` · needed by ${formatDate(r.neededBy)}`}
                        {` · ${r.maxPricePerKg ? `up to ₱${formatPeso(r.maxPricePerKg)}/kg` : "any price"}`}
                      </p>
                      </div>
                    </div>
                    <span className={`request-state request-${state === "Open" ? "open" : "closed"}`}>{state}</span>
                  </div>
                  {r.notes && <p className="listing-notes">"{r.notes}"</p>}
                  <div className="request-actions">
                    <button type="button" className="btn btn-secondary btn-small" disabled={busyId === r.id || (editing && editing.id === r.id)} onClick={() => startEdit(r)}>
                      {editing && editing.id === r.id ? "Editing..." : "Edit"}
                    </button>
                    {r.status === "open" ? (
                      <button type="button" className="btn btn-secondary btn-small" disabled={busyId === r.id} onClick={() => changeStatus(r, "closed")}>
                        Close (I found it)
                      </button>
                    ) : (
                      <button type="button" className="btn btn-secondary btn-small" disabled={busyId === r.id} onClick={() => changeStatus(r, "open")}>
                        Open again
                      </button>
                    )}
                    <button type="button" className="btn btn-danger btn-small" disabled={busyId === r.id} onClick={() => setAskDelete(r)}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <ConfirmDialog
        open={askDelete !== null}
        title="Delete this request?"
        message={askDelete ? `Your request for ${askDelete.quantityKg} kg of ${askDelete.crop} will be removed for good. To hide it for now, close it instead.` : ""}
        confirmText="Delete"
        danger
        busy={busyId !== null}
        onConfirm={handleDelete}
        onCancel={() => setAskDelete(null)}
      />
    </section>
  );
}

export default Requests;

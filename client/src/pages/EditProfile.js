// EditProfile.js: change my profile picture and my username, at /profile (added Dec 3).
// Farmers and buyers both have it. It opens from the account menu (top right) > "Edit profile".
//
// How it works:
//   1. The page starts with what App.js already knows about me (user.name, user.photoUrl).
//   2. "Choose picture" opens the file picker. photoService.makeProfilePhoto() cuts a square out of
//      the photo and makes it small (320 x 320 px) right here in the browser, and we show it.
//   3. "Save changes" sends ONE request: PATCH /api/profile with only what changed
//      ({ name }, { photo } or both). The server saves it (server/profile.js).
//   4. refreshUser() reads my profile again, so the top bar shows the new name and picture.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "../components/Avatar";
import { updateProfile } from "../services/profileService";
import { makeProfilePhoto } from "../services/photoService";

const MAX_NAME = 60;

function EditProfile({ user, refreshUser, notify }) {
  const [name, setName] = useState(user.name || "");
  // photo: undefined = not changed, null = removed, "data:image/jpeg;base64,..." = a new picture
  const [photo, setPhoto] = useState(undefined);
  const [error, setError] = useState("");
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = "Edit profile · AgosUgnayan";
  }, []);

  // What the round picture shows right now: the new one, none, or the saved one
  const shownPhoto = photo === undefined ? user.photoUrl : photo;
  const cleanName = name.trim().replace(/\s+/g, " ");
  const nameChanged = cleanName !== (user.name || "");
  const changed = nameChanged || photo !== undefined;

  // The person chose a file in the file picker
  async function handleFile(event) {
    const file = event.target.files[0];
    event.target.value = ""; // so choosing the SAME file again still works
    if (!file) return;
    setError("");
    try {
      setPhoto(await makeProfilePhoto(file));
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (cleanName.length < 2 || cleanName.length > MAX_NAME) {
      setNameError(`Your username must be 2 to ${MAX_NAME} characters.`);
      return;
    }
    // Send only what changed
    const changes = {};
    if (nameChanged) changes.name = cleanName;
    if (photo !== undefined) changes.photo = photo;
    setSaving(true);
    setError("");
    try {
      await updateProfile(changes); // PATCH /api/profile
      await refreshUser(); // the top bar and every page get the new name and picture
      setPhoto(undefined);
      notify("Your profile is saved.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="profile-edit-page">
      <div className="page-header">
        <div>
          <h1>Edit profile</h1>
          <p>Your picture and the name others see.</p>
        </div>
      </div>

      <form className="card profile-edit" onSubmit={handleSubmit} noValidate>
        {/* ---- The picture ---- */}
        <div className="profile-edit-photo">
          <Avatar name={cleanName || user.name} photoUrl={shownPhoto} size="xxl" />
          <div className="profile-edit-photo-actions">
            {/* A hidden file input and its <label>, which looks like a button: pressing it opens the file picker */}
            <input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" className="visually-hidden" onChange={handleFile} />
            <label className="btn btn-secondary" htmlFor="profile-photo">
              {shownPhoto ? "Change picture" : "Choose picture"}
            </label>
            {shownPhoto && (
              <button type="button" className="btn btn-ghost btn-danger-text" onClick={() => setPhoto(null)}>
                Remove picture
              </button>
            )}
            <p className="help">JPG, PNG or WebP, up to 5 MB. We cut it into a square.</p>
          </div>
        </div>

        {/* ---- The username ---- */}
        <div className="field">
          <label htmlFor="profile-name">Username</label>
          <input
            id="profile-name"
            autoComplete="name"
            maxLength={MAX_NAME}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameError("");
            }}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? "profile-name-error" : "profile-name-help"}
          />
          {nameError ? (
            <p id="profile-name-error" className="field-error">
              {nameError}
            </p>
          ) : (
            <p id="profile-name-help" className="help">
              Buyers and farmers see this name on your {user.role === "farmer" ? "listings, " : ""}orders and messages.
            </p>
          )}
        </div>

        {/* ---- Read-only facts (they can't change here) ---- */}
        <dl className="profile-edit-facts">
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Account type</dt>
            <dd>{user.role === "farmer" ? "Farmer" : "Buyer"}</dd>
          </div>
        </dl>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={!changed || saving}>
            {saving ? "Saving..." : "Save changes"}
          </button>
          <Link to="/" className="btn btn-ghost">
            Back to my dashboard
          </Link>
        </div>
      </form>
    </section>
  );
}

export default EditProfile;

// FollowButton.js: the "Follow" / "Following" button for a farmer (added Dec 3).
// Buyers see it on a listing's details page and on the farmer's profile.
// It calls POST /api/farmers/<id>/follow or DELETE /api/farmers/<id>/follow (farmersService.js).
// "following" is true when the buyer already follows this farmer; onChange tells the page the new value.
// Unfollowing first asks "Are you sure?", because the farmer leaves the buyer's Following page.
// "followingText" is the button's words while following: "✓ Following" by default, and
// "Unfollow" on the Following page (Dec 3, Juan's wording), where unfollowing is the only action.
import { useState } from "react";
import { followFarmer, unfollowFarmer } from "../services/farmersService";
import ConfirmDialog from "./ConfirmDialog";

function FollowButton({ farmerId, farmerName, following, onChange, notify, followingText = "✓ Following" }) {
  const [busy, setBusy] = useState(false);
  const [askUnfollow, setAskUnfollow] = useState(false);

  async function handleFollow() {
    setBusy(true);
    try {
      await followFarmer(farmerId);
      onChange(true);
      notify(`You follow ${farmerName} now. Their new crops show on your Following page.`);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleUnfollow() {
    setBusy(true);
    try {
      await unfollowFarmer(farmerId);
      setAskUnfollow(false);
      onChange(false);
      // "Undo" follows again in one click, in case it was a mistake
      notify(`You unfollowed ${farmerName}.`, "success", "Undo", async () => {
        try {
          await followFarmer(farmerId);
          onChange(true);
        } catch (err) {
          notify(err.message, "error");
        }
      });
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {following ? (
        // aria-pressed tells screen readers this is an on/off button that is "on"
        <button type="button" className="btn btn-secondary follow-btn is-following" aria-pressed="true" onClick={() => setAskUnfollow(true)} disabled={busy}>
          {followingText}
        </button>
      ) : (
        <button type="button" className="btn btn-primary follow-btn" aria-pressed="false" onClick={handleFollow} disabled={busy}>
          {busy ? "Following..." : "+ Follow"}
        </button>
      )}
      <ConfirmDialog
        open={askUnfollow}
        title={`Unfollow ${farmerName}?`}
        message="Their crops will no longer show on your Following page. You can follow them again anytime."
        confirmText="Unfollow"
        cancelText="Keep following"
        busy={busy}
        onConfirm={handleUnfollow}
        onCancel={() => setAskUnfollow(false)}
      />
    </>
  );
}

export default FollowButton;

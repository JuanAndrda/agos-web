// ConfirmDialog.js: a "Are you sure?" box (a modal) that we show BEFORE an action that is hard to undo,
// like logging out, deleting a listing, or cancelling an order. This follows the usability rule
// "error prevention": one wrong click should not delete something by accident.
//
// We use the browser's own <dialog> element. When we call showModal() it:
//   - darkens the page behind it, so the person can only answer the question
//   - keeps the keyboard (Tab) inside the box
//   - closes when the person presses Esc (that counts as "Cancel")
//
// How a page uses it:
//   <ConfirmDialog open={...} title="Delete listing?" message="..." confirmText="Delete"
//                  danger onConfirm={...} onCancel={...} />
// "icon" changes the round sign at the top (like "i"), "wide" makes the box wider for details.
// Leave out confirmText to show an information box with only one button (cancelText, like "OK").
import { useEffect, useRef } from "react";

function ConfirmDialog({ open, title, message, confirmText, cancelText = "Cancel", danger = false, busy = false, icon, wide = false, onConfirm, onCancel }) {
  // useRef gives us the real <dialog> element on the page, so we can call showModal() and close() on it
  const dialogRef = useRef(null);

  // Every time "open" changes, open or close the real dialog
  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start on the safe button (Cancel/Close), not on the first link inside the message
      const safe = dialog.querySelector(".confirm-actions .btn-secondary");
      if (safe) safe.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Esc fires the "cancel" event. We stop the browser from closing it by itself and let the page
  // decide (it sets open to false). While the action is running (busy), Esc does nothing.
  function handleEsc(event) {
    event.preventDefault();
    if (!busy) onCancel();
  }

  // A click on the dark area outside the white box also means "Cancel"
  function handleBackdropClick(event) {
    if (event.target === dialogRef.current && !busy) onCancel();
  }

  return (
    <dialog
      ref={dialogRef}
      className={wide ? "confirm-dialog confirm-dialog-wide" : "confirm-dialog"}
      onCancel={handleEsc}
      onClick={handleBackdropClick}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
    >
      <div className="confirm-box">
        <span className={danger ? "confirm-icon confirm-icon-danger" : "confirm-icon"} aria-hidden="true">
          {icon || (danger ? "!" : "?")}
        </span>
        <h2 id="confirm-title">{title}</h2>
        <div id="confirm-message" className="confirm-message">
          {message}
        </div>
        <div className="confirm-actions">
          {/* "autoFocus" on Cancel: if the person presses Enter by habit, nothing bad happens */}
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy} autoFocus>
            {cancelText}
          </button>
          {/* No confirmText = an information box: only the close button shows */}
          {confirmText && (
            <button
              type="button"
              className={danger ? "btn btn-danger-solid" : "btn btn-primary"}
              onClick={onConfirm}
              disabled={busy}
            >
              {busy ? "Please wait..." : confirmText}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

export default ConfirmDialog;

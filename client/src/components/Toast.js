// Toast.js: the small message box that pops up at the bottom of the screen after an action, like
// "Your Tomato listing is deleted." It follows the usability rule "visibility of system status":
// the person always sees that their click worked (or why it didn't), even if they scrolled down.
//
// App.js keeps the message in state and gives every page a notify() function to show one.
// "toast" looks like: { text: "...", type: "success" or "error", actionText: "Undo", onAction: function }
// The action (like Undo) is optional. The message hides by itself after a few seconds.
import { useEffect } from "react";

function Toast({ toast, onClose }) {
  // Start a timer each time a new message comes. 5 seconds, or 8 when there is an Undo button
  // (more time to change your mind). The "return" stops the old timer if a newer message comes.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onClose, toast.actionText ? 8000 : 5000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]); // [toast] = start again only when a NEW message comes

  if (!toast) return null;

  function handleAction() {
    toast.onAction();
    onClose();
  }

  return (
    // role="alert" for errors (read out right away), role="status" for good news (read out politely)
    <div className={`toast toast-${toast.type}`} role={toast.type === "error" ? "alert" : "status"}>
      <span className="toast-icon" aria-hidden="true">
        {toast.type === "error" ? "!" : "✓"}
      </span>
      <p className="toast-text">{toast.text}</p>
      {toast.actionText && (
        <button type="button" className="toast-action" onClick={handleAction}>
          {toast.actionText}
        </button>
      )}
      <button type="button" className="toast-close" onClick={onClose} aria-label="Close message">
        ×
      </button>
    </div>
  );
}

export default Toast;

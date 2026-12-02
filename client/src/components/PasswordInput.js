// PasswordInput.js: a password box with an eye button. Press the eye to SEE what you typed (to catch
// typing mistakes), press it again to hide it. Used on Log in and Create account.
// The trick: a password box is just <input type="password">. Changing it to type="text" shows the letters.
// All the other props (id, value, onChange, autoComplete, aria-...) are passed straight to the <input>
// with {...inputProps}, so it works exactly like a normal input.
import { useState } from "react";

function PasswordInput(inputProps) {
  const [shown, setShown] = useState(false);

  return (
    <div className="password-box">
      <input {...inputProps} type={shown ? "text" : "password"} />
      <button
        type="button" // "button", so pressing it never sends the form
        className="password-toggle"
        onClick={() => setShown(!shown)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        title={shown ? "Hide password" : "Show password"}
      >
        {/* An eye drawn with SVG lines. When the password is shown, a line crosses the eye out. */}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </div>
  );
}

export default PasswordInput;

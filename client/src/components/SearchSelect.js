// SearchSelect.js: a drop-down you can TYPE in, for lists that are too long to scroll, like the
// 44 towns of Iloilo. Type "pot" and only "Pototan" is left. It is the same idea as CropPicker.js
// (and uses the same look from App.css), but for a plain list of names without prices or groups.
// Short lists (Category, Sort by, Status) stay normal <select> boxes: typing doesn't help there.
//
// How a form uses it:
//   <SearchSelect id="town" options={TOWNS} value={form.town} onChange={(town) => ...}
//                 placeholder="Type your town" emptyLabel="All towns" />
// "emptyLabel" is optional: when it is given, the list starts with that choice, and choosing it
// gives back "" (the Marketplace uses it for "All towns").
// It works with the mouse, touch and the keyboard (arrow keys, Enter, Escape).
import { useEffect, useState } from "react";

function SearchSelect({ id, options, value, onChange, placeholder, emptyLabel, disabled, invalid, describedBy }) {
  const [open, setOpen] = useState(false); // is the list showing?
  const [query, setQuery] = useState(""); // what the person typed
  const [activeIndex, setActiveIndex] = useState(0); // the row the arrow keys are on

  // 1. Keep the names that contain the typed letters; names that START with them come first
  const text = query.trim().toLowerCase();
  const matches = options.filter((name) => name.toLowerCase().includes(text));
  if (text) {
    matches.sort((a, b) => (a.toLowerCase().startsWith(text) ? 0 : 1) - (b.toLowerCase().startsWith(text) ? 0 : 1));
  }
  // 2. The rows on screen. The "All towns" row only shows when nothing is typed.
  //    Each row is { label, value }: the empty choice has the value "".
  const rows = [];
  if (emptyLabel && !text) rows.push({ label: emptyLabel, value: "" });
  for (const name of matches) rows.push({ label: name, value: name });

  // When the arrow keys move, scroll the list so the highlighted row can be seen
  useEffect(() => {
    if (!open) return;
    const row = document.getElementById(`${id}-option-${activeIndex}`);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, id]);

  function openList() {
    setQuery(""); // start with every name
    // Start the highlight on the chosen name, so Enter keeps it
    const allRows = emptyLabel ? ["", ...options] : options;
    const index = allRows.indexOf(value);
    setActiveIndex(index >= 0 ? index : 0);
    setOpen(true);
  }

  function closeList() {
    setOpen(false);
    setQuery("");
  }

  function choose(row) {
    onChange(row.value); // tell the form
    closeList();
  }

  function handleTyping(event) {
    setQuery(event.target.value);
    setActiveIndex(0); // the list changed, so highlight the first match
    setOpen(true);
  }

  // Keyboard: Down/Up move the highlight, Enter chooses it, Escape closes the list
  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault(); // don't scroll the page
      if (!open) return openList();
      setActiveIndex(Math.min(activeIndex + 1, rows.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(activeIndex - 1, 0));
    } else if (event.key === "Enter" && open) {
      event.preventDefault(); // Enter would submit the whole form
      if (rows[activeIndex]) choose(rows[activeIndex]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeList();
    }
  }

  // Close the list when the cursor leaves (Tab key, or a click somewhere else).
  // If the person typed a whole name exactly (like "oton"), we choose it for them.
  function handleBlur(event) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    const exact = options.find((name) => name.toLowerCase() === text);
    if (exact && exact !== value) onChange(exact);
    closeList();
  }

  // The ▾ button opens or closes the list, and puts the cursor in the box
  function toggleList() {
    if (open) {
      closeList();
    } else {
      openList();
      document.getElementById(id).focus();
    }
  }

  const listId = `${id}-list`;
  // What the box shows when the list is closed: the chosen name, or the "All towns" text
  const shownValue = value || (emptyLabel ? emptyLabel : "");

  return (
    <div className="crop-picker" onBlur={handleBlur}>
      <div className="crop-picker-box">
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && rows.length > 0 ? `${id}-option-${activeIndex}` : undefined}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          // While the list is open the box shows what you type; when closed, the chosen name
          value={open ? query : shownValue}
          placeholder={open && shownValue ? shownValue : placeholder}
          onChange={handleTyping}
          onFocus={openList}
          onClick={() => !open && openList()}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          maxLength={40}
        />
        <button
          type="button"
          className="crop-picker-toggle"
          tabIndex={-1}
          aria-label={open ? "Close the list" : "Open the list"}
          onMouseDown={(event) => event.preventDefault()} // keep the cursor in the box
          onClick={toggleList}
          disabled={disabled}
        >
          {open ? "▴" : "▾"}
        </button>
      </div>

      {open && (
        // onMouseDown preventDefault: clicking a row must not take the cursor out of the box
        // first, or the list would close before the click counts
        <div id={listId} className="crop-picker-list" role="listbox" onMouseDown={(event) => event.preventDefault()}>
          {rows.map((row, number) => (
            <div
              key={row.label}
              id={`${id}-option-${number}`}
              role="option"
              aria-selected={row.value === value}
              className={`crop-option${number === activeIndex ? " active" : ""}${row.value === value ? " chosen" : ""}`}
              onClick={() => choose(row)}
              onMouseMove={() => number !== activeIndex && setActiveIndex(number)}
            >
              <span className="crop-option-name">
                {row.value === value ? "✓ " : ""}
                {row.label}
              </span>
            </div>
          ))}
          {rows.length === 0 && <p className="crop-picker-empty">Nothing matches "{query.trim()}". Try fewer letters.</p>}
        </div>
      )}
    </div>
  );
}

export default SearchSelect;

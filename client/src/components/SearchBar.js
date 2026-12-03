// SearchBar.js: a search box. Used on Market Prices and the Marketplace.
// Dec 3: it fills the whole width, with a magnifying glass on the left and "Search" inside.
// The label is still there for screen readers (visually-hidden), so the box keeps its name.
// If the page gives us onSubmit, we show a Search button; otherwise the page filters as you type.
// "id" connects the <label> to the <input>, so clicking the label puts the cursor in the box.
function SearchBar({ id, label, value, onChange, onSubmit, placeholder = "Search" }) {
  function handleSubmit(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (onSubmit) onSubmit();
  }

  return (
    <form className="search-bar" role="search" onSubmit={handleSubmit}>
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      <div className="search-row">
        <span className="search-field">
          {/* The magnifying glass, drawn with SVG. aria-hidden: it is only a picture. */}
          <svg className="search-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <input id={id} type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} maxLength={50} />
        </span>
        {onSubmit && (
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        )}
      </div>
    </form>
  );
}

export default SearchBar;

// Logo.js: our logo, the same picture as the AgosUgnayan app's icon (a basket with two leaves).
// The image file is in client/public/icons/logo.png. Files in "public" are served as they are,
// so "/icons/logo.png" works on every page. alt="" because the name "AgosUgnayan" is always
// written next to it, so a screen reader doesn't need to read it twice.
function Logo({ size = 32 }) {
  return <img className="logo" src="/icons/logo.png" width={size} height={size} alt="" />;
}

export default Logo;

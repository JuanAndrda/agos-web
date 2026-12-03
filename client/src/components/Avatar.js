// Avatar.js: the round picture of a person (added Dec 3).
// If the person has a profile picture (photoUrl), it shows the picture. If not, or if the picture
// can't load, it shows their initials, like "AR" for Ana Reyes.
// size: "" (34 px), "lg" (44 px), "xl" (72 px) or "xxl" (120 px, the Edit profile page).
import { useState } from "react";

// "Ana Reyes" -> "AR". One-word names give one letter.
export function initials(name) {
  const letters = (name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
  return letters || "?";
}

function Avatar({ name, photoUrl, size = "" }) {
  const [broken, setBroken] = useState(""); // the address that failed to load, if any
  const className = size ? `avatar avatar-${size}` : "avatar";
  const showPhoto = photoUrl && broken !== photoUrl;
  return (
    <span className={className} aria-hidden="true">
      {showPhoto ? <img src={photoUrl} alt="" loading="lazy" onError={() => setBroken(photoUrl)} /> : initials(name)}
    </span>
  );
}

export default Avatar;

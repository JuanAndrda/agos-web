// kilos.js: the ONE rule for kilos, used by listings, orders, offers and requests (Dec 3).
//
// Kilos may have decimals now, like 1.5 kg, 2.25 kg or 0.75 kg, but at most 2 decimal places
// (so 0.333 kg is not allowed). Why only 2? Computers store decimals a tiny bit off
// (0.1 + 0.2 = 0.30000000000000004), so we always ROUND to 2 places after adding or subtracting
// kilos. Then the stock never becomes a strange number like 4.999999999 kg.

// Is this a good number of kilos? More than 0, at most "max", and at most 2 decimal places.
export function isKilos(value, max = 100000) {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (value <= 0 || value > max) return false;
  const hundredths = value * 100; // 1.25 kg -> 125 hundredths
  return Math.abs(hundredths - Math.round(hundredths)) < 1e-6; // a whole number of hundredths
}

// The error message for a wrong number of kilos (the same words everywhere)
export const KILOS_ERROR = "Enter kilos more than 0, with at most 2 decimal places (like 1.5 or 2.25).";

// Rounds kilos (or pesos) to 2 decimal places: roundTwo(12.3 - 12) = 0.3, not 0.3000000000000007
export function roundTwo(value) {
  return Math.round(value * 100) / 100;
}

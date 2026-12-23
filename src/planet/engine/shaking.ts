/**
 * Intensity at a distance from the hypocentre: Allen, Wald and Worden (2012), "Intensity attenuation
 * for active crustal regions", Journal of Seismology 16, 409 to 433, hypocentral-distance form.
 */
export function intensity(magnitude: number, hypocentralKm: number) {
  const rm = -0.209 + 2.042 * Math.exp(magnitude - 5);
  return 2.085 + 1.428 * magnitude - 1.402 * Math.log(Math.sqrt(hypocentralKm ** 2 + rm ** 2)) + (hypocentralKm > 50 ? 0.078 * Math.log(hypocentralKm / 50) : 0);
}
/** Distance along the surface at which shaking falls to `mmi`, in km, or 0 if it never gets there. */
export function reach(magnitude: number, depth: number, mmi: number) {
  if (intensity(magnitude, Math.max(depth, 1)) < mmi) return 0;
  let lo = 0, hi = 3000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (intensity(magnitude, Math.hypot(mid, Math.max(depth, 1))) >= mmi) lo = mid; else hi = mid;
  }
  return lo;
}
export const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

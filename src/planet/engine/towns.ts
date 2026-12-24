import { type LonLat, km } from "./geo.js";
import { REGION } from "./wire.js";

/** `code` is the country, or the state or province where the country is the US or Canada: "TR", "US-GA", "CA-ON". */
/** `near` names a larger neighbour where a bigger town in the same country or state has the same name. */
export interface Town { name: string; code: string; at: LonLat; near?: string }

const LETTERS: Record<string, string> = { ı: "i", ł: "l", ø: "o", đ: "d", ð: "d", þ: "th", ß: "ss", æ: "ae", œ: "oe", ə: "e" };
/** How a name is compared: no accents, no capitals, no punctuation, so "Sao Paulo" finds São Paulo. */
export const fold = (s: string) => s.normalize("NFKD").replace(/[\p{M}'’‘ʻʼʿ`]/gu, "").toLowerCase().replace(/[ıłøđðþßæœə]/g, (c) => LETTERS[c]).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

let names: Intl.DisplayNames | undefined;
export const regionName = (code: string) => REGION[code] ?? (names ??= new Intl.DisplayNames(["en"], { type: "region", style: "short", fallback: "code" })).of(code)!;
/** "İzmir, Türkiye", "Rome, Georgia", and "Singapore" once. */
export const label = ({ name, code }: Pick<Town, "name" | "code">) => { const where = regionName(code); return code === "US-DC" || (code.length === 2 && fold(where) === fold(name)) ? where : `${name}, ${where}`; };

/**
 * Towns of 15,000 people or more, biggest first, from public/data/towns.txt.gz. A line holds a town's name, code,
 * longitude and latitude, a larger neighbour if it needs one to be told apart, a tab and the name folded where folding changes it, then other spellings, each behind a vertical tab.
 * The text is searched as it is, so there is nothing to unpack.
 */
export class Towns {
  private readonly text: string;
  private readonly low: string;
  constructor(text: string) {
    this.text = `\n${text}`;
    // İ is the one letter that grows when it is made small, and both texts must keep step.
    this.low = this.text.replaceAll("İ", "I").toLowerCase();
  }
  private line(at: number): Town {
    const from = this.text.lastIndexOf("\n", at) + 1, [name, code, lon, lat, near] = this.text.slice(from, this.text.indexOf("\n", from)).split(/[\t\v]/)[0].split("|");
    return { name, code, at: [+lon, +lat], ...(near && { near }) };
  }
  /** Whole names first, then beginnings, then later words, and a town's own name before its others. After a comma comes the country or state. */
  find(asked: string, most = 6): Town[] {
    const [what, ...rest] = asked.split(","), q = fold(what), where = fold(rest.join(" ")), out = new Map<string, Town>(), low = this.low;
    if (!q || /^[a-z]$/.test(q)) return [];
    for (const key of [`\n${q}|`, `\t${q}\v`, `\t${q}\n`, `\v${q}\v`, `\v${q}\n`, `\n${q}`, `\t${q}`, `\v${q}`, ` ${q}`])
      for (let at = low.indexOf(key); at >= 0 && out.size < most; at = low.indexOf(key, at + 1)) {
        // A later word counts only in the town's own name. Old and foreign names would bring in too much.
        if (key[0] === " " && low.lastIndexOf("\v", at) > low.lastIndexOf("\n", at)) continue;
        const t = this.line(at + (key[0] === "\n" ? 1 : 0)), code = t.code.toLowerCase();
        if (where && ![regionName(t.code), regionName(t.code.slice(0, 2)), code.slice(-2), code.slice(0, 2)].some((r) => fold(r).startsWith(where))) continue;
        out.set(t.at.join(), t);
      }
    return [...out.values()];
  }
  *all(): Generator<Town> { for (let at = 1; at < this.text.length; at = this.text.indexOf("\n", at) + 1) yield this.line(at); }
  /** The town closest to a point, and how far off it is. */
  near(at: LonLat): { town: Town; km: number } | null {
    let best: Town | null = null, least = Infinity;
    for (const t of this.all()) { if (Math.abs(t.at[1] - at[1]) * 111 > least) continue; const d = km(at, t.at); if (d < least) { least = d; best = t; } }
    return best && { town: best, km: least };
  }
  /** The largest town within 20 km that shares the nearest one's country, which is the name people there would give. */
  around(at: LonLat): Town | null {
    const near = this.near(at);
    if (near) for (const t of this.all()) if (t.code === near.town.code && km(at, t.at) < 20) return t;
    return near && near.km < 60 ? near.town : null;
  }
}

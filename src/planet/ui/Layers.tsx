/** @jsxImportSource ./jsx */
import type { Layer, Reading } from "../engine/live";
import type { Readings } from "../stage";

export const LAYERS: Layer[] = ["clouds", "lightning", "aurora", "satellites", "aircraft", "ships", "ash", "launches"];
const clock = (t: number) => `${new Date(t).toISOString().slice(11, 16)} UTC`;
const many = (n: number) => n.toLocaleString("en");
const TELL: { [L in Layer]: [name: string, say: (r: Reading<L>) => string] } = {
  clouds: ["Clouds", (r) => `Infrared satellite picture from ${clock(r.at)}. EUMETSAT`],
  lightning: ["Lightning", (r) => `Flashes around ${clock(r.at)}. No cover from 65 to 110 east. EUMETSAT, NOAA`],
  aurora: ["Aurora", (r) => `Forecast for ${clock(r.at)}, best chance ${Math.round(r.count / 2.55)}%. NOAA`],
  satellites: ["Satellites", (r) => `${many(r.count)} of the brightest, trailing their last 8 minutes. CelesTrak`],
  aircraft: ["Military and state aircraft", (r) => `${many(r.count)} in the air and broadcasting at ${clock(r.at)}. adsb.lol`],
  ships: ["Ships", (r) => `${many(r.count)} cargo, tanker and passenger ships off ${r.data.some((s) => s.at[0] < 15) ? "Norway and Finland. Kystverket, Fintraffic" : "Finland. Fintraffic. The Norwegian service did not answer"}`],
  ash: ["Volcanic ash", (r) => `${many(r.count)} areas from ${new Set(r.data.map((a) => a.volcano)).size} volcanoes. NOAA`],
  launches: ["Rocket launches", (r) => `${many(r.count)} in the next two weeks. The Space Devs`],
};
interface Props { readings: Readings; shown: Set<Layer>; live: boolean; heat: boolean; embers: { to: number; files: { satellite: string; detections: number }[] } | null; onHeat: (on: boolean) => void; onShown: (s: Set<Layer>) => void }

export function LayerList({ readings, shown, live, heat, embers, onHeat, onShown }: Props) {
  const flip = (l: Layer) => { const s = new Set(shown); if (!s.delete(l)) s.add(l); onShown(s); };
  const row = (key: string, on: boolean, name: string, say: string, act: () => void) => <li key={key}><button aria-pressed={on} onClick={act}><strong>{name}</strong><i>{on ? "On" : "Off"}</i><span>{say}</span></button></li>;
  return (
    <>
      <p className="quiet">{live ? "The world as it is now. Point at or tap anything to see what it is." : "These show the present, so they wait until the clock is back at now."}</p>
      <ul className="layers">
        {LAYERS.map((l) => { const r = readings[l], [name, say] = TELL[l] as [string, (r: Reading) => string]; return row(l, shown.has(l), name, r ? say(r) : r === null ? "The source did not answer." : "Reading.", () => flip(l)); })}
        {embers && row("heat", heat, "Satellite heat", `Heat seen by ${embers.files.filter((f) => f.detections).map((f) => f.satellite).join(" and ")} in the 24 hours before ${new Date(embers.to).toUTCString().slice(5, 16)}. Not every one is a fire. NASA FIRMS`, () => onHeat(!heat))}
      </ul>
    </>
  );
}

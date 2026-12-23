import type { LonLat } from "./geo.js";

export type Source = "usgs" | "gdacs" | "nws" | "eccc";
export type Hazard = "earthquake" | "cyclone" | "flood" | "volcano" | "wildfire" | "drought" | "storm" | "winter" | "wind" | "heat" | "cold";

export const ISSUER: Record<Source, { short: string; long: string }> = {
  usgs: { short: "USGS", long: "U.S. Geological Survey" },
  gdacs: { short: "GDACS", long: "Global Disaster Alert and Coordination System" },
  nws: { short: "NWS", long: "U.S. National Weather Service" },
  eccc: { short: "ECCC", long: "Environment and Climate Change Canada" },
};

/** One issuer's record of one event, in the issuer's own terms. */
export interface Report {
  key: string;
  source: Source;
  id: string;
  hazard: Hazard;
  title: string;
  /** The public record a reader can open. */
  url: string;
  start: number;
  end: number | null;
  updated: number;
  /** The issuer still lists this as in force. Earthquakes are instants, so always false. */
  current: boolean;
  at: LonLat | null;
  rings?: LonLat[][];
  /** NWS zone codes for alerts issued without a polygon. */
  zones?: string[];
  place: string;
  /** The issuer's own level, in its own words. */
  level: string | null;
  /** Position of that level on the issuer's scale: 0 lowest, 3 highest. */
  step: number | null;
  magnitude?: number;
  magnitudeType?: string;
  depth?: number;
  reviewed?: boolean;
  /** Every catalogue id the issuer ties to this event. */
  aliases?: string[];
  tsunami?: boolean;
  felt?: number;
  windKmh?: number;
  name?: string;
  severity?: string;
  affected?: string[];
  areaKm2?: number;
  episode?: number;
  upstream?: string;
  text?: string;
  advice?: string;
}

/** People inside each band of harm, strongest band last. */
export interface Exposure {
  method: "shaking" | "wind" | "warned area" | "radius";
  bands: { label: string; people: number; weight: number }[];
  /** What the bands rest on, for the page to state. */
  basis: string;
}

export interface TrackPoint { at: LonLat; time: number; windKmh: number | null; forecast: boolean }
export interface CycloneShape {
  track: TrackPoint[];
  /** Areas the storm's winds cover, from the issuer. */
  winds: { kmh: number; rings: LonLat[][] }[];
  cone: LonLat[][];
}
export interface ShakeShape {
  contours: { mmi: number; lines: LonLat[][] }[];
  maxMmi: number | null;
  /** People at each intensity as USGS PAGER counts them, index 0 is intensity I. */
  pager: number[] | null;
  url: string;
}
export type Extras = Record<string, { cyclone?: CycloneShape; shake?: ShakeShape }>;

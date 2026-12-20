import { apiUrl, readJson } from "./api";
import demo from "./demo.json";
import { create } from "zustand";
export const names = [
  "Jaipur",
  "Shahpura",
  "Kotputli",
  "Behror",
  "Neemrana",
  "Gurugram",
  "Delhi",
];
export const cities = names.map(
  (n, i) =>
    n + [" (RJ)", " (RJ)", " (RJ)", " (RJ)", " (RJ)", " (HR)", " (NCR)"][i],
);
type Evidence = {
  source?: string;
  risk?: number | null;
  samples?: number;
  low_visibility_frequency?: number | null;
  vis: number | null;
};
export type Weather = Evidence & {
  time: string;
  temp: number | null;
  humidity: number | null;
  wind: number | null;
  direction: number | null;
  dew: number | null;
  rain: number | null;
  cloud: number | null;
  vis: number | null;
};
export type Option = {
  time: string;
  arrival: string[];
  readings: Weather[];
  sources?: string[];
  segments: (Evidence & { index: number })[];
  minimum: number | null;
  risk: number | null;
  dense: number | null;
  coverage: number;
};
export type Provider = "google" | "open";
export type Place = {
  searchText?: string;
  provider: Provider | "pin";
  id: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
  kind?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: "hi" | "en";
  attributions?: { provider: string; providerUri: string }[];
};
export type Pair = [Place, Place];
export type Route = {
  corridor?: string;
  provider?: Provider | "demo";
  labels?: string[];
  warnings?: string[];
  alternatives?: {
    km: number;
    minutes: number;
    description: string;
    line: number[][];
  }[];
  options: Option[];
  line: number[][];
  stops: number[];
  minutes: number;
  km: number;
  fetched: number;
  source: string;
  recommended: number | null;
};
export const initial: Route = demo;
export const useView = create<{
  layer: string;
  setLayer: (layer: string) => void;
}>((set) => ({ layer: "Fog Density", setLayer: (layer) => set({ layer }) }));
export const color = (v: number | null) =>
  v == null
    ? "#909ba4"
    : v < 200
      ? "#ff5246"
      : v < 500
        ? "#ffa43d"
        : v <= 1000
          ? "#ffdb58"
          : "#59df88";
export const visibility = (v: number | null) =>
  v == null
    ? "Unknown"
    : v >= 1000
      ? +(v / 1000).toFixed(1) + " km"
      : Math.round(v) + " m";
export const condition = (v: number | null) =>
  v == null
    ? "Unknown"
    : v < 150
      ? "Critical Fog"
      : v < 200
        ? "Dense Fog"
        : v < 350
          ? "Fog"
          : v < 500
            ? "Moderate Fog"
            : v <= 1500
              ? "Light Mist"
              : "Clear";
export const time = (s: string) => s.slice(11, 16);
export const ist = (ms = Date.now()) =>
  new Date(ms + 19800000).toISOString().slice(0, 16);
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(27000)])
      : AbortSignal.timeout(27000),
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!res.ok) {
    const e = await readJson(res);
    throw Error(
      typeof e?.detail === "string"
        ? e.detail
        : e?.detail?.[0]?.msg || "Request failed",
    );
  }
  return readJson(res);
}

export function riskColor(r: Evidence) {
  if (!r.source || r.source === "Simulation") return color(r.vis);
  return r.risk == null
    ? "#909ba4"
    : r.risk >= 77
      ? "#ff5246"
      : r.risk >= 47
        ? "#ffa43d"
        : r.risk >= 23
          ? "#ffdb58"
          : "#59df88";
}
export function outlook(o: Option) {
  const sources = o.sources?.join(" + ") || "";
  return sources.includes("Historical")
    ? sources + " · high uncertainty"
    : sources.includes("Extended")
      ? sources + " · increased uncertainty"
      : sources;
}
export const readingLabel = (r: Evidence) =>
  r.source === "Historical estimate"
    ? "Historical risk " + r.risk + "/100"
    : visibility(r.vis);

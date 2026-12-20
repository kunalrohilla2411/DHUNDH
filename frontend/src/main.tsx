import { readingLabel, outlook } from "./model";
import { readJson } from "./api";
import RouteProfile from "./RouteProfile";
import { PlaceInput, demoPlace, pin, resolvePlace, storable } from "./Places";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  CloudFog,
  Droplet,
  Wind,
  Eye,
  Thermometer,
  TriangleAlert,
  Search,
  Bell,
  ArrowUpDown,
  CircleDot,
  Play,
  Pause,
  RotateCcw,
  Bookmark,
  X,
  Info,
  LoaderCircle,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import { AuthGate, signInPage } from "./AuthGate";
import UserMenu from "./Profile";
import {
  account,
  list as stored,
  saveList,
  request as privateRequest,
  temp,
  unit,
} from "./auth";
import RoadMap from "./Map";
import Chart from "./Chart";
import {
  names,
  type Pair,
  type Place,
  type Provider,
  api,
  initial,
  ist,
  time,
  visibility,
  condition,
  color,
  type Weather,
  type Route,
} from "./model";
const tabs = [
  "Explore",
  "Route Intelligence",
  "Forecast",
  "Community Reports",
  "Saved Routes",
];
const base = {
  start: 0,
  end: 6,
  departure: "2026-12-18T05:30",
  vehicle: "SUV / Car",
  demo: true,
};
type Trip = typeof base & {
  provider?: Provider;
  endpoints?: Pair;
  alternative?: number;
};
function endpoints(q: Trip): Pair {
  return q.endpoints || [demoPlace(q.start), demoPlace(q.end)];
}
type Report = {
  corridor?: string;
  location: number;
  category: string;
  condition: string;
  description: string;
  timestamp: number;
  source: string;
};
const samples = [
  {
    location: 4,
    category: "200–500 m",
    condition: "Fog",
    description: "Fog thickening, visibility ~300m",
    timestamp: Date.now() / 1000 - 480,
    source: "Simulation",
  },
  {
    location: 2,
    category: "<100 m",
    condition: "Fog",
    description: "Visibility <100m, slow moving traffic",
    timestamp: Date.now() / 1000 - 840,
    source: "Simulation",
  },
];
const disclaimer =
  "Weather estimates only. Actual road visibility may vary. Follow official advisories and road conditions.";
const departureHint = "Choose a future departure within 45 days (IST)";
function limits(now: number) {
  return { min: ist(now + 60000), max: ist(now + 45 * 86400000) };
}
function validDeparture(value: string) {
  const { min, max } = limits(Date.now());
  return value >= min && value <= max;
}
function Forecast({
  departure,
  demo,
  id,
  route,
}: {
  departure: string;
  demo: boolean;
  id: number;
  route: Route;
}) {
  const places = demo ? names : route.labels!;
  const [a, A] = useState(id),
    [b, B] = useState(id === places.length - 1 ? 0 : places.length - 1);
  function useRows(i: number) {
    return useQuery({
      queryKey: ["forecast", i, demo, route.line[route.stops[i]]],
      queryFn: () =>
        api<{ rows: Weather[]; source: string; fetched: number }>(
          demo
            ? "forecast?location=" + i + "&demo_mode=true"
            : "forecast/point?lng=" +
                route.line[route.stops[i]][0] +
                "&lat=" +
                route.line[route.stops[i]][1],
        ),
      staleTime: 60000,
    });
  }
  const first = useRows(a),
    second = useRows(b);
  return (
    <div className="compare">
      {[first, second].map(({ data, error }, k) => {
        const rows =
          data?.rows
            .filter((r) => demo || r.time >= departure.slice(0, 13))
            .slice(0, 24) ?? [];
        return (
          <div key={k}>
            <select
              value={k ? b : a}
              onChange={(e) => (k ? B : A)(+e.target.value)}
            >
              {places.map((n, i) => (
                <option value={i} key={n}>
                  {n}
                </option>
              ))}
            </select>
            <p>
              {error
                ? error.message
                : data
                  ? !demo && !rows.length
                    ? "Forecast unavailable for this departure"
                    : data.source +
                      (demo
                        ? ""
                        : " · hourly forecast · higher uncertainty after day 7") +
                      (demo
                        ? " • Dec 18"
                        : " • fetched " + ist(data.fetched * 1000) + " IST")
                  : "Loading forecast…"}
            </p>
            <svg viewBox="0 0 240 54">
              {rows.map((r, i) => (
                <rect
                  key={i}
                  x={10 * i}
                  y={52 - Math.min(50, (r.vis ?? 0) / 250)}
                  width="8"
                  height={Math.min(50, (r.vis ?? 0) / 250)}
                  fill={color(r.vis)}
                >
                  <title>
                    {time(r.time)} • {visibility(r.vis)}
                  </title>
                </rect>
              ))}
            </svg>
            <table>
              <thead>
                <tr>
                  <th>IST</th>
                  <th>Visibility</th>
                  <th>°{unit()}</th>
                  <th>RH %</th>
                  <th>km/h</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.time}>
                    <td>{time(r.time)}</td>
                    <td style={{ color: color(r.vis) }}>{visibility(r.vis)}</td>
                    <td>{temp(r.temp)}</td>
                    <td>{r.humidity ?? "—"}</td>
                    <td>{r.wind ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
function App() {
  const [clock, tick] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  const config = useQuery({
    queryKey: ["providers"],
    queryFn: () => api<{ google: boolean; demoKey?: boolean }>("places/config"),
    staleTime: Infinity,
    retry: 1,
  });
  const [useOpen, setUseOpen] = useState(false);
  const privateKey = !!config.data?.demoKey;
  const provider: Provider =
    !useOpen &&
    (privateKey || import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim()) &&
    config.data?.google
      ? "google"
      : "open";
  const [picking, setPicking] = useState<number | null>(null),
    [empty, setEmpty] = useState([false, false]);
  const pending = useRef<AbortController | null>(null);
  const [failed, setFailed] = useState<Trip | null>(null);
  const [form, setForm] = useState<Trip>({
      ...base,
      vehicle: account?.profile.vehicle || base.vehicle,
    }),
    [trip, setTrip] = useState<Trip>(base),
    [route, setRoute] = useState<Route>(initial),
    [index, setIndex] = useState(5),
    [selected, setSelected] = useState(2),
    [page, setPage] = useState(1),
    [dialog, setDialog] = useState(""),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [detail, setDetail] = useState(false),
    [filter, setFilter] = useState(-1);
  const [saved, setSaved] = useState<(Trip & { name: string })[]>(() =>
    stored("journeys"),
  );
  const [progress, setProgress] = useState<number | null>(null),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [follow, setFollow] = useState(false);
  const { min, max } = limits(clock);
  const date = form.departure.slice(0, 10);
  function selectDeparture(value: string) {
    if (!form.demo && !validDeparture(value)) {
      setError(departureHint);
      return;
    }
    setError("");
    setForm({ ...form, departure: value });
  }
  const request = useRef(0);
  const ids = route.stops.map((_, i) =>
      trip.demo ? trip.start + Math.sign(trip.end - trip.start) * i : i,
    ),
    o = route.options[index],
    w = o.readings[selected],
    labels = trip.demo ? ids.map((id) => names[id]) : route.labels!,
    city = labels[selected],
    title = labels[0] + " → " + labels.at(-1),
    best = route.recommended,
    sim = progress != null;
  const reportNames = trip.demo ? names : labels;
  const corridor = route.corridor || "demo";
  const reports = useQuery({
    queryKey: ["reports"],
    queryFn: () => api<Report[]>("reports"),
    refetchInterval: 60000,
    retry: 1,
  });
  const list = [
      ...(reports.data || []).filter(
        (r) =>
          (r.corridor || "demo") === corridor &&
          clock / 1000 - r.timestamp < 7200,
      ),
      ...(trip.demo ? samples : []),
    ],
    critical = o.readings.findIndex((r) => r.vis === o.minimum),
    worstSegment = o.segments.find((s) => s.vis === o.minimum),
    nearestStop = worstSegment
      ? route.stops.reduce(
          (prev, j, i) =>
            Math.abs(j - worstSegment.index) <
            Math.abs(route.stops[prev] - worstSegment.index)
              ? i
              : prev,
          0,
        )
      : 0,
    worst =
      o.minimum == null
        ? "route"
        : labels[critical < 0 ? nearestStop : critical];
  const historical = o.sources?.includes("Historical estimate");
  const alert = sim ? w.vis : o.minimum,
    place = sim ? city : worst;
  const warning = historical
    ? "Historical risk estimate · not a forecast"
    : alert == null
      ? "Visibility unavailable"
      : alert < 200
        ? "Dense fog expected near " + place
        : alert < 1000
          ? "Reduced visibility near " + place
          : "Higher visibility forecast";
  function persist(items: typeof saved) {
    if (account && items.length > 100) {
      setError(
        "Cloud storage holds up to 100 routes. Remove one before saving.",
      );
      return;
    }
    setSaved(items);
    saveList(
      "journeys",
      items.map((item) => ({
        ...item,
        endpoints: item.endpoints?.map(storable),
      })),
    );
  }
  useEffect(() => {
    const warn = () =>
      setError("Account changes could not sync. Please retry.");
    window.addEventListener("dhundh-unsaved", warn);
    return () => window.removeEventListener("dhundh-unsaved", warn);
  }, []);
  function reset() {
    setPlaying(false);
    setProgress(null);
    setFollow(false);
  }
  function choose(i: number) {
    reset();
    setSelected(i);
    setDetail(true);
    setQuery("");
    setDialog("");
    setPage(1);
  }
  function change(i: number) {
    if (!trip.demo && !validDeparture(route.options[i].time.slice(0, 16))) {
      setError(departureHint);
      return;
    }
    cancel();
    setEmpty([false, false]);
    setError("");
    setFailed(null);
    setIndex(i);
    setForm({ ...trip, departure: route.options[i].time.slice(0, 16) });
  }
  function cancel() {
    request.current++;
    pending.current?.abort();
    setLoading(false);
  }
  function pick(i: number, p: Place) {
    if (p.lat < 6 || p.lat > 38 || p.lng < 68 || p.lng > 98) {
      setError("Select a location in India.");
      return;
    }
    setPicking(null);
    const points = endpoints(form);
    const next: Pair = i === 0 ? [p, points[1]] : [points[0], p];
    const blanks = empty.map((v, j) => (i === j ? false : v));
    setEmpty(blanks);
    const q: Trip = {
      ...form,
      provider,
      endpoints: next,
      alternative: 0,
      demo: false,
      departure: form.demo ? ist(Date.now() + 3600000) : form.departure,
    };
    setForm(q);
    if (!blanks.some(Boolean)) analyze(q);
  }
  function swap() {
    if (empty.some(Boolean)) return;
    const [a, b] = endpoints(form);
    const q = form.demo
      ? { ...form, start: form.end, end: form.start }
      : { ...form, endpoints: [b, a] as Pair, alternative: 0 };
    setForm(q);
    analyze(q);
  }
  async function analyze(q: Trip) {
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    const serial = ++request.current;
    setFailed(null);
    setLoading(true);
    setPicking(null);
    setError("");
    reset();
    try {
      if (!q.demo) {
        if (!validDeparture(q.departure)) throw Error(departureHint);
        if (q.provider && q.provider !== provider)
          throw Error(
            "This saved journey requires the " + q.provider + " provider",
          );
        const points = (await Promise.all(
          endpoints(q).map((p) =>
            resolvePlace(p, undefined, controller.signal),
          ),
        )) as Pair;
        q = { ...q, provider, endpoints: points };
      }
      const morning =
        q.demo &&
        time(q.departure) >= "03:00" &&
        time(q.departure) <= "12:00" &&
        Number(q.departure.slice(14)) % 30 === 0;
      const body = morning
        ? { ...q, departure: q.departure.slice(0, 11) + "03:00" }
        : q;
      const sameRoute =
        privateKey &&
        route.provider === "google" &&
        q.provider === "google" &&
        q.vehicle === trip.vehicle &&
        (q.alternative ?? 0) === (trip.alternative ?? 0) &&
        Date.now() - route.fetched * 1000 < 900000 &&
        endpoints(q).every(
          (p, i) =>
            p.id === endpoints(trip)[i].id &&
            p.lat === endpoints(trip)[i].lat &&
            p.lng === endpoints(trip)[i].lng &&
            p.provider === endpoints(trip)[i].provider,
        );
      const existing = sameRoute
        ? route.options.findIndex((a) => a.time.slice(0, 16) === q.departure)
        : -1;
      const result =
        existing >= 0
          ? route
          : await api<Route>("route/analyze", body, controller.signal);
      if (serial !== request.current) return;
      const i =
        existing >= 0
          ? existing
          : morning
            ? result.options.findIndex(
                (a) => time(a.time) === time(q.departure),
              )
            : 0;
      setEmpty([false, false]);
      setPicking(null);
      setRoute(result);
      if (account)
        saveList(
          "history",
          [
            {
              label:
                q.provider === "google"
                  ? "Google Maps journey"
                  : q.demo
                    ? names[q.start] + " → " + names[q.end]
                    : result.labels![0] + " → " + result.labels!.at(-1),
              departure: q.departure,
              vehicle: q.vehicle,
            },
            ...account.data.history,
          ].slice(0, 50),
        );
      setFilter(-1);
      setTrip(q);
      setForm(q);
      setIndex(i);
      setSelected(
        Math.max(
          0,
          result.options[i].readings.findIndex(
            (r) => r.vis === result.options[i].minimum,
          ),
        ),
      );
      setPage(1);
      setDialog("");
      setDetail(false);
    } catch (err) {
      if (serial !== request.current) return;
      setFailed(q);
      setError((err as Error).message + " • Previous analysis retained.");
      if (!q.endpoints) setForm({ ...trip, departure: o.time.slice(0, 16) });
    } finally {
      if (serial === request.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setProgress((p) => Math.min(1, (p ?? 0) + speed / 900)),
      50,
    );
    return () => clearInterval(timer);
  }, [playing, speed]);
  useEffect(() => {
    if (progress == null) return;
    const fractions = o.arrival.map(
      (t) =>
        (Date.parse(t + "+05:30") - Date.parse(o.time + "+05:30")) /
        (route.minutes * 60000),
    );
    setSelected(
      fractions.reduce(
        (a, f, i) =>
          Math.abs(f - progress) < Math.abs(fractions[a] - progress) ? i : a,
        0,
      ),
    );
    if (progress >= 1) setPlaying(false);
  }, [progress]);
  function navigate(i: number) {
    setPage(i);
    setDialog(i > 1 ? tabs[i] : "");
    setQuery("");
  }
  function reportCard(r: Report, i: number) {
    return (
      <button
        className="report"
        key={i}
        onClick={() => {
          const j = ids.indexOf(r.location);
          if (j >= 0) choose(j);
          else
            setError(
              "Outside this route • " +
                reportNames[r.location] +
                " • " +
                r.description,
            );
        }}
      >
        <CircleDot color={r.category.startsWith("<") ? "#ff5746" : "#9aa9b7"} />
        <div>
          <b>
            {reportNames[r.location]}
            {r.source === "Simulation"
              ? r.location === 4
                ? " Toll"
                : " Bypass"
              : ""}
          </b>{" "}
          · {Math.max(0, Math.floor((Date.now() / 1000 - r.timestamp) / 60))}m
          ago<p>{r.description || r.condition + " • " + r.category}</p>
          {(dialog || r.source !== "Simulation") && (
            <small>
              {r.source} · {ist(r.timestamp * 1000).replace("T", " ")} IST ·{" "}
              {r.condition} {r.category}
            </small>
          )}
        </div>
      </button>
    );
  }
  return (
    <>
      <header>
        <div className="brand">
          <i />
          DHUNDH
        </div>
        <div className="badges">
          <span>
            AWS WINTER HACKATHON 2026 • {trip.demo ? "DEMO" : "PLANNER"}
          </span>
          <span>
            ● {trip.demo ? "DEMO" : "PLANNER"}: {title}
          </span>
        </div>
        <nav>
          {tabs.map((t, i) => (
            <button
              key={t}
              className={page === i ? "on" : ""}
              onClick={() => navigate(i)}
            >
              {t}
            </button>
          ))}
        </nav>
        <div className="search">
          <Search />
          <input
            placeholder="Search this route…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <div className="panel results">
              {ids
                .filter((id) =>
                  (
                    labels[ids.indexOf(id)] +
                    " " +
                    (trip.demo
                      ? id === 4
                        ? "Toll Plaza"
                        : id === 2
                          ? "Bypass"
                          : ""
                      : "")
                  )
                    .toLowerCase()
                    .includes(query.toLowerCase()),
                )
                .map((id) => (
                  <button key={id} onClick={() => choose(ids.indexOf(id))}>
                    {labels[ids.indexOf(id)]} •{" "}
                    {readingLabel(o.readings[ids.indexOf(id)])}
                  </button>
                ))}
              <small>Search within current route</small>
            </div>
          )}
        </div>
        <button
          className={account?.profile.alerts === false ? "bell quiet" : "bell"}
          title="Alerts"
          onClick={() => setDialog("Weather alerts")}
        >
          <Bell />
        </button>
        <button
          className="mode"
          disabled={loading || config.isPending}
          onClick={() =>
            analyze(
              trip.demo
                ? {
                    ...form,
                    provider,
                    demo: false,
                    departure: ist(Date.now() + 3600000),
                  }
                : base,
            )
          }
        >
          {loading
            ? "LOADING…"
            : trip.demo
              ? "DEMO MODE"
              : historical
                ? "HISTORY MODE"
                : "LIVE MODE"}
        </button>
        <UserMenu
          saved={() => setDialog(tabs[4])}
          apply={(vehicle) => setForm({ ...form, vehicle })}
        />
      </header>
      {privateKey && route.provider === "google" ? (
        <RouteProfile
          route={route}
          option={o}
          points={endpoints(trip)}
          select={choose}
          selected={selected}
          progress={progress}
        />
      ) : (
        <RoadMap
          route={route}
          option={o}
          ids={ids}
          labels={labels}
          googlePicking={provider === "google" && picking !== null}
          picking={picking != null}
          onPick={(lat, lng) => {
            if (picking != null) pick(picking, pin(lat, lng));
          }}
          selected={selected}
          select={choose}
          progress={progress}
          follow={follow}
          explore={page === 0}
          counts={reportNames.map((_, i) =>
            page === 0 ? list.filter((r) => r.location === i).length : 0,
          )}
        />
      )}
      {picking != null && (
        <button className="pickBanner" onClick={() => setPicking(null)}>
          Click the map to set {picking === 0 ? "source" : "destination"} ·
          Cancel ×
        </button>
      )}
      {page !== 0 && (
        <aside className="panel planner">
          <h3>
            Smart journey planner
            {privateKey && (
              <button
                className="providerChoice"
                title={
                  useOpen
                    ? "Switch to Google search"
                    : "Switch to open map and search"
                }
                onClick={() => {
                  cancel();
                  reset();
                  setUseOpen(!useOpen);
                  setTrip(base);
                  setForm(base);
                  setRoute(initial);
                  setIndex(5);
                  setSelected(2);
                  setError("");
                  setFailed(null);
                  setPicking(null);
                  setDetail(false);
                  setEmpty([false, false]);
                  setFilter(-1);
                }}
              >
                {useOpen ? "Open ⇄" : "Google ⇄"}
              </button>
            )}
            <button
              title="Save route"
              onClick={() => {
                persist([
                  ...saved,
                  {
                    ...trip,
                    departure: o.time.slice(0, 16),
                    name:
                      trip.provider === "google"
                        ? "Google Maps journey " + (saved.length + 1)
                        : title,
                  },
                ]);
                navigate(4);
              }}
            >
              <Bookmark />
            </button>
          </h3>
          <div className="placePair">
            {endpoints(form).map((place, i) => (
              <PlaceInput
                key={i}
                label={i === 0 ? "Source" : "Destination"}
                provider={provider}
                place={place}
                empty={empty[i]}
                onClear={() => {
                  cancel();
                  setError("");
                  setFailed(null);
                  setEmpty(empty.map((v, j) => i === j || v));
                }}
                onDemo={
                  form.demo
                    ? (stop) => {
                        const next = {
                          ...form,
                          [i === 0 ? "start" : "end"]: stop,
                        };
                        setForm(next);
                        analyze(next);
                      }
                    : undefined
                }
                onPick={(p) => pick(i, p)}
                onMap={
                  privateKey && !useOpen
                    ? undefined
                    : () => {
                        cancel();
                        setPicking(i);
                        document
                          .querySelector(".map")
                          ?.scrollIntoView({ block: "center" });
                      }
                }
              />
            ))}
            <button
              title="Swap source and destination"
              className="swap"
              disabled={empty.some(Boolean)}
              onClick={swap}
            >
              <ArrowUpDown />
            </button>
          </div>
          {!trip.demo &&
            route.alternatives &&
            route.alternatives.length > 1 && (
              <select
                aria-label="Driving route"
                value={trip.alternative || 0}
                onChange={(e) =>
                  analyze({
                    ...trip,
                    alternative: Number(e.target.value),
                    departure: o.time.slice(0, 16),
                  })
                }
              >
                {route.alternatives.map((a, i) => (
                  <option key={i} value={i}>
                    {a.description || "Route " + (i + 1)} · {a.km} km ·{" "}
                    {a.minutes} min
                  </option>
                ))}
              </select>
            )}
          {route.provider === "google" && (
            <div className="attribution">
              <img
                className="gCredit"
                alt="Google Maps"
                src="/GoogleMaps_Logo_White.svg"
              />
              {route.warnings?.map((w) => (
                <p key={w}>{w}</p>
              ))}
              {trip.endpoints
                ?.flatMap((p) => p.attributions || [])
                .map((a, i) => (
                  <a key={i} href={a.providerUri}>
                    {a.provider}
                  </a>
                ))}
            </div>
          )}
          <div className="fields">
            <label>
              Date
              <div>
                {new Date(date + "T12:00+05:30").toLocaleDateString("en-US", {
                  timeZone: "Asia/Kolkata",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                <input
                  type="date"
                  title={form.demo ? "Scripted demo date" : departureHint}
                  min={form.demo ? undefined : min.slice(0, 10)}
                  max={form.demo ? undefined : max.slice(0, 10)}
                  value={date}
                  onClick={(e) => e.currentTarget.showPicker?.()}
                  onChange={(e) => {
                    const day = e.target.value;
                    if (!day) return;
                    let value = day + form.departure.slice(10);
                    const bounds = limits(Date.now());
                    if (
                      !form.demo &&
                      day === bounds.min.slice(0, 10) &&
                      value < bounds.min
                    )
                      value = bounds.min;
                    if (
                      !form.demo &&
                      day === bounds.max.slice(0, 10) &&
                      value > bounds.max
                    )
                      value = bounds.max;
                    selectDeparture(value);
                  }}
                />
              </div>
            </label>
            <label>
              Departure
              <div>
                {new Date(form.departure + "+05:30").toLocaleTimeString(
                  "en-US",
                  {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                  },
                )}
                <input
                  type="time"
                  title={form.demo ? "Scripted demo time" : departureHint}
                  min={
                    !form.demo && date === min.slice(0, 10)
                      ? time(min)
                      : undefined
                  }
                  max={
                    !form.demo && date === max.slice(0, 10)
                      ? time(max)
                      : undefined
                  }
                  value={time(form.departure)}
                  onClick={(e) => e.currentTarget.showPicker?.()}
                  onChange={(e) =>
                    e.target.value &&
                    selectDeparture(date + "T" + e.target.value)
                  }
                />
              </div>
            </label>
            <label>
              Vehicle
              <select
                value={form.vehicle}
                onChange={(e) => setForm({ ...form, vehicle: e.target.value })}
              >
                {["SUV / Car", "Motorcycle", "Truck", "Bus"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <button
            className="analyze"
            disabled={loading}
            onClick={() =>
              empty.some(Boolean)
                ? setError("Select a source and destination")
                : analyze(form)
            }
          >
            {loading ? <LoaderCircle className="animate-spin" /> : <em>aws</em>}{" "}
            {loading ? "ANALYZING…" : "ANALYZE JOURNEY"}
          </button>
          <hr />
          <h3>
            Intelligent route analysis
            <button
              title="How risk works"
              onClick={() => setDialog("Exposure index")}
            >
              <Info />
            </button>
          </h3>
          {!trip.demo && (
            <p>
              Open-Meteo · {outlook(o)} · {o.coverage}% risk coverage
            </p>
          )}
          <motion.div
            key={o.time + route.fetched}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            className="metrics"
          >
            {[
              "Total Distance",
              "Estimated Duration",
              historical ? "Forecast visibility" : "Minimum Visibility",
              "Dense Fog Exposure",
              "Fog Risk Score",
              trip.demo ? "Forecast Confidence" : "Data Coverage",
            ].map((n, i) => (
              <div key={n}>
                {n}
                <strong style={{ color: i === 2 ? color(o.minimum) : "" }}>
                  {
                    [
                      route.km + " km",
                      Math.floor(route.minutes / 60) +
                        "h " +
                        (route.minutes % 60) +
                        "m",
                      o.minimum == null ? "Unknown" : o.minimum + " m",
                      o.dense != null ? o.dense + " km" : "Unknown",
                      o.risk ?? "—",
                      trip.demo ? "86%" : o.coverage + "%",
                    ][i]
                  }
                  {i === 4 && <span> / 100</span>}
                </strong>
                {i === 2 && (
                  <p style={{ color: color(o.minimum) }}>
                    {o.minimum === null
                      ? historical
                        ? "Risk only"
                        : "No visibility"
                      : (o.minimum < 150 ? "Critical" : condition(o.minimum)) +
                        (critical < 0 ? " near " : " at ") +
                        worst}
                  </p>
                )}
                {i === 4 && (
                  <div className="bar">
                    <div style={{ width: (o.risk ?? 0) + "%" }} />
                  </div>
                )}
                {i === 5 && (
                  <p className="green">
                    {trip.demo
                      ? "High"
                      : !o.coverage
                        ? "Insufficient data"
                        : historical
                          ? "Archive estimate"
                          : "Fetched " +
                            time(ist(route.fetched * 1000)) +
                            " IST"}
                  </p>
                )}
              </div>
            ))}
          </motion.div>
          <hr />
          <h3>Smart weather alert</h3>
          <button
            className="warning"
            onClick={() => setDialog("Weather alerts")}
          >
            <TriangleAlert />
            <div>
              <b>{warning}</b>
              <p>
                {alert == null
                  ? "Check local advisories."
                  : alert < 150
                    ? "Visibility may drop below 150 metres."
                    : "Minimum visibility: " + visibility(alert) + "."}
                <br />
                {best != null && (o.risk ?? 0) > (route.options[best].risk ?? 0)
                  ? "Lower estimated risk at " +
                    time(route.options[best].time) +
                    " IST."
                  : "Follow official road advisories."}
              </p>
            </div>
          </button>
        </aside>
      )}
      <aside className="panel weather">
        <h3>Weather intelligence • {city}</h3>
        <div className="temp">
          <CloudFog />
          {temp(w.temp)}°{unit()}
        </div>
        <div className="readings">
          {[
            [Droplet, "Humidity", (w.humidity ?? "—") + "%"],
            [
              Wind,
              "Wind",
              (w.wind ?? "—") +
                " km/h " +
                (w.direction == null
                  ? ""
                  : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
                      Math.round(w.direction / 45) % 8
                    ]),
            ],
            [Thermometer, "Dew Point", temp(w.dew) + "°" + unit()],
            [Eye, "Visibility", visibility(w.vis)],
          ].map(([Icon, n, v]: any) => (
            <div key={n}>
              <Icon />
              {n}: <b>{v}</b>
            </div>
          ))}
        </div>
        {(detail || sim || page === 0 || historical) && (
          <div className="details" aria-live="polite">
            {w.source} · {w.risk ?? "—"}/100 · ETA {time(o.arrival[selected])}{" "}
            IST
            <br />
            {trip.demo ? "Simulation" : "Open-Meteo"} ·{" "}
            {w.time.slice(0, 16).replace("T", " ")} IST
            <br />
            {w.samples ? (
              <>
                {w.samples} archive hours · below 1 km:{" "}
                {w.low_visibility_frequency == null
                  ? "unknown"
                  : Math.round(w.low_visibility_frequency * 100) + "%"}
              </>
            ) : (
              <>
                Cloud: {w.cloud ?? "—"}% · Precipitation: {w.rain ?? "—"} mm
              </>
            )}
            <br />
            {w.vis != null && w.vis < 200
              ? "Dense fog • check advisories"
              : disclaimer}
          </div>
        )}
        <hr />
        <h3>
          <button onClick={() => navigate(3)}>
            Community live reports {trip.demo && <small>· DEMO</small>}
          </button>
        </h3>
        {account?.profile.community === false ? (
          <p>Community updates paused</p>
        ) : (
          list.slice(0, 2).map(reportCard)
        )}
        {!list.length && (
          <p>{reports.isError ? "Reports unavailable" : "No recent reports"}</p>
        )}
      </aside>
      <div className="simulation">
        <button
          title={playing ? "Pause" : "Play journey simulation"}
          onClick={() => {
            if (progress == null || progress === 1) setProgress(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause /> : <Play />}{" "}
          {sim
            ? "Simulated journey · " + Math.round(progress * 100) + "%"
            : "Simulate journey"}
        </button>
        {sim && (
          <>
            <button title="Restart" onClick={() => setProgress(0)}>
              <RotateCcw />
            </button>
            <button onClick={() => setSpeed(speed === 4 ? 1 : speed * 2)}>
              {speed}×
            </button>
            {!(privateKey && route.provider === "google") && (
              <button onClick={() => setFollow(!follow)}>
                {follow ? "Following" : "Follow"}
              </button>
            )}
            <button title="End" onClick={reset}>
              <X />
            </button>
          </>
        )}
      </div>
      {page !== 0 && (
        <Chart route={route} index={index} change={change} title={title} />
      )}
      <footer>{disclaimer}</footer>
      {dialog && (
        <div className="shade" onClick={() => navigate(1)}>
          <article className="panel" onClick={(e) => e.stopPropagation()}>
            <h3>
              {dialog}
              <button onClick={() => navigate(1)}>
                <X />
              </button>
            </h3>
            {dialog === tabs[2] ? (
              historical ? (
                <>
                  <p>
                    Open-Meteo · {outlook(o)} · {o.coverage}% risk coverage.
                    Archive estimates are not forecasts.
                  </p>
                  {o.readings.map((r, i) => (
                    <p key={i}>
                      {labels[i]} · {time(o.arrival[i])} IST · {readingLabel(r)}{" "}
                      · {r.samples || 0} archive hours
                    </p>
                  ))}
                </>
              ) : !trip.demo && !o.coverage ? (
                <p>Insufficient weather data for this departure.</p>
              ) : (
                <Forecast
                  departure={o.time}
                  route={route}
                  demo={trip.demo}
                  id={ids[selected]}
                />
              )
            ) : dialog === tabs[3] ? (
              <>
                {!account ? (
                  <button className="analyze" onClick={signInPage}>
                    Sign in to submit a report
                  </button>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = e.currentTarget,
                        v = Object.fromEntries(new FormData(f));
                      try {
                        const published = await readJson(
                          await privateRequest("reports", "POST", {
                            ...v,
                            corridor,
                            location: +v.location,
                          }),
                        );
                        if (account)
                          account.data.submissions.unshift(published);
                        await reports.refetch();
                        f.reset();
                        setFilter(-1);
                      } catch (err) {
                        setError((err as Error).message);
                      }
                    }}
                  >
                    <select name="location" defaultValue={ids[selected]}>
                      {reportNames.map((n, i) => (
                        <option value={i} key={i}>
                          {n}
                        </option>
                      ))}
                    </select>
                    <select name="category">
                      {["<100 m", "100–200 m", "200–500 m", "500+ m"].map(
                        (n) => (
                          <option key={n}>{n}</option>
                        ),
                      )}
                    </select>
                    <select name="condition">
                      {["Fog", "Mist", "Rain", "Clear"].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                    <input
                      name="description"
                      maxLength={240}
                      placeholder="Optional description"
                    />
                    <button className="analyze">Submit public report</button>
                  </form>
                )}
                <hr />
                <select
                  value={filter}
                  onChange={(e) => setFilter(+e.target.value)}
                >
                  <option value={-1}>All locations</option>
                  {reportNames.map((n, i) => (
                    <option value={i} key={i}>
                      {n}
                    </option>
                  ))}
                </select>
                {list
                  .filter((r) => filter < 0 || filter === r.location)
                  .map(reportCard)}
                <button className="analyze" onClick={() => navigate(0)}>
                  Explore reports on route map
                </button>
              </>
            ) : dialog === tabs[4] ? (
              <>
                {!saved.length &&
                  "Use the bookmark in Smart Journey Planner to save this route."}
                {saved.map((s, i) => (
                  <div className="saved" key={i}>
                    <input
                      aria-label="Route name"
                      value={s.name}
                      onChange={(e) =>
                        persist(
                          saved.map((a, j) =>
                            i === j ? { ...a, name: e.target.value } : a,
                          ),
                        )
                      }
                    />
                    <p>
                      {s.departure.replace("T", " ")} IST · {s.vehicle} ·{" "}
                      {s.demo ? "Demo" : "Plan"}
                    </p>
                    <button
                      onClick={() =>
                        analyze({
                          ...s,
                          departure:
                            !s.demo && s.departure <= ist()
                              ? ist(Date.now() + 3600000)
                              : s.departure,
                        })
                      }
                    >
                      Reanalyze
                    </button>{" "}
                    ·{" "}
                    <button
                      onClick={() => persist(saved.filter((_, j) => i !== j))}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </>
            ) : dialog === "Weather alerts" ? (
              <>
                <b>{warning}</b>
                {o.readings.map((a, i) => (
                  <p key={i}>
                    {labels[i]} · {time(o.arrival[i])} IST · {a.source} ·{" "}
                    {readingLabel(a)}
                  </p>
                ))}
              </>
            ) : (
              <>
                <p>
                  {title} · {route.source} · All times IST
                </p>
                <p>
                  Fog risk combines visibility with humidity, dew-point spread
                  and wind at arrival. Historical estimates use the same local
                  hour within ±3 days in the prior two years, including the
                  frequency of visibility below 1 km when available. Risk
                  colours: green low, yellow moderate, orange high, red very
                  high, grey insufficient. Coverage measures scored distance,
                  not confidence.
                </p>
                <p>
                  Demo scores and confidence are scripted. This is not accident
                  probability or an official safety classification.
                </p>
              </>
            )}
            <p>{disclaimer}</p>
            {provider === "google" && (
              <p>
                <a href="https://maps.google.com/help/terms_maps/">
                  Google Maps terms
                </a>{" "}
                ·{" "}
                <a href="https://policies.google.com/privacy">
                  Google privacy policy
                </a>
              </p>
            )}
          </article>
        </div>
      )}
      {!trip.demo &&
        !!o.coverage &&
        !o.sources?.every(
          (s) => s === "Historical estimate" || s === "Insufficient",
        ) &&
        clock - route.fetched * 1000 > 900000 &&
        !error && (
          <button
            className="error"
            onClick={() =>
              analyze({
                ...trip,
                departure:
                  o.time.slice(0, 16) <= ist()
                    ? ist(Date.now() + 3600000)
                    : o.time.slice(0, 16),
              })
            }
          >
            Analysis snapshot over 15 min old • Refresh
          </button>
        )}
      {error && (
        <div className="error">
          {error}{" "}
          {failed && <button onClick={() => analyze(failed)}>Retry</button>}{" "}
          <button
            onClick={() => {
              setError("");
              setFailed(null);
            }}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <AuthGate>
      <App />
    </AuthGate>
  </QueryClientProvider>,
);

import { list, saveList } from "./auth";
import { useEffect, useState, useRef, useId } from "react";
import { createPortal } from "react-dom";
import {
  MapPin,
  CircleDot,
  Star,
  LocateFixed,
  MapPinned,
  Plane,
  TrainFront,
  Hospital,
  Hotel,
  Milestone,
  Building2,
  X,
  LoaderCircle,
} from "lucide-react";
import { api, initial, cities, type Place, type Provider } from "./model";

export function pin(lat: number, lng: number, name?: string): Place {
  return {
    lat,
    lng,
    name: name || lat.toFixed(5) + ", " + lng.toFixed(5),
    provider: "pin",
    id: lat + ":" + lng,
  };
}
export function demoPlace(i: number) {
  const [lng, lat] = initial.line[initial.stops[i]];
  return pin(lat, lng, cities[i]);
}
type Suggestion = Pick<
  Place,
  "name" | "id" | "provider" | "address" | "language" | "kind"
> &
  Partial<Place>;
export async function resolvePlace(
  p: Suggestion,
  token?: string,
  signal?: AbortSignal,
): Promise<Place> {
  if (p.provider !== "google" || p.lat != null) return p as Place;
  const details = await api<Place>(
    "places/details",
    { id: p.id, language: p.language, token },
    signal,
  );
  return { ...details, searchText: p.searchText, name: p.name || details.name };
}
export function storable(p: Place) {
  return p.provider === "google"
    ? {
        provider: p.provider,
        id: p.id,
        language: p.language,
        searchText: p.searchText,
        name: "",
      }
    : p;
}
function readList(key: string): Suggestion[] {
  try {
    return list(key);
  } catch {
    return [];
  }
}
const sessionNames = new Map<string, string>();
function remember(key: string, p: Place, toggle = false) {
  if (p.provider === "google") sessionNames.set(p.id, p.name);
  const old = readList(key),
    rest = old.filter(
      (item) => item.provider !== p.provider || item.id !== p.id,
    );
  const next =
    toggle && rest.length < old.length ? rest : [storable(p), ...rest];
  saveList(key, next.slice(0, toggle ? 30 : 8));
}
function Icon({ kind = "" }: { kind?: string }) {
  const I = /airport|aerodrome/.test(kind)
    ? Plane
    : /station|rail/.test(kind)
      ? TrainFront
      : /hospital|health/.test(kind)
        ? Hospital
        : /hotel|lodging/.test(kind)
          ? Hotel
          : /toll|route|road|motorway/.test(kind)
            ? Milestone
            : /city|locality|town/.test(kind)
              ? Building2
              : MapPin;
  return <I />;
}
type Props = {
  label: string;
  place: Place;
  provider: Provider;
  onPick: (p: Place) => void;
  onDemo?: (i: number) => void;
  onMap?: () => void;
  onClear: () => void;
  empty: boolean;
};
export function PlaceInput({
  label,
  place,
  provider,
  onPick,
  onMap,
  onDemo,
  onClear,
  empty,
}: Props) {
  const id = useId(),
    field = useRef<HTMLInputElement>(null),
    token = useRef(""),
    pending = useRef<AbortController | null>(null);
  const [open, show] = useState(false),
    [text, setText] = useState(""),
    [rows, setRows] = useState<Suggestion[]>([]),
    [active, setActive] = useState(-1),
    [loading, busy] = useState(false),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0),
    [bounds, position] = useState<DOMRect>(),
    [version, update] = useState(0);
  const source = label === "Source",
    key = "dhundh:" + provider + ":",
    query = text.trim(),
    saved = readList(key + "saved");
  const starred = saved.some(
    (item) => item.id === place.id && item.provider === place.provider,
  );
  useEffect(() => () => pending.current?.abort(), []);
  function close() {
    show(false);
    pending.current?.abort();
    token.current = "";
    setText("");
    fail("");
    busy(false);
    setRows([]);
    setActive(-1);
  }
  useEffect(() => {
    if (!open) return;
    const move = () =>
      position(field.current!.parentElement!.getBoundingClientRect());
    move();
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
    return () => {
      window.removeEventListener("resize", move);
      window.removeEventListener("scroll", move, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    pending.current = controller;
    setActive(-1);
    fail("");
    setRows([]);
    busy(false);
    if (query.length > 0 && query.length < 3) return;
    if (query) busy(true);
    const timer = setTimeout(
      async () => {
        try {
          if (!query) {
            const saved = readList(key + "saved"),
              recent = readList(key + "recent").filter(
                (x) => !saved.some((s) => s.id === x.id),
              );
            const items = [...saved, ...recent].map((item) =>
              item.provider === "google"
                ? { ...item, name: sessionNames.get(item.id) || "" }
                : item,
            );
            if (!controller.signal.aborted) setRows(items);
            return;
          }
          busy(true);
          token.current ||= crypto.randomUUID();
          const results = await api<Suggestion[]>(
            "places/autocomplete",
            { input: query, provider, token: token.current },
            controller.signal,
          );
          if (!controller.signal.aborted) setRows(results);
        } catch (e) {
          if (!controller.signal.aborted) fail((e as Error).message);
        } finally {
          if (!controller.signal.aborted) busy(false);
        }
      },
      query ? 500 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, attempt, provider, version]);
  async function choose(item: Suggestion) {
    pending.current?.abort();
    setRows([]);
    const c = (pending.current = new AbortController()),
      session = token.current;
    token.current = "";
    busy(true);
    fail("");
    try {
      const result = await resolvePlace(
        item,
        query ? session : undefined,
        c.signal,
      );
      if (c.signal.aborted) return;
      if (query && item.provider === "google") result.searchText = query;
      remember(key + "recent", result);
      close();
      field.current?.blur();
      onPick(result);
    } catch (e) {
      if (!c.signal.aborted) {
        busy(false);
        fail((e as Error).message);
      }
    }
  }
  function locate() {
    if (!navigator.geolocation) {
      fail("Location requires HTTPS or localhost.");
      return;
    }
    pending.current?.abort();
    const c = (pending.current = new AbortController());
    busy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!c.signal.aborted)
          choose(pin(coords.latitude, coords.longitude, "Current location"));
      },
      () => {
        if (!c.signal.aborted) {
          busy(false);
          fail("Location unavailable. Check browser permissions.");
        }
      },
      { timeout: 10000 },
    );
  }
  const above =
    bounds && innerHeight - bounds.bottom < 230 && bounds.top > innerHeight / 2;
  return (
    <div className="placeField">
      <label htmlFor={id}>{label}</label>
      <div className="location">
        {source ? <CircleDot color="#47dc86" /> : <MapPin color="#ff5940" />}
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={id + "-list"}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? id + "-" + active : undefined}
          autoComplete="off"
          ref={field}
          placeholder={open || empty ? "Search anywhere in India…" : place.name}
          value={open ? text : empty ? "" : place.name}
          title={place.address || place.name}
          onFocus={() => {
            show(true);
            setText("");
          }}
          onBlur={close}
          maxLength={220}
          onChange={(e) => {
            if (e.target.value.trim() === query) {
              setText(e.target.value);
              return;
            }
            pending.current?.abort();
            setRows([]);
            setActive(-1);
            setText(e.target.value);
            show(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.blur();
              return;
            }
            if (e.key === "Enter" && rows.length) {
              e.preventDefault();
              choose(rows[Math.max(0, active)]);
              return;
            }
            if (["ArrowDown", "ArrowUp"].includes(e.key) && rows.length) {
              e.preventDefault();
              const next =
                e.key === "ArrowDown"
                  ? (active + 1) % rows.length
                  : active <= 0
                    ? rows.length - 1
                    : active - 1;
              setActive(next);
              document
                .getElementById(id + "-" + next)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        {loading ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <>
            <button
              title={starred ? "Unsave " + label : "Save " + label}
              disabled={empty}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                remember(key + "saved", place, true);
                update(version + 1);
              }}
            >
              <Star fill={starred ? "#ffb547" : "none"} />
            </button>
            <button
              title={"Clear " + label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setText("");
                onClear();
                field.current?.focus();
              }}
            >
              <X />
            </button>
          </>
        )}
      </div>
      {open &&
        bounds &&
        createPortal(
          <div
            className="placeMenu panel"
            style={{
              left: bounds.left,
              width: bounds.width,
              ...(above
                ? { bottom: innerHeight - bounds.top + 3 }
                : { top: bounds.bottom + 3 }),
              maxHeight: Math.min(
                350,
                above ? bounds.top - 10 : innerHeight - bounds.bottom - 10,
              ),
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="placeActions">
              <button onClick={locate}>
                <LocateFixed /> Current location
              </button>
              {onMap && (
                <button
                  onClick={() => {
                    close();
                    field.current?.blur();
                    onMap();
                  }}
                >
                  <MapPinned /> Pick on map
                </button>
              )}
            </div>
            <div id={id + "-list"} role="listbox">
              {error ? (
                <button onClick={() => retry(attempt + 1)}>
                  {error} · Retry
                </button>
              ) : loading ? (
                <p>Searching…</p>
              ) : query.length > 0 && query.length < 3 ? (
                <p>Type at least three characters</p>
              ) : query && !rows.length ? (
                <p>
                  No results found ·{" "}
                  <button onClick={() => retry(attempt + 1)}>Retry</button>
                </p>
              ) : (
                rows.map((r, i) => (
                  <button
                    role="option"
                    aria-selected={active === i}
                    id={id + "-" + i}
                    key={r.id + i}
                    onClick={() => choose(r)}
                  >
                    <Icon kind={r.kind} />
                    <span>
                      {!query &&
                        (i < saved.length ? "★ Saved · " : "Recent · ")}
                      {r.name || r.searchText || "Google Maps place " + (i + 1)}
                      <small>{r.address}</small>
                    </span>
                  </button>
                ))
              )}
            </div>
            {!query && onDemo && (
              <details className="demoPlaces">
                <summary>Demo stops</summary>
                {cities.map((city, i) => (
                  <button
                    key={city}
                    onClick={() => {
                      close();
                      field.current?.blur();
                      onDemo(i);
                    }}
                  >
                    {city}
                  </button>
                ))}
              </details>
            )}
            <div className="attribution">
              {provider === "google" ? (
                <img
                  className="gCredit"
                  alt="Google Maps"
                  src="/GoogleMaps_Logo_White.svg"
                />
              ) : (
                "Photon · © OpenStreetMap contributors"
              )}{" "}
              · Live search
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

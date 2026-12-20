import {
  riskColor,
  readingLabel,
  type Option,
  type Route,
  type Pair,
} from "./model";

// Distance profile, not a geographic basemap. Keeps private-key route data
// separate from all third-party map layers and browser Maps SDK credentials.
export default function RouteProfile({
  route,
  option,
  points,
  select,
  selected,
  progress,
}: {
  route: Route;
  option: Option;
  points: Pair;
  select: (i: number) => void;
  selected: number;
  progress: number | null;
}) {
  const params = new URLSearchParams({ api: "1", travelmode: "driving" });
  points.forEach((p, i) => {
    const key = i ? "destination" : "origin";
    params.set(key, p.provider === "google" ? p.name : p.lat + "," + p.lng);
    if (p.provider === "google" && p.id) params.set(key + "_place_id", p.id);
  });
  const n = route.stops.length - 1;
  const location = (t: number) => ({
    left: 100 * t + "%",
    top: 100 * (1 - t) + "%",
  });
  return (
    <section className="map profileView">
      <div className="profileNote">
        <img
          className="gCredit"
          src="/GoogleMaps_Logo_White.svg"
          alt="Google Maps"
        />
        Distance profile · {route.km} km ·{" "}
        <a
          href={"https://www.google.com/maps/dir/?" + params}
          target="_blank"
          rel="noreferrer"
        >
          Open directions ↗
        </a>
      </div>
      <div className="profileAxis">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id="profileColors">
              {option.segments.map((s, i) => (
                <stop
                  key={i}
                  offset={(i + 0.5) / option.segments.length}
                  stopColor={riskColor(s)}
                />
              ))}
            </linearGradient>
          </defs>
          <line
            x1="0"
            y1="100"
            x2="100"
            y2="0"
            stroke="url(#profileColors)"
            vectorEffect="non-scaling-stroke"
            strokeWidth="5"
          />
        </svg>
        {option.readings.map((r, i) => (
          <button
            key={i}
            onClick={() => select(i)}
            className={"marker " + (i === selected ? "active" : "")}
            style={{ ...location(i / n), color: riskColor(r) }}
          >
            <span className="dot" />
            <span
              className="tag"
              style={
                i === n
                  ? { right: "1rem", bottom: "1rem" }
                  : { left: "1rem", top: ".65rem" }
              }
            >
              {route.labels?.[i]} · {readingLabel(r)}
            </span>
          </button>
        ))}
        <div className="car" style={location(progress ?? selected / n)}>
          <i />
        </div>
      </div>
    </section>
  );
}

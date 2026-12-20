import { useState } from "react";
import { Sunrise } from "lucide-react";
import { time, outlook, visibility, type Route } from "./model";
export default function Chart({
  route: r,
  index,
  change,
  title,
}: {
  route: Route;
  index: number;
  change: (i: number) => void;
  title: string;
}) {
  const [hover, set] = useState<number | null>(null),
    opts = r.options,
    o = opts[index],
    best = r.recommended,
    last = opts.length - 1,
    den = Math.max(1, last);
  const x = (i: number) => (i * 660) / den,
    y = (i: number) => 80 - (opts[i].risk ?? 0) * 0.69;
  let path = "";
  for (let i = 0; i < opts.length; i++) {
    if (opts[i].risk == null) continue;
    if (!i || opts[i - 1].risk == null) path += "M" + x(i) + " " + y(i);
    else
      path +=
        " C" +
        (x(i - 1) + 6) +
        " " +
        (y(i - 1) + (y(i) - y(Math.max(0, i - 2))) / 6) +
        " " +
        (x(i) - 6) +
        " " +
        (y(i) - (y(Math.min(den, i + 1)) - y(i - 1)) / 6) +
        " " +
        x(i) +
        " " +
        y(i);
  }
  const gradient = (
    <>
      {opts.map((a, i) => (
        <stop
          key={i}
          offset={i / den}
          stopColor={
            a.risk == null
              ? "gray"
              : a.risk > 55
                ? "#ff5144"
                : a.risk > 25
                  ? "#ffa453"
                  : "#3dc887"
          }
        />
      ))}
    </>
  );
  return (
    <aside className="panel chart">
      <h3>Departure time optimizer • {title}</h3>
      <div
        className="plot"
        onPointerLeave={() => set(null)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          change(
            Math.round(
              Math.max(
                0,
                Math.min(
                  1,
                  (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                    e.currentTarget.clientWidth,
                ),
              ) * last,
            ),
          );
        }}
        onPointerMove={(e) => {
          let i = Math.round(
            Math.max(
              0,
              Math.min(
                1,
                (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                  e.currentTarget.clientWidth,
              ),
            ) * last,
          );
          set(i);
          if (e.buttons) change(i);
        }}
        role="slider"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        onKeyDown={(e) => {
          if (e.key.startsWith("Arrow"))
            change(
              Math.max(
                0,
                Math.min(last, index + (e.key === "ArrowRight" ? 1 : -1)),
              ),
            );
        }}
      >
        <svg viewBox="0 0 660 80" preserveAspectRatio="none">
          <defs>
            <linearGradient id="risk">{gradient}</linearGradient>
            <linearGradient id="fade" x2="0" y2="1">
              <stop stopColor="white" />
              <stop offset="1" stopColor="black" />
            </linearGradient>
            <mask id="area">
              <rect width="660" height="80" fill="url(#fade)" />
            </mask>
          </defs>
          {best != null && (
            <rect x={x(best)} width={x(4)} height="80" fill="#27cc801f" />
          )}
          {opts.map(
            (_, i) =>
              i % 2 === 0 && (
                <path key={i} stroke="#8294aa33" d={"M" + x(i) + " 0v80"} />
              ),
          )}
          {opts.every((a) => a.risk != null) && (
            <path
              d={path + " L660 80H0Z"}
              fill="url(#risk)"
              mask="url(#area)"
              opacity=".7"
            />
          )}
          <path d={path} stroke="url(#risk)" fill="none" strokeWidth="2" />
          <path d={"M" + x(index) + " 0v80"} stroke="white" />
          <circle cx={x(index)} cy={y(index)} r="3.5" fill="white" />
        </svg>
        {opts.map(
          (a, i) =>
            i % 2 === 0 && (
              <small key={i} style={{ left: (i / den) * 100 + "%" }}>
                {time(a.time)}
              </small>
            ),
        )}
        <div
          className="tip"
          style={{ left: Math.min(74, (index / den) * 100 + 1) + "%" }}
        >
          {time(o.time)} • SELECTED DEPARTURE
          <br />
          <span>
            {o.risk == null ? (
              "Insufficient data"
            ) : (
              <>
                Fog Risk: {o.risk}/100 ·{" "}
                {o.sources?.includes("Historical estimate")
                  ? "Historical"
                  : visibility(o.minimum)}
              </>
            )}
          </span>
        </div>
        {best != null && (
          <div
            className="tip best"
            style={{
              left: Math.min(69, (best / den) * 100) + "%",
              top: Math.abs(best - index) < 6 ? "44%" : undefined,
            }}
          >
            RECOMMENDED: {time(opts[best].time)} – {time(opts[best + 4].time)}
            <br />
            <span>
              Risk: {opts[best].risk}/100 ·{" "}
              {opts[best].sources?.includes("Historical estimate")
                ? "Historical"
                : visibility(opts[best].minimum)}
            </span>
          </div>
        )}
        {r.source === "Simulation" && time(opts[0].time) === "03:00" && (
          <div className="sun">
            07:18 AM • SUNRISE
            <Sunrise />
          </div>
        )}
        {hover != null && opts[hover] && (
          <div
            className="tip hover"
            style={{ left: Math.min(80, (hover / den) * 100) + "%" }}
          >
            {time(opts[hover].time)} IST · Risk {opts[hover].risk ?? "—"} ·{" "}
            {outlook(opts[hover])} · {opts[hover].coverage}%
          </div>
        )}
      </div>
    </aside>
  );
}

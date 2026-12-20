import { riskColor, readingLabel } from "./model";
import { temp, unit } from "./auth";
import { createGoogleMap, loadGoogle } from "./googleMap";
import { useLayoutEffect, useRef, useState } from "react";
import worker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { setWorkerUrl, Map as GL, type LngLatLike } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  Maximize,
  LocateFixed,
  Navigation,
  Plus,
  Minus,
  Scan,
} from "lucide-react";
import {
  color,
  condition,
  names,
  visibility,
  useView,
  type Option,
  type Route,
} from "./model";
function texture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext("2d")!,
    img = ctx.createImageData(512, 320);
  let seed = 64;
  const noise = Array.from(
    { length: 65536 },
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let i = 0; i < 512 * 320; i++) {
    let x = i % 512,
      y = i >> 9,
      value = 0;
    for (let f = 64; f >= 1; f /= 2) {
      const a = x / f,
        b = y / f,
        j = (Math.floor(a) + Math.floor(b) * 256) % 65000;
      value +=
        (mix(
          mix(noise[j], noise[j + 1], a % 1),
          mix(noise[j + 256], noise[j + 257], a % 1),
          b % 1,
        ) -
          0.5) *
        Math.pow(f / 64, 0.42);
    }
    img.data.set(
      [
        214,
        223,
        228,
        Math.max(0, 135 + value * 180) *
          Math.max(0, 1 - ((x - 256) / 256) ** 2 - ((y - 160) / 160) ** 2) **
            1.7,
      ],
      4 * i,
    );
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
setWorkerUrl(worker);
const cloud = texture();
type Props = {
  route: Route;
  option: Option;
  ids: number[];
  labels: string[];
  googlePicking: boolean;
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  selected: number;
  select: (i: number) => void;
  progress: number | null;
  follow: boolean;
  counts: number[];
  explore: boolean;
};
export default function RoadMap(props: Props) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    labels = useRef<HTMLDivElement>(null),
    car = useRef<HTMLDivElement>(null),
    map = useRef<GL | ReturnType<typeof createGoogleMap> | null>(null),
    fit = useRef(() => {}),
    latest = useRef(props);
  latest.current = props;
  const { layer, setLayer } = useView(),
    [pitch, setPitch] = useState(false),
    [msg, message] = useState("");
  const googleMode = props.route.provider === "google" || props.googlePicking;
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    if (!googleMode) return;
    const win = window as Window & { gm_authFailure?: () => void };
    const original = win.gm_authFailure;
    win.gm_authFailure = () =>
      message(
        "Google Maps authorization failed. Check the browser key and allowed referrers.",
      );
    return () => {
      win.gm_authFailure = original;
    };
  }, [googleMode]);
  useLayoutEffect(() => {
    if (googleMode)
      loadGoogle()
        .then(() => setReady(true))
        .catch(() =>
          message(
            "Google Maps failed to load. Check browser key restrictions.",
          ),
        );
  }, [googleMode]);
  useLayoutEffect(() => {
    if (googleMode && !ready) return;
    message("");
    const pick = (lat: number, lng: number) => {
      if (latest.current.picking) latest.current.onPick(lat, lng);
    };
    const m = (map.current = googleMode
      ? createGoogleMap(host.current!, pick)
      : new GL({
          container: host.current!,
          attributionControl: false,
          center: [76.5, 27.8],
          zoom: 7,
          canvasContextAttributes: { antialias: true },
          style: {
            version: 8,
            sources: {
              base:
                props.route.provider === "open" || props.picking
                  ? {
                      type: "vector",
                      url: "https://tiles.openfreemap.org/planet",
                    }
                  : {
                      type: "vector",
                      tiles: [location.origin + "/tiles/{z}/{x}/{y}.pbf"],
                      scheme: "xyz",
                      minzoom: 5,
                      maxzoom: 8,
                      bounds: [71.72, 23.25, 81.55, 30.75],
                    },
            },
            layers: [
              {
                id: "bg",
                type: "background",
                paint: { "background-color": "#28313a" },
              },
              {
                id: "land",
                type: "fill",
                source: "base",
                "source-layer": "landcover",
                paint: { "fill-color": "#192733", "fill-opacity": 0.38 },
              },
              {
                id: "water",
                type: "fill",
                source: "base",
                "source-layer": "water",
                paint: { "fill-color": "#121f2a" },
              },
              {
                id: "border",
                type: "line",
                source: "base",
                "source-layer": "boundary",
                paint: {
                  "line-color": "#91a6b6",
                  "line-width": 0.7,
                  "line-opacity": 0.55,
                  "line-dasharray": [3, 2],
                },
              },
              {
                id: "roads",
                type: "line",
                source: "base",
                "source-layer": "transportation",
                paint: {
                  "line-color": "#8096a4",
                  "line-opacity": 0.32,
                  "line-width": [
                    "match",
                    ["get", "class"],
                    ["motorway", "trunk", "primary"],
                    1,
                    0.55,
                  ],
                },
              },
            ],
          },
        }));
    if (m instanceof GL) m.on("click", (e) => pick(e.lngLat.lat, e.lngLat.lng));
    const ctx = canvas.current!.getContext("2d")!;
    let frame = 0,
      last = 0,
      dirty = true,
      points: { x: number; y: number }[] = [],
      lengths: number[] = [];
    const reduce =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      navigator.hardwareConcurrency < 4;
    function reset() {
      setPitch(false);
      const { route: r } = latest.current,
        w = host.current!.clientWidth,
        h = host.current!.clientHeight;
      const a = r.line[0],
        b = r.line.at(-1)!,
        mobile = w < 850;
      const padding = {
        top: Math.round(h * 0.12),
        bottom: Math.round(h * (mobile ? 0.21 : 0.34)),
        left: Math.round(w * (mobile ? 0.1 : 0.29)),
        right: Math.round(w * (mobile ? 0.16 : 0.29)),
      };
      if (!(m instanceof GL)) {
        m.fit(r.line, padding);
        return;
      }
      if (r.provider === "open") {
        const bounds = r.line.reduce(
          (b, p) => [
            Math.min(b[0], p[0]),
            Math.min(b[1], p[1]),
            Math.max(b[2], p[0]),
            Math.max(b[3], p[1]),
          ],
          [180, 90, -180, -90],
        );
        m.fitBounds(bounds as [number, number, number, number], {
          padding,
          duration: 0,
          maxZoom: 16,
          bearing: 0,
          pitch: 0,
        });
        dirty = true;
        return;
      }
      const bearing =
        (Math.atan2((b[0] - a[0]) * 0.885, b[1] - a[1]) * 180) / Math.PI - 59;
      m.jumpTo({
        center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        bearing,
        zoom: 7,
        pitch: 0,
      });
      const p = m.project(a as LngLatLike),
        q = m.project(b as LngLatLike);
      const zoom =
        7 +
        Math.log2(
          Math.min(
            (w * (mobile ? 0.66 : 0.41)) / Math.abs(p.x - q.x),
            (h * (mobile ? 0.58 : 0.46)) / Math.abs(p.y - q.y),
          ),
        );
      m.jumpTo({ zoom });
      m.panBy([0, h * (mobile ? 0 : 0.06)], { duration: 0 });
      dirty = true;
    }
    fit.current = reset;
    function draw(now: number) {
      if (!(m instanceof GL) && !m.ready()) return;
      const {
        route: r,
        option: o,
        progress,
        selected,
        follow,
      } = latest.current;
      const w = host.current!.clientWidth,
        h = host.current!.clientHeight,
        u = Math.max(0.8, w / 1366);
      if (dirty) {
        points = r.line.map((p) => m.project(p as [number, number]));
        dirty = false;
        lengths = [0];
        for (let i = 1; i < points.length; i++)
          lengths.push(
            lengths[i - 1] +
              Math.hypot(
                points[i].x - points[i - 1].x,
                points[i].y - points[i - 1].y,
              ),
          );
      }
      const d = Math.min(devicePixelRatio * 1.5, 2);
      if (
        canvas.current!.width !== Math.round(w * d) ||
        canvas.current!.height !== Math.round(h * d)
      ) {
        canvas.current!.width = Math.round(w * d);
        canvas.current!.height = Math.round(h * d);
      }
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const layer = useView.getState().layer;
      const anchors = r.stops.map((index, i) => ({
        index,
        vis: o.readings[i].vis,
      }));
      const bands = r.source === "Simulation" ? anchors : o.segments;
      if (layer === "Fog Density") {
        const t = reduce ? 0 : now / 7000;
        for (const [i, b] of bands.entries()) {
          const p = points[b.index],
            size = Math.min(w * 1.4, 460 * u * 2 ** (m.getZoom() - 7.4));
          if (b.vis == null || b.vis > 800) continue;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(-0.46);
          for (let j = 0; j < 2; j++) {
            ctx.globalAlpha =
              Math.min(0.37, 44 / b.vis) * (bands.length > 10 ? 0.32 : 1);
            ctx.drawImage(
              cloud,
              -size * (0.5 + 0.048 * Math.sin(t + i + j * 3)),
              -size * (0.3 + 0.05 * Math.cos(t + i)),
              size,
              size * 0.6,
            );
            ctx.scale(-1, 1);
          }
          ctx.restore();
        }
      }
      const palette = (i: number) => {
        const v = bands[i].vis;
        if (layer === "Fog Density") return riskColor(bands[i]);
        if (layer !== "Thermal") return color(v);
        const temp =
          o.readings[
            anchors.reduce(
              (a, b, k) =>
                Math.abs(b.index - bands[i].index) <
                Math.abs(anchors[a].index - bands[i].index)
                  ? k
                  : a,
              0,
            )
          ].temp;
        return temp == null
          ? "gray"
          : "hsl(" + Math.max(0, 240 - temp * 7) + " 90% 65%)";
      };
      ctx.lineJoin = ctx.lineCap = "round";
      for (const [width, alpha] of [
        [36, 0.033],
        [27, 0.042],
        [19, 0.065],
        [13, 0.095],
        [9, 0.14],
        [6, 0.7],
        [4, 1],
        [1, 0.42],
      ]) {
        ctx.lineWidth = width * u;
        ctx.globalAlpha = alpha;
        for (let i = 0; i < bands.length; i++) {
          const a = i ? bands[i].index : 0,
            b = bands[i + 1]?.index ?? points.length - 1,
            p = points[a],
            q = points[b];
          const g = ctx.createLinearGradient(p.x, p.y, q.x, q.y);
          g.addColorStop(0, palette(i));
          g.addColorStop(0.35, palette(i));
          g.addColorStop(0.65, palette(Math.min(i + 1, bands.length - 1)));
          g.addColorStop(1, palette(Math.min(i + 1, bands.length - 1)));
          ctx.strokeStyle = width === 1 ? "white" : width === 6 ? "#342c27" : g;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          for (let j = a + 1; j <= b; j++) ctx.lineTo(points[j].x, points[j].y);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      const boxes: DOMRect[] = [];
      Array.from(labels.current!.children).forEach((el, i) => {
        const p = points[r.stops[i]],
          e = el as HTMLElement,
          l = e.lastElementChild as HTMLElement;
        e.style.transform = "translate(" + p.x + "px," + p.y + "px)";
        l.style.visibility = "visible";
        const left = p.x > w * 0.69;
        for (const [x, y] of [
          [left ? -1 : 1, i === r.stops.length - 1 ? -24 : i === 4 ? -29 : 7],
          [left ? 1 : -1, -28],
          [1, 29],
          [-1, -43],
          [1, -50],
          [1, 53],
          [-1, -75],
          [-1, 63],
          [1, -84],
        ]) {
          l.style.visibility = "visible";
          l.style.left = (x === 1 ? 8 * u : -l.offsetWidth - 8 * u) + "px";
          l.style.top = y * u + "px";
          const rect = l.getBoundingClientRect();
          if (
            rect.left > 0 &&
            rect.right < w &&
            !boxes.some(
              (b) =>
                rect.left < b.right &&
                rect.right > b.left &&
                rect.top < b.bottom &&
                rect.bottom > b.top,
            )
          ) {
            boxes.push(rect);
            break;
          }
          l.style.visibility = "hidden";
        }
      });
      const j =
        progress == null
          ? r.stops[Math.max(0, selected)]
          : Math.max(
              0,
              lengths.findIndex((l) => l >= progress * lengths.at(-1)!),
            );
      const prev = points[Math.max(0, j - 1)];
      const fraction =
        progress == null || j === 0
          ? 1
          : (progress * lengths.at(-1)! - lengths[j - 1]) /
            Math.max(0.000001, lengths[j] - lengths[j - 1]);
      const p = {
          x: prev.x + (points[j].x - prev.x) * fraction,
          y: prev.y + (points[j].y - prev.y) * fraction,
        },
        a = points[Math.max(0, j - 9)],
        b = points[Math.min(points.length - 1, j + 9)];
      car.current!.style.setProperty(
        "--light",
        latest.current.option.readings[selected].vis != null &&
          latest.current.option.readings[selected].vis! < 500
          ? "1"
          : ".35",
      );
      car.current!.style.transform =
        "translate(" +
        p.x +
        "px," +
        p.y +
        "px) rotate(" +
        Math.atan2(b.y - a.y, b.x - a.x) +
        "rad)";
      if (
        follow &&
        progress != null &&
        Math.hypot(p.x - w / 2, p.y - h / 2) > 3
      )
        m instanceof GL
          ? m.setCenter(m.unproject([p.x, p.y]))
          : m.centerPixel(p.x, p.y);
    }
    let previous = latest.current,
      oldLayer = "";
    function animate(now: number) {
      if (
        dirty ||
        previous !== latest.current ||
        oldLayer !== useView.getState().layer ||
        (!reduce && now - last > 90)
      ) {
        draw(now);
        last = now;
        previous = latest.current;
        oldLayer = useView.getState().layer;
      }
      frame = requestAnimationFrame(animate);
    }
    m.on("move", () => {
      dirty = true;
    });
    const observer = new ResizeObserver(() => {
      m.resize();
      reset();
    });
    observer.observe(host.current!);
    reset();
    animate(0);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      m.remove();
      map.current = null;
      canvas.current
        ?.getContext("2d")
        ?.clearRect(0, 0, canvas.current.width, canvas.current.height);
    };
  }, [props.route.line, googleMode, ready, props.picking]);
  return (
    <section
      className={
        "map" +
        (props.picking ? " picking" : "") +
        (googleMode ? " googleMap" : "")
      }
    >
      <div ref={host} className="host" />
      <canvas ref={canvas} />
      <div hidden={googleMode && !ready} ref={labels}>
        {props.ids.map((id, i) => {
          const r = props.option.readings[i],
            v = r.vis;
          return (
            <button
              key={id}
              className={"marker " + (i === props.selected ? "active" : "")}
              style={{ color: riskColor(r) }}
              onClick={() => props.select(i)}
            >
              <span className="dot" />
              <span className="tag">
                {props.labels[i]}
                {i === 0
                  ? " (Start)"
                  : i === props.ids.length - 1
                    ? " (Destination)"
                    : ""}{" "}
                •{" "}
                <b style={{ color: v != null && v < 150 ? color(v) : "white" }}>
                  {layer === "Thermal"
                    ? temp(r.temp) + "°" + unit()
                    : r.source === "Historical estimate"
                      ? readingLabel(r)
                      : (v != null && v < 150 ? "CRITICAL FOG" : condition(v)) +
                        " (" +
                        visibility(v) +
                        ")"}
                  {props.counts[id]
                    ? " • " + props.counts[id] + " reports"
                    : ""}
                </b>
              </span>
            </button>
          );
        })}
      </div>
      <div hidden={googleMode && !ready} ref={car} className="car">
        <i />
      </div>
      <div className="controls">
        {[
          [Plus, "Zoom in", () => map.current?.zoomIn()],
          [Minus, "Zoom out", () => map.current?.zoomOut()],
          [Navigation, "North up", () => map.current?.resetNorth()],
          [
            LocateFixed,
            "Reset map",
            () => {
              fit.current();
              setPitch(false);
            },
          ],
          [Scan, "Fit route", () => fit.current()],
          [
            Maximize,
            "Fullscreen",
            () =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen(),
          ],
        ].map(([Icon, title, fn]: any) => (
          <button key={title} title={title} onClick={fn}>
            <Icon />
          </button>
        ))}
        <button
          onClick={() => {
            map.current?.easeTo({ pitch: pitch ? 0 : 50 });
            setPitch(!pitch);
          }}
        >
          {pitch ? "2D" : "3D"}
        </button>
      </div>
      <div className="layers">
        {["Fog Density", "Visibility", "Thermal", "Satellite"].map((n) => (
          <button
            key={n}
            className={layer === n ? "on" : ""}
            onClick={() => {
              message(
                n === "Satellite"
                  ? "Satellite imagery unavailable • configure a licensed raster provider"
                  : n === "Thermal"
                    ? "Forecast air temperature • blue (cold) to red (warm)"
                    : "",
              );
              if (n !== "Satellite") setLayer(n);
            }}
          >
            {n}
          </button>
        ))}
      </div>
      {msg && (
        <button className="mapmsg" onClick={() => message("")}>
          {msg} ×
        </button>
      )}
      {!googleMode && (
        <a className="credit" href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors · OpenFreeMap · OpenMapTiles
        </a>
      )}
    </section>
  );
}

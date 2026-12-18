/// <reference types="google.maps" />
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
let loading: Promise<google.maps.MapsLibrary> | undefined;
export function loadGoogle() {
  if (!loading) {
    setOptions({
      key: import.meta.env.VITE_GOOGLE_MAPS_API_KEY,
      v: "weekly",
      region: "IN",
    });
    loading = importLibrary("maps");
  }
  return loading;
}
export function createGoogleMap(
  host: HTMLElement,
  click: (lat: number, lng: number) => void,
) {
  const map = new google.maps.Map(host, {
    center: { lat: 22, lng: 78 },
    zoom: 5,
    disableDefaultUI: true,
    clickableIcons: false,
    gestureHandling: "greedy",
    renderingType: google.maps.RenderingType.VECTOR,
    headingInteractionEnabled: true,
    tiltInteractionEnabled: true,
    backgroundColor: "#28313a",
    colorScheme: "DARK",
    ...(import.meta.env.VITE_GOOGLE_MAP_ID
      ? { mapId: import.meta.env.VITE_GOOGLE_MAP_ID }
      : {}),
  });
  let redraw = () => {},
    ready = false;
  const overlay = new google.maps.OverlayView();
  overlay.onAdd = () => {};
  overlay.onRemove = () => {
    ready = false;
  };
  overlay.draw = () => {
    ready = true;
    redraw();
  };
  overlay.setMap(map);
  map.addListener("click", (e: google.maps.MapMouseEvent) => {
    if (e.latLng) click(e.latLng.lat(), e.latLng.lng());
  });
  return {
    ready: () => ready,
    on: (_: string, fn: () => void) => {
      redraw = fn;
    },
    fit: (line: number[][], padding: google.maps.Padding) => {
      const bounds = new google.maps.LatLngBounds();
      for (const [lng, lat] of line) bounds.extend({ lat, lng });
      map.fitBounds(bounds, padding);
    },
    project: ([lng, lat]: [number, number]) =>
      overlay
        .getProjection()
        .fromLatLngToContainerPixel(new google.maps.LatLng(lat, lng))!,
    centerPixel: (x: number, y: number) =>
      map.setCenter(
        overlay
          .getProjection()
          .fromContainerPixelToLatLng(new google.maps.Point(x, y))!,
      ),
    getZoom: () => (map.getZoom() ?? 6) - 1,
    zoomIn: () => map.setZoom((map.getZoom() ?? 6) + 1),
    zoomOut: () => map.setZoom((map.getZoom() ?? 6) - 1),
    resetNorth: () => map.setHeading(0),
    easeTo: ({ pitch }: { pitch: number }) => map.setTilt(pitch),
    resize: () => google.maps.event.trigger(map, "resize"),
    remove: () => {
      overlay.setMap(null);
      google.maps.event.clearInstanceListeners(map);
      host.replaceChildren();
    },
  };
}

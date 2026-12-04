import { maplibreGL } from "@maplibre/maplibre-gl-leaflet";
import L from "leaflet";
import type { LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { setWorkerUrl } from "maplibre-gl";
import maplibreWorker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(maplibreWorker);

const MAP_CREDIT =
  '<a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { LatLng } from "../lib/geo.ts";

export type MapMarker = { id: string; lat: number; lng: number; label: string; short: string };
export type MapHandle = { recenter: () => void; focus: (id: string) => void; resetPin: () => void; movePin: (point: LatLng) => void };

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export function MapView({
  center,
  markers,
  selectedId = null,
  onSelect,
  onOrigin,
  onBackground,
  interactive = true,
  zoom = 14,
  fit = false,
  className = "",
  label = "Mapa",
  ref,
}: {
  center: LatLng;
  markers?: MapMarker[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onOrigin?: (point: LatLng) => void;
  onBackground?: () => void;
  interactive?: boolean;
  zoom?: number;
  fit?: boolean;
  className?: string;
  label?: string;
  ref?: Ref<MapHandle>;
}) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const meRef = useRef<Marker | null>(null);
  const markerRefs = useRef(new Map<string, Marker>());
  const selectRef = useRef(onSelect);
  const originRef = useRef(onOrigin);
  const backgroundRef = useRef(onBackground);
  originRef.current = onOrigin;
  backgroundRef.current = onBackground;
  const fitted = useRef(false);
  const initial = useRef({ center, zoom, interactive });

  useEffect(() => {
    selectRef.current = onSelect;
  });

  useEffect(() => {
    const node = element.current;
    if (!node) return;
    const { center: start, zoom: startZoom, interactive: canMove } = initial.current;
    const map = L.map(node, {
      zoomControl: false,
      attributionControl: true,
      dragging: canMove,
      scrollWheelZoom: canMove,
      touchZoom: canMove,
      doubleClickZoom: canMove,
      boxZoom: false,
      keyboard: canMove,
      zoomSnap: 0.5,
    }).setView([start.lat, start.lng], startZoom);
    maplibreGL({
      style: "https://tiles.openfreemap.org/styles/liberty",
      attributionControl: false,
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution(MAP_CREDIT);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("click", (event) => {
      const target = event.originalEvent.target as HTMLElement | null;
      if (target?.closest(".map-pin, .leaflet-marker-icon")) return;
      if (!originRef.current) {
        backgroundRef.current?.();
        return;
      }
      meRef.current?.setLatLng(event.latlng);
      originRef.current({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    mapRef.current = map;
    const markersMap = markerRefs.current;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      meRef.current = null;
      markersMap.clear();
      fitted.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const placing = Boolean(originRef.current);
    const icon = L.divIcon({
      className: "",
      html: `<span class="${placing ? "map-origin" : "map-me"}"></span>`,
      iconSize: placing ? [32, 42] : [18, 18],
      iconAnchor: placing ? [16, 42] : [9, 9],
    });
    const next = L.latLng(center.lat, center.lng);
    if (meRef.current) {
      const previous = meRef.current.getLatLng();
      meRef.current.setLatLng(next);
      if (previous.distanceTo(next) > 80) map.flyTo(next, Math.max(map.getZoom(), 14), { duration: 0.6 });
    } else {
      const marker = L.marker(next, {
        icon,
        draggable: true,
        interactive: true,
        keyboard: false,
        zIndexOffset: 2000,
        title: "Arraste o pino para escolher o lugar",
      }).addTo(map);
      if (!placing) marker.dragging?.disable();
      marker.on("dragend", () => {
        if (!originRef.current) {
          marker.setLatLng(next);
          return;
        }
        const point = marker.getLatLng();
        originRef.current({ lat: point.lat, lng: point.lng });
      });
      meRef.current = marker;
    }
    if (!fit) map.setView(next, map.getZoom(), { animate: false });
  }, [center.lat, center.lng, fit]);

  useEffect(() => {
    const marker = meRef.current;
    if (!marker) return;
    if (onOrigin) marker.dragging?.enable();
    else marker.dragging?.disable();
  }, [onOrigin]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || !markers) return;
    layer.clearLayers();
    markerRefs.current.clear();
    for (const item of markers) {
      const selected = item.id === selectedId;
      const icon = L.divIcon({
        className: "",
        iconSize: [0, 0],
        html: `<div class="map-pin" data-selected="${selected}"><span class="map-pin-dot">${escapeHtml(item.short)}</span><span class="map-pin-label">${escapeHtml(item.label)}</span></div>`,
      });
      const marker = L.marker([item.lat, item.lng], { icon, title: item.label, zIndexOffset: selected ? 1000 : 0, riseOnHover: true });
      marker.on("click", () => selectRef.current?.(item.id));
      marker.addTo(layer);
      markerRefs.current.set(item.id, marker);
    }
    if (fit && !fitted.current && markers.length > 0) {
      const points: [number, number][] = [[center.lat, center.lng], ...markers.map((m): [number, number] => [m.lat, m.lng])];
      map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [40, 80], paddingBottomRight: [40, 80], maxZoom: 15 });
      fitted.current = true;
    }
  }, [markers, selectedId, fit, center.lat, center.lng]);

  useImperativeHandle(
    ref,
    () => ({
      recenter: () => {
        meRef.current?.setLatLng([center.lat, center.lng]);
        mapRef.current?.flyTo([center.lat, center.lng], 14, { duration: 0.6 });
      },
      resetPin: () => {
        meRef.current?.setLatLng([center.lat, center.lng]);
      },
      movePin: (point: LatLng) => {
        meRef.current?.setLatLng([point.lat, point.lng]);
        mapRef.current?.flyTo([point.lat, point.lng], 15, { duration: 0.5 });
      },
      focus: (id: string) => {
        const map = mapRef.current;
        const marker = markerRefs.current.get(id);
        if (map && marker) map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 13.5), { duration: 0.5 });
      },
    }),
    [center.lat, center.lng],
  );

  return <div ref={element} role="region" aria-label={label} className={`isolate ${className}`} />;
}

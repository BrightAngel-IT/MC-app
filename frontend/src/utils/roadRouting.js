import { Platform } from 'react-native';
import * as Location from 'expo-location';

// Dual-server OSRM road-routing engines (real driving road geometry — NOT straight-line!)
const ROUTING_ENDPOINTS = [
  (oLng, oLat, dLng, dLat) =>
    `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&alternatives=false`,
  (oLng, oLat, dLng, dLat) =>
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&alternatives=false`,
];

const fetchWithTimeout = async (url, timeoutMs = 8000) => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * Fetches a real road-following driving route between origin and destination.
 * Returns { coords: [[lat, lng], ...], distanceKm: number, durationMins: number, isRoadRoute: boolean }
 */
export const fetchRoadRoute = async (origin, destination) => {
  const oLat = Number(origin?.lat);
  const oLng = Number(origin?.lng);
  const dLat = Number(destination?.lat);
  const dLng = Number(destination?.lng);

  if (!Number.isFinite(oLat) || !Number.isFinite(oLng) || !Number.isFinite(dLat) || !Number.isFinite(dLng)) {
    return null;
  }

  for (const buildUrl of ROUTING_ENDPOINTS) {
    try {
      const url = buildUrl(oLng, oLat, dLng, dLat);
      const data = await fetchWithTimeout(url, 8500);
      const route = data?.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;

      if (Array.isArray(rawCoords) && rawCoords.length >= 2) {
        // Convert GeoJSON [lng, lat] -> Leaflet [lat, lng]
        const coords = rawCoords.map(([lng, lat]) => [lat, lng]);
        const distanceKm = Number(((route.distance || 0) / 1000).toFixed(2));
        const durationMins = Math.max(1, Math.round((route.duration || 0) / 60));
        return {
          coords,
          distanceKm,
          durationMins,
          isRoadRoute: true,
        };
      }
    } catch (err) {
      // Try next OSRM routing server automatically
      continue;
    }
  }

  return null;
};

/**
 * Gets user's current GPS coordinates cleanly across Web, Android, and iOS.
 */
export const getCurrentDeviceLocation = async () => {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: false, timeout: 7000, maximumAge: 60000 }
        );
      });
    }

    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;

    const last = await Location.getLastKnownPositionAsync({});
    if (last?.coords) {
      return { lat: last.coords.latitude, lng: last.coords.longitude };
    }
    const fresh = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    if (fresh?.coords) {
      return { lat: fresh.coords.latitude, lng: fresh.coords.longitude };
    }
    return null;
  } catch {
    return null;
  }
};

import React, { useEffect, useRef } from 'react';
import { Platform, View, StyleSheet } from 'react-native';

const WebAppointmentMap = ({
  docLocation,
  patientLocation,
  patientName,
  originLabel = 'Origin',
  routeCoords = null,
  routeInfo = null,
}) => {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const initMap = () => {
      const L = window.L;
      if (!L || !mapContainerRef.current) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const patLat = Number(patientLocation?.lat);
      const patLng = Number(patientLocation?.lng);
      const docLat = Number(docLocation?.lat);
      const docLng = Number(docLocation?.lng);

      const hasPat = Number.isFinite(patLat) && Number.isFinite(patLng);
      const hasDoc = Number.isFinite(docLat) && Number.isFinite(docLng);

      const centerLat = hasPat ? patLat : (hasDoc ? docLat : 6.9271);
      const centerLng = hasPat ? patLng : (hasDoc ? docLng : 79.8612);

      const map = L.map(mapContainerRef.current, { zoomControl: true }).setView([centerLat, centerLng], 14);
      mapInstanceRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const boundsPoints = [];

      const safeOrigin = String(originLabel || 'Origin').replace(/</g, '&lt;');
      const safeDest = String(patientName || 'Destination').replace(/</g, '&lt;');

      if (hasDoc) {
        const docIcon = L.divIcon({
          html: `<div style="background:#10B981;width:30px;height:30px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:bold;">A</div>`,
          className: '',
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        L.marker([docLat, docLng], { icon: docIcon })
          .addTo(map)
          .bindPopup(`<b>${safeOrigin}</b>`);
        boundsPoints.push([docLat, docLng]);
      }

      if (hasPat) {
        const patIcon = L.divIcon({
          html: `<div style="background:#EF4444;width:32px;height:32px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:bold;">B</div>`,
          className: '',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        L.marker([patLat, patLng], { icon: patIcon })
          .addTo(map)
          .bindPopup(`<b>${safeDest}</b>`)
          .openPopup();
        boundsPoints.push([patLat, patLng]);
      }

      // Draw REAL road-following route polyline (Google Maps style blue line with crisp halo)
      if (Array.isArray(routeCoords) && routeCoords.length >= 2) {
        // Outer white halo for sharp contrast against road tiles
        L.polyline(routeCoords, {
          color: '#FFFFFF',
          weight: 9,
          opacity: 0.9,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(map);

        const routeLine = L.polyline(routeCoords, {
          color: '#2563EB',
          weight: 5.5,
          opacity: 0.95,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(map);

        if (routeInfo?.distanceKm != null) {
          routeLine.bindPopup(
            `<b>🚗 Road Route</b><br/>Distance: ${routeInfo.distanceKm} km<br/>Est. Drive: ~${routeInfo.durationMins} mins`
          );
        }

        map.fitBounds(routeLine.getBounds(), { padding: [45, 45], maxZoom: 16 });
      } else if (boundsPoints.length === 2) {
        map.fitBounds(boundsPoints, { padding: [55, 55], maxZoom: 15 });
      }

      setTimeout(() => {
        try {
          map.invalidateSize();
        } catch (e) {}
      }, 200);
    };

    if (!window.L) {
      if (!document.getElementById('leaflet-css-link')) {
        const link = document.createElement('link');
        link.id = 'leaflet-css-link';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }
      if (!document.getElementById('leaflet-js-script')) {
        const script = document.createElement('script');
        script.id = 'leaflet-js-script';
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = initMap;
        document.head.appendChild(script);
      } else {
        const checkInterval = setInterval(() => {
          if (window.L) {
            clearInterval(checkInterval);
            initMap();
          }
        }, 120);
        return () => clearInterval(checkInterval);
      }
    } else {
      initMap();
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [
    docLocation?.lat,
    docLocation?.lng,
    patientLocation?.lat,
    patientLocation?.lng,
    patientName,
    originLabel,
    routeCoords,
    routeInfo?.distanceKm,
    routeInfo?.durationMins,
  ]);

  if (Platform.OS !== 'web') return null;

  return (
    <View style={styles.container}>
      <div
        ref={mapContainerRef}
        style={{ width: '100%', height: '100%', minHeight: 280, borderRadius: 12 }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: '100%',
    minHeight: 280,
    borderRadius: 12,
    overflow: 'hidden',
  },
});

export default WebAppointmentMap;

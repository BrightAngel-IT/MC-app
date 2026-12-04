import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Linking,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { useTheme } from '../context/themeContext';
import WebAppointmentMap from './WebAppointmentMap';
import { fetchRoadRoute, getCurrentDeviceLocation } from '../utils/roadRouting';

const buildNativeRoadMapHtml = ({ origin, destination, originLabel, destLabel, routeCoords, routeInfo }) => {
  const dLat = Number(destination?.lat);
  const dLng = Number(destination?.lng);
  const oLat = Number(origin?.lat);
  const oLng = Number(origin?.lng);

  const hasDest = Number.isFinite(dLat) && Number.isFinite(dLng);
  const hasOrigin = Number.isFinite(oLat) && Number.isFinite(oLng);

  const centerLat = hasDest ? dLat : (hasOrigin ? oLat : 6.9271);
  const centerLng = hasDest ? dLng : (hasOrigin ? oLng : 79.8612);

  const safeOriginLabel = JSON.stringify(originLabel || 'Your Location');
  const safeDestLabel = JSON.stringify(destLabel || 'Destination');
  const safeCoords = JSON.stringify(Array.isArray(routeCoords) ? routeCoords : []);
  const safeDist = JSON.stringify(routeInfo?.distanceKm ?? null);
  const safeDur = JSON.stringify(routeInfo?.durationMins ?? null);

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', { zoomControl: true }).setView([${centerLat}, ${centerLng}], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    var bounds = [];
    var originLabel = ${safeOriginLabel};
    var destLabel = ${safeDestLabel};
    var routeCoords = ${safeCoords};
    var routeDist = ${safeDist};
    var routeDur = ${safeDur};

    ${hasOrigin ? `
      var originIcon = L.divIcon({
        html: '<div style="background:#10B981;width:30px;height:30px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:bold;">A</div>',
        className: '',
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });
      L.marker([${oLat}, ${oLng}], { icon: originIcon }).addTo(map).bindPopup('<b>' + originLabel + '</b>');
      bounds.push([${oLat}, ${oLng}]);
    ` : ''}

    ${hasDest ? `
      var destIcon = L.divIcon({
        html: '<div style="background:#EF4444;width:32px;height:32px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:bold;">B</div>',
        className: '',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      });
      L.marker([${dLat}, ${dLng}], { icon: destIcon }).addTo(map).bindPopup('<b>' + destLabel + '</b>').openPopup();
      bounds.push([${dLat}, ${dLng}]);
    ` : ''}

    if (routeCoords && routeCoords.length >= 2) {
      L.polyline(routeCoords, {
        color: '#FFFFFF',
        weight: 9,
        opacity: 0.9,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(map);

      var roadLine = L.polyline(routeCoords, {
        color: '#2563EB',
        weight: 5.5,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(map);

      if (routeDist !== null) {
        roadLine.bindPopup('<b>Road Route</b><br/>' + routeDist + ' km &bull; ~' + routeDur + ' mins');
      }
      map.fitBounds(roadLine.getBounds(), { padding: [45, 45], maxZoom: 16 });
    } else if (bounds.length === 2) {
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15 });
    }
  </script>
</body>
</html>`;
};

/**
 * Reusable In-App Map Modal with REAL Road-Following Driving Directions (OSRM Dual-Server).
 * Automatically uses user's live GPS if origin isn't provided, draws the exact road path inside
 * the app on Web, Android, and iOS, and offers an optional Google Maps turn-by-turn button.
 */
const InAppRouteMapModal = ({
  visible,
  onClose,
  origin = null,
  destination = null,
  originLabel = 'Your Location',
  title = 'In-App Road Directions',
  accentColor = null,
}) => {
  const { colors } = useTheme();
  const primary = accentColor || colors.primary || '#0891b2';

  const [resolvedOrigin, setResolvedOrigin] = useState(null);
  const [routeData, setRouteData] = useState(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [routeError, setRouteError] = useState('');

  const destLat = Number(destination?.lat);
  const destLng = Number(destination?.lng);
  const hasDest = Number.isFinite(destLat) && Number.isFinite(destLng);

  const propOriginLat = Number(origin?.lat);
  const propOriginLng = Number(origin?.lng);
  const hasPropOrigin = Number.isFinite(propOriginLat) && Number.isFinite(propOriginLng);

  const loadRoute = async () => {
    if (!visible || !hasDest) return;
    setLoadingRoute(true);
    setRouteError('');
    setRouteData(null);

    try {
      let activeOrigin = hasPropOrigin ? { lat: propOriginLat, lng: propOriginLng } : null;

      if (!activeOrigin) {
        activeOrigin = await getCurrentDeviceLocation();
      }
      setResolvedOrigin(activeOrigin);

      if (activeOrigin) {
        const road = await fetchRoadRoute(activeOrigin, { lat: destLat, lng: destLng });
        if (road && road.coords?.length >= 2) {
          setRouteData(road);
        } else {
          setRouteError('Road routing server busy — tap Retry or use Google Maps.');
        }
      } else {
        setRouteError('Enable GPS location to draw the road route from your current position.');
      }
    } catch {
      setRouteError('Could not load road directions right now.');
    } finally {
      setLoadingRoute(false);
    }
  };

  useEffect(() => {
    if (visible && hasDest) {
      loadRoute();
    } else if (!visible) {
      setRouteData(null);
      setRouteError('');
    }
  }, [visible, destLat, destLng, propOriginLat, propOriginLng]);

  const effectiveOrigin = hasPropOrigin
    ? { lat: propOriginLat, lng: propOriginLng }
    : resolvedOrigin;

  const nativeHtml = useMemo(() => {
    if (!visible || !hasDest || Platform.OS === 'web') return '';
    return buildNativeRoadMapHtml({
      origin: effectiveOrigin,
      destination: { lat: destLat, lng: destLng },
      originLabel: origin?.label || originLabel,
      destLabel: destination?.label || 'Destination',
      routeCoords: routeData?.coords || null,
      routeInfo: routeData,
    });
  }, [visible, hasDest, effectiveOrigin?.lat, effectiveOrigin?.lng, destLat, destLng, origin?.label, originLabel, destination?.label, routeData]);

  const openGoogleMaps = () => {
    if (!hasDest) {
      const addr = destination?.address || destination?.label || '';
      if (!addr) {
        Alert.alert('Location Unavailable', 'No coordinates or address saved for this destination.');
        return;
      }
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`);
      return;
    }

    const url = effectiveOrigin
      ? `https://www.google.com/maps/dir/?api=1&origin=${effectiveOrigin.lat},${effectiveOrigin.lng}&destination=${destLat},${destLng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`;

    Linking.openURL(url).catch(() => {
      Alert.alert('Error', 'Unable to launch Google Maps.');
    });
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <Ionicons name="map" size={21} color={primary} />
              <View style={{ marginLeft: 8, flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                  {destination?.label || title}
                </Text>
                {!!destination?.subtitle && (
                  <Text style={{ fontSize: 11, color: colors.textLight }} numberOfLines={1}>
                    {destination.subtitle}
                  </Text>
                )}
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          {/* Road Route Stats Bar */}
          <View style={[styles.statsBar, { backgroundColor: colors.surfaceLight || '#F8FAFC', borderBottomColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {loadingRoute ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <ActivityIndicator size="small" color={primary} />
                    <Text style={{ fontSize: 12, fontWeight: '600', color: primary }}>
                      Calculating road route...
                    </Text>
                  </View>
                ) : routeData ? (
                  <>
                    <View style={[styles.routeBadge, { backgroundColor: '#2563EB18' }]}>
                      <Ionicons name="car" size={14} color="#2563EB" />
                      <Text style={{ fontSize: 12.5, fontWeight: 'bold', color: '#2563EB' }}>
                        {routeData.distanceKm} km by road
                      </Text>
                    </View>
                    <View style={[styles.routeBadge, { backgroundColor: '#10B98118' }]}>
                      <Ionicons name="time-outline" size={14} color="#059669" />
                      <Text style={{ fontSize: 12.5, fontWeight: 'bold', color: '#059669' }}>
                        ~{routeData.durationMins} mins
                      </Text>
                    </View>
                  </>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 11.5, color: colors.textLight, flexShrink: 1 }}>
                      {routeError || 'Showing pinned location on map'}
                    </Text>
                    {hasDest && (
                      <TouchableOpacity
                        onPress={loadRoute}
                        style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: primary + '18' }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: primary }}>Retry Route</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>

              {!!destination?.address && (
                <Text style={{ fontSize: 11.5, color: colors.textLight, marginTop: 4 }} numberOfLines={2}>
                  📍 {destination.address}
                </Text>
              )}
            </View>
          </View>

          {/* Interactive In-App Road Map */}
          <View style={styles.mapWrapper}>
            {hasDest ? (
              Platform.OS === 'web' ? (
                <WebAppointmentMap
                  docLocation={effectiveOrigin}
                  patientLocation={{ lat: destLat, lng: destLng }}
                  originLabel={origin?.label || originLabel}
                  patientName={destination?.label || 'Destination'}
                  routeCoords={routeData?.coords || null}
                  routeInfo={routeData}
                />
              ) : (
                <WebView
                  key={`${effectiveOrigin?.lat || 'none'}-${routeData?.coords?.length || 0}`}
                  originWhitelist={['*']}
                  source={{ html: nativeHtml }}
                  style={{ flex: 1 }}
                  javaScriptEnabled
                  domStorageEnabled
                  scrollEnabled={false}
                />
              )
            ) : (
              <View style={styles.noCoords}>
                <Ionicons name="map-outline" size={40} color={colors.textLight} />
                <Text style={{ color: colors.textLight, fontSize: 13, marginTop: 8, textAlign: 'center' }}>
                  Exact GPS coordinates are not saved for this location.
                </Text>
              </View>
            )}
          </View>

          {/* Legend */}
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: '#10B981' }]} />
              <Text style={[styles.legendText, { color: colors.textLight }]}>{origin?.label || originLabel}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: '#EF4444' }]} />
              <Text style={[styles.legendText, { color: colors.textLight }]} numberOfLines={1}>
                {destination?.label || 'Destination'}
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.lineSample, { backgroundColor: '#2563EB' }]} />
              <Text style={[styles.legendText, { color: colors.textLight }]}>Road Route</Text>
            </View>
          </View>

          {/* Footer Actions */}
          <View style={styles.footerRow}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surfaceLight || '#F1F5F9' }]}
              onPress={onClose}
            >
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.text }}>Close</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: '#2563EB' }]}
              onPress={openGoogleMaps}
            >
              <Ionicons name="navigate" size={16} color="#fff" />
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#fff' }}>Turn-by-Turn (Google Maps)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  card: {
    width: '100%',
    maxWidth: 640,
    borderRadius: 18,
    overflow: 'hidden',
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 15.5,
    fontWeight: 'bold',
  },
  closeBtn: {
    padding: 4,
    marginLeft: 8,
  },
  statsBar: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  routeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  mapWrapper: {
    height: Platform.OS === 'web' ? 350 : 320,
    width: '100%',
    backgroundColor: '#E2E8F0',
  },
  noCoords: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '33%',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  lineSample: {
    width: 16,
    height: 4,
    borderRadius: 2,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    paddingTop: 4,
  },
  secondaryBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default InAppRouteMapModal;

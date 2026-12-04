import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, Platform, Linking, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/themeContext';
import WebAppointmentMap from './WebAppointmentMap';
import { WebView } from 'react-native-webview';
import { fetchRoadRoute, getCurrentDeviceLocation } from '../utils/roadRouting';

const buildNativeHtml = (doc, pat, name, routeCoords, roadInfo) => {
  const safeCoords = JSON.stringify(Array.isArray(routeCoords) ? routeCoords : []);
  const safeDist = JSON.stringify(roadInfo?.distanceKm ?? null);
  const safeDur = JSON.stringify(roadInfo?.durationMins ?? null);

  return `
<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>body,html,#map{margin:0;padding:0;height:100%;width:100%;font-family:-apple-system,sans-serif;}</style>
</head><body><div id="map"></div>
<script>
  var pat = [${pat.lat}, ${pat.lng}];
  var doc = ${doc ? `[${doc.lat}, ${doc.lng}]` : 'null'};
  var routeCoords = ${safeCoords};
  var routeDist = ${safeDist};
  var routeDur = ${safeDur};

  var map = L.map('map').setView(pat, 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
  function badge(c, t) {
    return L.divIcon({
      className: '',
      html: '<div style="background:' + c + ';width:28px;height:28px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:bold;">' + t + '</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
  }
  L.marker(pat, { icon: badge('#EF4444', 'B') }).addTo(map).bindPopup('<b>' + ${JSON.stringify(name)} + '</b>').openPopup();

  if (doc) {
    L.marker(doc, { icon: badge('#10B981', 'A') }).addTo(map).bindPopup('<b>Doctor Location</b>');
  }

  if (routeCoords && routeCoords.length >= 2) {
    L.polyline(routeCoords, { color: '#FFFFFF', weight: 9, opacity: 0.9, lineJoin: 'round', lineCap: 'round' }).addTo(map);
    var poly = L.polyline(routeCoords, { color: '#2563EB', weight: 5.5, opacity: 0.95, lineJoin: 'round', lineCap: 'round' }).addTo(map);
    if (routeDist !== null) {
      poly.bindPopup('<b>Road Route</b><br/>' + routeDist + ' km &bull; ~' + routeDur + ' mins');
    }
    map.fitBounds(poly.getBounds(), { padding: [40, 40], maxZoom: 16 });
  } else if (doc) {
    map.fitBounds([doc, pat], { padding: [50, 50], maxZoom: 15 });
  }
</script></body></html>`;
};

const AppointmentMapModal = ({
  visible,
  onClose,
  appointment,
  doctorProfile,
  distanceInKm,
  travelFee,
  totalAmount
}) => {
  const { colors } = useTheme();

  const [roadInfo, setRoadInfo] = useState({ distanceKm: null, durationMins: null, coords: null });
  const [loadingRoad, setLoadingRoad] = useState(false);
  const [liveDocLocation, setLiveDocLocation] = useState(null);

  const docLat = doctorProfile?.locationLat ?? liveDocLocation?.lat;
  const docLng = doctorProfile?.locationLng ?? liveDocLocation?.lng;
  const patLat = appointment?.locationLat;
  const patLng = appointment?.locationLng;
  const patientName = appointment?.patient?.user?.fullName || 'Patient';
  const patientAddress = appointment?.patient?.address;

  // Real Road Driving Route & Distance via Dual-Server OSRM (with live GPS fallback if profile location missing)
  useEffect(() => {
    let active = true;
    if (!visible || !patLat || !patLng) {
      setRoadInfo({ distanceKm: null, durationMins: null, coords: null });
      return;
    }

    const loadRoad = async () => {
      setLoadingRoad(true);
      try {
        let origin = doctorProfile?.locationLat && doctorProfile?.locationLng
          ? { lat: Number(doctorProfile.locationLat), lng: Number(doctorProfile.locationLng) }
          : null;

        if (!origin) {
          origin = await getCurrentDeviceLocation();
          if (active && origin) setLiveDocLocation(origin);
        }

        if (origin) {
          const road = await fetchRoadRoute(origin, { lat: Number(patLat), lng: Number(patLng) });
          if (active && road) {
            setRoadInfo({
              distanceKm: road.distanceKm.toFixed(1),
              durationMins: road.durationMins,
              coords: road.coords,
            });
          }
        }
      } catch (e) {
        console.log('Road routing error:', e.message);
      } finally {
        if (active) setLoadingRoad(false);
      }
    };

    loadRoad();
    return () => { active = false; };
  }, [visible, doctorProfile?.locationLat, doctorProfile?.locationLng, patLat, patLng]);

  const nativeHtml = useMemo(() => {
    if (!visible || !patLat || !patLng || Platform.OS === 'web') return '';
    return buildNativeHtml(
      docLat && docLng ? { lat: docLat, lng: docLng } : null,
      { lat: patLat, lng: patLng },
      patientName,
      roadInfo.coords,
      roadInfo
    );
  }, [visible, docLat, docLng, patLat, patLng, patientName, roadInfo]);

  if (!appointment) return null;

  const handleOpenGoogleMaps = () => {
    let url = '';
    if (patLat && patLng) {
      if (docLat && docLng) {
        url = `https://www.google.com/maps/dir/?api=1&origin=${docLat},${docLng}&destination=${patLat},${patLng}`;
      } else {
        url = `https://www.google.com/maps/dir/?api=1&destination=${patLat},${patLng}`;
      }
    } else if (appointment.visitAddress || patientAddress) {
      url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(appointment.visitAddress || patientAddress)}`;
    }

    if (url) {
      Linking.openURL(url).catch(() => {});
    }
  };

  const hasCoordinates = !!(patLat && patLng);
  const displayDistance = roadInfo.distanceKm != null ? `${roadInfo.distanceKm} km (Road)` : (distanceInKm != null ? `${distanceInKm} km` : 'N/A');

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalBg}>
        <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Patient Location & Driving Route</Text>
              <Text style={[styles.modalSub, { color: colors.textLight }]}>
                {patientName} • {appointment.symptoms || 'Consultation'}
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Quick Metrics Bar */}
            <View style={styles.metricsContainer}>
              <View style={[styles.metricBox, { backgroundColor: colors.primaryLight || '#EFF6FF', borderColor: colors.primary }]}>
                <Ionicons name="navigate-circle" size={22} color={colors.primary} />
                <View style={{ marginLeft: 8 }}>
                  <Text style={[styles.metricLabel, { color: colors.primary }]}>Driving Distance</Text>
                  <Text style={[styles.metricValue, { color: colors.text }]}>
                    {displayDistance}
                  </Text>
                </View>
              </View>

              {roadInfo.durationMins != null ? (
                <View style={[styles.metricBox, { backgroundColor: '#F0FDF4', borderColor: '#22C55E' }]}>
                  <Ionicons name="car-outline" size={22} color="#15803D" />
                  <View style={{ marginLeft: 8 }}>
                    <Text style={[styles.metricLabel, { color: '#15803D' }]}>Driving Time</Text>
                    <Text style={[styles.metricValue, { color: '#166534' }]}>
                      ~{roadInfo.durationMins} mins
                    </Text>
                  </View>
                </View>
              ) : null}

              <View style={[styles.metricBox, { backgroundColor: '#ECFDF5', borderColor: '#10B981' }]}>
                <Ionicons name="cash" size={22} color="#10B981" />
                <View style={{ marginLeft: 8 }}>
                  <Text style={[styles.metricLabel, { color: '#059669' }]}>Total Fee</Text>
                  <Text style={[styles.metricValue, { color: '#047857' }]}>
                    Rs. {Number(totalAmount || 0).toLocaleString()}
                  </Text>
                </View>
              </View>
            </View>

            {/* Target Visit Destination (Where Doctor Visits) */}
            <View style={[styles.addressCard, { backgroundColor: colors.surfaceLight || '#F8FAFC', borderColor: colors.primary }]}>
              <Ionicons name="navigate-circle" size={24} color={colors.primary} style={{ marginTop: 2 }} />
              <View style={{ marginLeft: 10, flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={[styles.addressTitle, { color: colors.primary, fontWeight: 'bold' }]}>🎯 Visit Destination (Doctor Visits Here)</Text>
                </View>
                <Text style={[styles.addressText, { color: colors.text, fontWeight: '600', fontSize: 13, marginTop: 2 }]}>
                  {appointment.visitAddress || patientAddress || (hasCoordinates ? `GPS: ${patLat.toFixed(5)}, ${patLng.toFixed(5)}` : 'Address not registered')}
                </Text>
                {appointment.patient?.user?.phone && (
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}
                    onPress={() => Linking.openURL(`tel:${appointment.patient.user.phone}`)}
                  >
                    <Ionicons name="call" size={14} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontWeight: 'bold', marginLeft: 4, fontSize: 13 }}>
                      Call Patient: {appointment.patient.user.phone}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Booked From Device Location (Safety / Audit) */}
            {((appointment.bookedAtLat && appointment.bookedAtLng) || appointment.bookedAtAddress) ? (
              <View style={[styles.addressCard, { backgroundColor: colors.surfaceLight || '#F8FAFC', borderColor: colors.border, marginTop: 8 }]}>
                <Ionicons name="business-outline" size={18} color={colors.textLight} style={{ marginTop: 2 }} />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={[styles.addressTitle, { color: colors.textLight, fontSize: 12 }]}>📍 Booked From (Patient's location when booking)</Text>
                  <Text style={[styles.addressText, { color: colors.textLight, fontSize: 12 }]}>
                    {appointment.bookedAtAddress || `GPS: ${appointment.bookedAtLat?.toFixed(5)}, ${appointment.bookedAtLng?.toFixed(5)}`}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Map Container with Real Road Driving Path */}
            {hasCoordinates ? (
              <View style={styles.mapWrapper}>
                {loadingRoad && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, backgroundColor: '#EFF6FF' }}>
                    <ActivityIndicator size="small" color="#2563EB" />
                    <Text style={{ fontSize: 11.5, color: '#1D4ED8', fontWeight: '600' }}>Loading real road directions...</Text>
                  </View>
                )}
                {Platform.OS === 'web' ? (
                  <WebAppointmentMap
                    docLocation={docLat && docLng ? { lat: docLat, lng: docLng } : null}
                    patientLocation={{ lat: patLat, lng: patLng }}
                    originLabel="Doctor Location"
                    patientName={patientName}
                    routeCoords={roadInfo.coords}
                    routeInfo={roadInfo}
                  />
                ) : (
                  <WebView
                    key={`${docLat || 'none'}-${roadInfo.coords?.length || 0}`}
                    style={styles.nativeMap}
                    originWhitelist={['*']}
                    javaScriptEnabled
                    domStorageEnabled
                    nestedScrollEnabled
                    source={{ html: nativeHtml }}
                  />
                )}

                {/* Map Legend */}
                <View style={[styles.mapLegend, { backgroundColor: colors.surface }]}>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
                    <Text style={[styles.legendText, { color: colors.textLight }]}>Doctor Spot</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: '#EF4444' }]} />
                    <Text style={[styles.legendText, { color: colors.textLight }]}>Patient Destination</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: '#2563EB', width: 14, height: 4, borderRadius: 2 }]} />
                    <Text style={[styles.legendText, { color: '#2563EB', fontWeight: 'bold' }]}>Road Driving Path</Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={[styles.noCoordsBox, { backgroundColor: colors.surfaceLight || '#F8FAFC' }]}>
                <Ionicons name="map-outline" size={38} color={colors.textLight} />
                <Text style={[styles.noCoordsText, { color: colors.textLight }]}>
                  Live coordinates are not saved for this appointment. You can still navigate using the address.
                </Text>
              </View>
            )}

            {/* Fee Breakdown Card */}
            <View style={[styles.feeCard, { backgroundColor: colors.surfaceLight || '#F8FAFC', borderColor: colors.border }]}>
              <Text style={[styles.feeCardTitle, { color: colors.text }]}>Fee Breakdown (Doctorta Enna Gana):</Text>
              <View style={styles.feeRow}>
                <Text style={{ color: colors.textLight }}>Base Doctor Booking Fee:</Text>
                <Text style={{ fontWeight: '600', color: colors.text }}>
                  Rs. {Number(doctorProfile?.bookingFee || 0).toLocaleString()}
                </Text>
              </View>
              <View style={styles.feeRow}>
                <Text style={{ color: colors.textLight }}>
                  Travel Mileage Fee ({displayDistance}):
                </Text>
                <Text style={{ fontWeight: '600', color: colors.text }}>
                  Rs. {Number(travelFee || 0).toLocaleString()}
                </Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.feeRow}>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: colors.text }}>Total Earnings:</Text>
                <Text style={{ fontWeight: 'bold', fontSize: 17, color: '#10B981' }}>
                  Rs. {Number(totalAmount || 0).toLocaleString()}
                </Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[styles.navBtn, { backgroundColor: '#2563EB' }]}
                onPress={handleOpenGoogleMaps}
              >
                <Ionicons name="navigate" size={18} color="#fff" />
                <Text style={styles.navBtnText}>Open in Google Maps Navigation</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 580,
    maxHeight: '92%',
    borderRadius: 16,
    padding: 18,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: 'bold',
  },
  modalSub: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  metricsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  metricBox: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 14,
    fontWeight: 'bold',
    marginTop: 1,
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  addressTitle: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  addressText: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  mapWrapper: {
    height: 280,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
    position: 'relative',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  nativeMap: {
    flex: 1,
  },
  mapLegend: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    opacity: 0.95,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 6,
  },
  legendText: {
    fontSize: 11,
  },
  noCoordsBox: {
    padding: 30,
    alignItems: 'center',
    borderRadius: 12,
    marginBottom: 12,
  },
  noCoordsText: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
  },
  feeCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  feeCardTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  divider: {
    height: 1,
    marginVertical: 6,
  },
  actionRow: {
    marginTop: 4,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    gap: 8,
  },
  navBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
});

export default AppointmentMapModal;

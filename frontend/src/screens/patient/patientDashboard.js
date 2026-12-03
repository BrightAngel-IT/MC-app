import React, { useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, SafeAreaView, Dimensions, Alert, Platform, Animated } from 'react-native';
import { AuthContext } from '../../context/authContext';
import { useTheme } from '../../context/themeContext';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageSwitchButton } from '../../components/LanguageSelectorModal';
import { SIZES } from '../../styles/theme';
import { FontAwesome5, MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import TimeFilter from '../../components/TimeFilter';
import RecentsList from '../../components/RecentsList';
import NearbyProfessionalsMap from '../../components/NearbyProfessionalsMap';
import * as Location from 'expo-location';

import NotificationBell from '../../components/NotificationBell';
import AsyncStorage from '@react-native-async-storage/async-storage';

/* Notifications temporarily disabled for Expo Go
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
*/

const { width } = Dimensions.get('window');

const getServicesList = (t) => [
  { id: '1', title: t('srv_consult_doctor'), icon: 'stethoscope', type: 'fa5', color: '#0891b2', action: 'DoctorSearch' },
  { id: '2', title: t('srv_home_nurse'), icon: 'user-nurse', type: 'fa5', color: '#059669', action: 'NurseScreen' },
  { id: '3', title: t('srv_medical_tests'), icon: 'microscope', type: 'fa5', color: '#8b5cf6', action: 'LabTechSearch' },
  { id: '4', title: t('srv_pharmacy'), icon: 'pill', type: 'mci', color: '#f59e0b', action: 'PharmacyScreen' },
  { id: '5', title: t('srv_ambulance'), icon: 'ambulance', type: 'mci', color: '#e11d48', action: 'ParamedicSearch' },
  { id: '7', title: t('srv_elder_care'), icon: 'human-cane', type: 'mci', color: '#14b8a6', action: 'CaregiverSearch' },
  { id: '8', title: t('srv_equipment'), icon: 'wheelchair-accessibility', type: 'mci', color: '#64748b', action: 'AllProductsScreen' },
  { id: '9', title: t('srv_elder_homes'), icon: 'home-heart', type: 'mci', color: '#f97316', action: 'ElderHomeSearch' },
  { id: '10', title: t('srv_billing'), icon: 'file-invoice-dollar', type: 'fa5', color: '#0f766e', action: 'PatientFinance' },
  { id: '11', title: t('srv_ai_assistant'), icon: 'robot', type: 'mci', color: '#6366f1', action: 'Chatbot' },
];

const PatientDashboard = ({ navigation }) => {
  const { user, logout } = useContext(AuthContext);
  const { colors, isDarkMode, toggleTheme } = useTheme();
  const { t } = useLanguage();
  
  const [stats, setStats] = useState({ active: 0, completed: 0, canceled: 0 });
  const [recents, setRecents] = useState([]);
  const [timeFilter, setTimeFilter] = useState('all');
  const [todayAppointments, setTodayAppointments] = useState(0);
  const [missingProfileFields, setMissingProfileFields] = useState([]);
  const [profileCompletionPercent, setProfileCompletionPercent] = useState(100);

  const MISSING_FIELD_LABELS = {
    phone: 'Phone',
    address: 'Address',
    nicNumber: 'NIC',
    emergencyContact: 'Emergency Contact',
    dob: 'Date of Birth',
  };

  const PROFESSIONAL_BOOKING_SCREENS = [
    'DoctorSearch',
    'NurseScreen',
    'LabTechSearch',
    'ParamedicSearch',
    'CaregiverSearch',
    'ElderHomeSearch',
  ];

  const requireCompleteProfileForBooking = (targetScreen, targetParams) => {
    if (PROFESSIONAL_BOOKING_SCREENS.includes(targetScreen) && missingProfileFields.length > 0) {
      const missingText = missingProfileFields.map(f => MISSING_FIELD_LABELS[f] || f).join(', ');
      const msg = `Your profile is only ${profileCompletionPercent}% complete.\n\nMissing details: ${missingText}\n\nPlease complete 100% of your account details before booking a healthcare professional.`;
      if (Platform.OS === 'web') {
        const goFill = window.confirm(`${msg}\n\nClick OK to fill your account details now.`);
        if (goFill) {
          navigation.navigate('ProfileTab', { autoEdit: true });
        }
      } else {
        Alert.alert(
          `Profile Incomplete (${profileCompletionPercent}%)`,
          msg,
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Complete Profile',
              onPress: () => navigation.navigate('ProfileTab', { autoEdit: true }),
            },
          ]
        );
      }
      return false;
    }
    navigation.navigate(targetScreen, targetParams);
    return true;
  };
  
  const styles = getStyles(colors);
  const SERVICES = getServicesList(t);

  // Floating Chatbot Bouncing / Jumping Animation
  const jumpAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        // Jump Up
        Animated.timing(jumpAnim, {
          toValue: -14,
          duration: 350,
          useNativeDriver: true,
        }),
        // Land Down
        Animated.timing(jumpAnim, {
          toValue: 0,
          duration: 350,
          useNativeDriver: true,
        }),
        // Small Bounce Up
        Animated.timing(jumpAnim, {
          toValue: -6,
          duration: 200,
          useNativeDriver: true,
        }),
        // Land Back Down
        Animated.timing(jumpAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        // Rest Pause between jumps
        Animated.delay(1800),
      ])
    ).start();
  }, [jumpAnim]);

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          if (Platform.OS === 'web') {
            window.alert('Please allow location access. This app needs your location to find nearby healthcare professionals and calculate accurate fees.');
          } else {
            Alert.alert('Location Required', 'Please allow location access to find nearby healthcare professionals and calculate accurate fees.');
          }
        }
      } catch (e) {
        console.log('Location permission error:', e);
      }
    })();
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [timeFilter])
  );

  const fetchDashboard = async () => {
    try {
      const res = await api.get(`/patient/dashboard?filter=${timeFilter}`);
      setStats(res.data.stats || { active: 0, completed: 0, canceled: 0 });
      setRecents(res.data.recents || []);

      const allApts = res.data.appointments || [];
      const today = new Date();
      const todayApts = allApts.filter(apt => {
          const d = new Date(apt.scheduledDate);
          return d.getDate() === today.getDate() &&
                 d.getMonth() === today.getMonth() &&
                 d.getFullYear() === today.getFullYear() &&
                 (apt.status === 'PENDING' || apt.status === 'CONFIRMED');
      });
      setTodayAppointments(todayApts.length);
      checkAndScheduleNotification(todayApts.length);

      // Check if patient account details (phone, address, NIC, etc.) still need to be filled
      api.get('/patient/profile')
        .then((profRes) => {
          const missing = profRes.data?.missingFields || [];
          setMissingProfileFields(missing);
          const pct =
            typeof profRes.data?.completionPercentage === 'number'
              ? profRes.data.completionPercentage
              : Math.round(((5 - missing.length) / 5) * 100);
          setProfileCompletionPercent(pct);
        })
        .catch(() => {});

    } catch (err) {
      console.log('Failed to fetch dashboard');
    }
  };

  const checkAndScheduleNotification = async (count) => {
    if (count === 0) return;
    try {
      const todayStr = new Date().toDateString();
      const lastNotified = await AsyncStorage.getItem('lastPatientAppointmentNotified');
      
      if (lastNotified !== todayStr) {
        const { status } = await Notifications.getPermissionsAsync();
        let finalStatus = status;
        if (status !== 'granted') {
          const { status: newStatus } = await Notifications.requestPermissionsAsync();
          finalStatus = newStatus;
        }
        
        if (finalStatus === 'granted') {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: "Healthcare Reminder 📅",
              body: `You have ${count} appointment(s) scheduled for today. Check your dashboard!`,
              sound: true,
            },
            trigger: { seconds: 5 }, 
          });
          await AsyncStorage.setItem('lastPatientAppointmentNotified', todayStr);
        }
      }
    } catch (e) {
      console.log('Notification error', e);
    }
  };

  const handleSOS = () => {
    const triggerLogic = async () => {
      try {
        let { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert("Permission Denied", "Location access is required to dispatch an ambulance.");
          return;
        }

        let location = await Location.getCurrentPositionAsync({});
        
        await api.post('/patient/sos', {
          locationLat: location.coords.latitude,
          locationLng: location.coords.longitude,
          type: 'EMERGENCY'
        });

        if (Platform.OS === 'web') {
          window.alert('SOS TRIGGERED\nDispatching ambulance to your location immediately!');
        } else {
          Alert.alert('SOS TRIGGERED', 'Dispatching ambulance to your location immediately!');
        }
      } catch (error) {
        console.error(error);
        if (Platform.OS === 'web') window.alert("Failed to send SOS. Please check your internet connection.");
        else Alert.alert("Error", "Failed to send SOS. Please check your internet connection.");
      }
    };

    if (Platform.OS === 'web') {
      const confirmWeb = window.confirm("Are you sure you want to trigger an Emergency SOS? A paramedic will be dispatched to your current location immediately.");
      if (confirmWeb) triggerLogic();
    } else {
      Alert.alert(
        "Emergency SOS",
        "Are you sure you want to trigger an Emergency SOS? A paramedic will be dispatched to your current location immediately.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Trigger SOS", style: "destructive", onPress: triggerLogic }
        ]
      );
    }
  };

  const handleServiceClick = (service) => {
    if (service.action !== 'ComingSoon') {
      requireCompleteProfileForBooking(service.action, service.params);
    } else {
      if (Platform.OS === 'web') {
        window.alert('Coming Soon\nThis service will be available in the next update.');
      } else {
        Alert.alert('Coming Soon', 'This service will be available in the next update.');
      }
    }
  };

  const renderRecentAppointment = (apt) => {
    let activityText = 'Appointment Booked';
    let badgeText = apt.status || 'PENDING';
    if (apt.status === 'COMPLETED') {
      activityText = 'Appointment Completed';
      badgeText = 'COMPLETED';
    } else if (apt.status === 'CANCELED_BY_DOCTOR') {
      activityText = 'Canceled by Doctor';
      badgeText = 'CANCELED';
    } else if (apt.status === 'CANCELED_BY_PATIENT') {
      activityText = 'Canceled by You';
      badgeText = 'CANCELED';
    } else if (apt.status === 'CANCELED') {
      activityText = 'Appointment Canceled';
      badgeText = 'CANCELED';
    } else if (apt.status === 'IN_PROGRESS') {
      activityText = 'In Progress';
      badgeText = 'ACTIVE';
    } else if (apt.status === 'CONFIRMED') {
      activityText = 'Appointment Confirmed';
      badgeText = 'CONFIRMED';
    } else if (apt.status === 'PENDING') {
      badgeText = 'PENDING';
    }

    return (
      <TouchableOpacity key={apt.id} style={styles.recentItem} onPress={() => navigation.navigate('AppointmentsTab')}>
        <View style={[styles.recentItemLeft, { flex: 1, marginRight: 10 }]}>
          <View style={styles.iconCircle}>
            <FontAwesome5 name="user-md" size={16} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.recentTitle} numberOfLines={1}>{activityText}</Text>
            <Text style={styles.recentSub} numberOfLines={1}>
              Dr. {apt.professional?.user?.fullName || 'Unknown'} • {new Date(apt.updatedAt || apt.createdAt || apt.scheduledDate).toLocaleString()}
            </Text>
          </View>
        </View>
        <View style={[
          styles.statusBadge,
          { flexShrink: 0 },
          apt.status === 'PENDING' ? styles.bgWarning : (apt.status === 'CONFIRMED' ? styles.bgPrimary : (apt.status === 'COMPLETED' ? styles.bgSuccess : styles.bgDanger))
        ]}>
          <Text style={styles.statusText} numberOfLines={1}>{badgeText}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header Area */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.appName}>{t('app_name')}</Text>
          <Text style={styles.welcomeText}>{t('hello')}, {user?.fullName || 'Guest'}</Text>
        </View>
        <View style={styles.headerRight}>
          <LanguageSwitchButton compact={true} />
          <TouchableOpacity onPress={() => navigation.navigate('PatientFinance')} style={styles.themeBtn} title="My Billing & Finance">
            <FontAwesome5 name="receipt" size={18} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Calendar')} style={styles.themeBtn}>
            <MaterialCommunityIcons name="calendar-month" size={22} color={colors.primary} />
          </TouchableOpacity>
          <NotificationBell />
          <TouchableOpacity onPress={toggleTheme} style={styles.themeBtn}>
            <Text style={styles.themeBtnText}>{isDarkMode ? '☀️' : '🌙'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={logout} style={styles.themeBtn}>
            <Ionicons name="log-out-outline" size={22} color={colors.danger || '#ef4444'} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        
        {/* Incomplete Profile Banner (e.g., after Google Sign-In) */}
        {missingProfileFields.length > 0 && (
          <TouchableOpacity
            style={styles.profileIncompleteBanner}
            onPress={() => navigation.navigate('ProfileTab', { autoEdit: true })}
            activeOpacity={0.85}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.profileIncompleteIcon}>
                <Ionicons name="person-add" size={20} color="#d97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.profileIncompleteTitle}>
                  Complete Your Profile ({profileCompletionPercent}%) to Book Services
                </Text>
                <Text style={styles.profileIncompleteSub}>
                  Missing: {missingProfileFields.map(f => MISSING_FIELD_LABELS[f] || f).join(', ')}
                </Text>
              </View>
              <View style={styles.profileIncompleteBtn}>
                <Text style={styles.profileIncompleteBtnText}>Fill Now →</Text>
              </View>
            </View>
            <View style={styles.bannerProgressTrack}>
              <View
                style={[
                  styles.bannerProgressFill,
                  { width: `${profileCompletionPercent}%` },
                ]}
              />
            </View>
          </TouchableOpacity>
        )}

        {/* SOS Button */}
        <TouchableOpacity style={styles.sosButton} onPress={handleSOS} activeOpacity={0.8}>
          <Text style={styles.sosText}>{t('sos_emergency')}</Text>
          <Text style={styles.sosSubtext}>{t('sos_subtext')}</Text>
        </TouchableOpacity>

        {/* Hero Banner */}
        <View style={styles.heroBanner}>
          <View style={styles.badgeContainer}>
            <Text style={styles.badgeText}>{t('hero_badge')}</Text>
          </View>
          <Text style={styles.heroTitle}>{t('hero_title')}</Text>
          
          <View style={styles.heroActions}>
            <TouchableOpacity 
              style={[styles.primaryBtn, { backgroundColor: colors.roles.PATIENT.primary }]}
              onPress={() => requireCompleteProfileForBooking('DoctorSearch')}
            >
              <Text style={styles.primaryBtnText}>{t('book_doctor_visit')}</Text>
            </TouchableOpacity>
            
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => requireCompleteProfileForBooking('NurseScreen')}>
              <Text style={styles.secondaryBtnText}>{t('home_nurse_btn')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        

        {/* Today's Appointments Banner */}
        {todayAppointments > 0 && (
          <TouchableOpacity style={styles.todayBanner} onPress={() => navigation.navigate('AppointmentsTab')}>
            <MaterialCommunityIcons name="calendar-alert" size={24} color="#fff" style={{marginRight: 10}} />
            <View style={{flex: 1}}>
              <Text style={styles.todayBannerTitle}>{t('appointment_today')}</Text>
              <Text style={styles.todayBannerText}>{t('appointment_today_desc', { count: todayAppointments })}</Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Active Appointments Banner */}
        {stats.active > 0 && (
          <TouchableOpacity style={styles.activeBanner} onPress={() => navigation.navigate('AppointmentsTab')}>
            <View style={styles.activeBannerIndicator} />
            <View style={styles.activeBannerTextCol}>
              <Text style={styles.activeBannerTitle}>{t('active_appointments', { count: stats.active })}</Text>
              <Text style={styles.activeBannerSub}>{t('tap_view_gps')}</Text>
            </View>
            <FontAwesome5 name="chevron-right" size={16} color={colors.roles.PATIENT.accent} />
          </TouchableOpacity>
        )}

        {/* Service Grid */}
        <NearbyProfessionalsMap />
        <Text style={styles.sectionTitle}>{t('our_services')}</Text>
        <View style={styles.grid}>
          {SERVICES.map(service => (
            <TouchableOpacity 
              key={service.id} 
              style={styles.gridItem} 
              onPress={() => handleServiceClick(service)}
              activeOpacity={0.7}
            >
              <View style={styles.iconContainer}>
                {service.type === 'fa5' ? (
                  <FontAwesome5 name={service.icon} size={22} color={service.color} />
                ) : (
                  <MaterialCommunityIcons name={service.icon} size={26} color={service.color} />
                )}
              </View>
              <Text style={styles.gridItemText}>{service.title}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <RecentsList 
          title="Recent Appointments" 
          items={recents} 
          renderItem={renderRecentAppointment} 
          onSeeAll={() => navigation.navigate('AppointmentsTab')} 
        />

      </ScrollView>

      {/* Floating AI Chatbot Button with Playful Jump Animation */}
      <Animated.View 
        style={[
          styles.floatingContainer, 
          { transform: [{ translateY: jumpAnim }] }
        ]} 
        pointerEvents="box-none"
      >
        <TouchableOpacity
          style={styles.floatingChatBtn}
          onPress={() => navigation.navigate('Chatbot')}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="robot" size={26} color="#fff" />
          <View style={styles.chatBadge}>
            <Text style={styles.chatBadgeText}>AI</Text>
          </View>
        </TouchableOpacity>
      </Animated.View>
    </SafeAreaView>
  );
};

const getStyles = (colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    minHeight: 56,
  },
  headerLeft: {
    flexShrink: 1,
    marginRight: 6,
  },
  appName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  welcomeText: {
    color: colors.textLight,
    fontSize: 12,
    marginTop: 1,
    fontWeight: '500',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  themeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  themeBtnText: {
    fontSize: 16,
  },
  langPill: {
    backgroundColor: colors.roles.PATIENT.accent,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  langText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 12,
  },
  logoutBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  logoutText: {
    color: colors.textLight,
    fontSize: 12,
    fontWeight: '600',
  },
  scrollContent: {
    padding: SIZES.padding,
    paddingBottom: 110,
  },
  sosButton: {
    backgroundColor: colors.danger,
    borderRadius: SIZES.radiusLg,
    padding: 18,
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: colors.danger,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  sosText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  sosSubtext: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
    marginTop: 4,
    fontWeight: '500',
  },
  heroBanner: {
    backgroundColor: colors.surface,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  badgeContainer: {
    backgroundColor: colors.roles.PATIENT.bgTint,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.roles.PATIENT.accent,
  },
  badgeText: {
    color: colors.roles.PATIENT.textTint,
    fontSize: 12,
    fontWeight: 'bold',
  },
  heroTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 24,
    lineHeight: 28,
  },
  heroActions: {
    flexDirection: 'row',
    gap: 12,
  },
  primaryBtn: {
    flex: 1,
    maxWidth: 220,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    shadowColor: colors.roles.PATIENT.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 13,
    textAlign: 'center',
  },
  secondaryBtn: {
    flex: 1,
    maxWidth: 220,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: SIZES.radius,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    backgroundColor: colors.surfaceLight,
  },
  secondaryBtnText: {
    color: colors.text,
    fontWeight: 'bold',
    fontSize: 13,
    textAlign: 'center',
  },
  todayBanner: {
    backgroundColor: colors.roles.PATIENT.primary,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    elevation: 4,
    shadowColor: colors.roles.PATIENT.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  todayBannerTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 4,
  },
  todayBannerText: {
    color: '#fff',
    fontSize: 13,
    opacity: 0.95,
  },
  activeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 16,
    borderRadius: SIZES.radius,
    borderWidth: 1,
    borderColor: colors.roles.PATIENT.accent,
    marginBottom: 24,
    shadowColor: colors.roles.PATIENT.accent,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  activeBannerIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.success,
    marginRight: 12,
  },
  activeBannerTextCol: {
    flex: 1,
  },
  activeBannerTitle: {
    color: colors.text,
    fontWeight: 'bold',
    fontSize: 14,
  },
  activeBannerSub: {
    color: colors.textLight,
    fontSize: 12,
    marginTop: 2,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'space-between',
  },
  gridItem: {
    width: (width - (SIZES.padding * 2) - 16) / 2, // Changed to 2 columns for better visibility
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    alignItems: 'center',
    marginBottom: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  gridItemText: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
  },
  recentItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, backgroundColor: colors.surface, borderRadius: SIZES.radius, borderWidth: 1, borderColor: colors.border },
  recentItemLeft: { flexDirection: 'row', alignItems: 'center' },
  iconCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary + '15', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  recentTitle: { fontSize: 16, fontWeight: 'bold', color: colors.text },
  recentSub: { fontSize: 12, color: colors.textLight, marginTop: 4 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  bgWarning: { backgroundColor: colors.warning + '20' },
  bgPrimary: { backgroundColor: colors.primary + '20' },
  bgSuccess: { backgroundColor: colors.success + '20' },
  bgDanger: { backgroundColor: colors.danger + '20' },
  statusText: { fontSize: 12, fontWeight: 'bold', color: colors.text },
  floatingContainer: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    width: 60,
    height: 60,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  glowRing: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#818cf8',
  },
  floatingChatBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#6366f1',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    borderWidth: 2,
    borderColor: '#a5b4fc',
  },
  chatBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#10b981',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  chatBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  profileIncompleteBanner: {
    backgroundColor: '#f59e0b18',
    borderWidth: 1.5,
    borderColor: '#f59e0b60',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    gap: 10,
  },
  bannerProgressTrack: {
    width: '100%',
    height: 7,
    backgroundColor: '#f59e0b25',
    borderRadius: 4,
    overflow: 'hidden',
  },
  bannerProgressFill: {
    height: '100%',
    backgroundColor: '#d97706',
    borderRadius: 4,
  },
  profileIncompleteIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f59e0b25',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileIncompleteTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#d97706',
  },
  profileIncompleteSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  profileIncompleteBtn: {
    backgroundColor: '#d97706',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  profileIncompleteBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: 'bold',
  },
});

export default PatientDashboard;

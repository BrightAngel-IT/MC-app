import React, { useState, useEffect, useContext , useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert, Modal, TextInput, Switch, Platform, ActivityIndicator } from 'react-native';
import { useTheme } from '../../context/themeContext';
import { AuthContext } from '../../context/authContext';
import { useLanguage } from '../../context/LanguageContext';
import { LanguageSwitchButton } from '../../components/LanguageSelectorModal';
import api from '../../api/axios';
import { FontAwesome5, Ionicons, MaterialIcons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SIZES } from '../../styles/theme';
import TimeFilter from '../../components/TimeFilter';
import RecentsList from '../../components/RecentsList';
import NotificationBell from '../../components/NotificationBell';
import { searchLocationByName } from '../../utils/geocode';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import MapComponent from '../../components/MapComponent';
import FloatingChatbotButton from '../../components/FloatingChatbotButton';

/* Notifications disabled for localhost
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
*/

const ProfessionalDashboard = ({ navigation }) => {
  const { colors } = useTheme();
  const { user } = useContext(AuthContext);
  const { t } = useLanguage();
  
  const [stats, setStats] = useState({ pending: 0, homeVisits: 0, completed: 0, canceled: 0 });
  const [recents, setRecents] = useState([]);
  const [timeFilter, setTimeFilter] = useState('all');
  const [refreshing, setRefreshing] = useState(false);
  const [todayAppointments, setTodayAppointments] = useState(0);
  const [mapModalVisible, setMapModalVisible] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState({ latitude: 7.8731, longitude: 80.7718, latitudeDelta: 0.1, longitudeDelta: 0.1 });
  const [locationLat, setLocationLat] = useState(null);
  const [locationLng, setLocationLng] = useState(null);
   const [isUpdatingLocation, setIsUpdatingLocation] = useState(false);
  
  const [serviceRadius, setServiceRadius] = useState('10');
  const [bookingFee, setBookingFee] = useState('0');
  const [isAvailable, setIsAvailable] = useState(true);
  const [walletBalance, setWalletBalance] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [missingBankFields, setMissingBankFields] = useState([]);
  const [bankCompletionPercent, setBankCompletionPercent] = useState(100);

  const BANK_FIELD_LABELS = {
    bankName: 'Bank Name',
    bankAccountNumber: 'Account Number',
    bankAccountHolderName: 'Account Holder Name',
    bankBranchName: 'Branch Name',
  };

  const handleOpenLocationSetup = () => {
    if (missingBankFields.length > 0) {
      const missingText = missingBankFields.map(f => BANK_FIELD_LABELS[f] || f).join(', ');
      const msg = `Your Bank Account Details are only ${bankCompletionPercent}% complete.\n\nMissing: ${missingText}\n\nPlease complete 100% of your Bank Account Details in Edit Profile before setting up your working location.`;
      if (Platform.OS === 'web') {
        const goEdit = window.confirm(`${msg}\n\nClick OK to add your Bank Account Details now.`);
        if (goEdit) navigation.navigate('EditProfessionalProfile');
      } else {
        Alert.alert(
          `Bank Details Required (${bankCompletionPercent}%)`,
          msg,
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Add Bank Details', onPress: () => navigation.navigate('EditProfessionalProfile') },
          ]
        );
      }
      return;
    }
    setMapModalVisible(true);
  };

  useFocusEffect(
    useCallback(() => {
      fetchDashboard();
    }, [timeFilter])
  );

  
  
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  const getCurrentLocation = async () => {
    setIsGettingLocation(true);
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Permission to access location was denied. Please enable it in settings.');
        setIsGettingLocation(false);
        return;
      }

      let location = await Location.getCurrentPositionAsync({});
      setSelectedRegion({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1
      });
    } catch (error) {
      console.error('Error getting location:', error);
      Alert.alert('Error', 'Failed to get your current location.');
    } finally {
      setIsGettingLocation(false);
    }
  };

  const searchLocation = async () => {
    if (!searchQuery.trim()) return;
    setIsSearchingLocation(true);
    try {
      const result = await searchLocationByName(searchQuery.trim());
      if (result) {
        setSelectedRegion({
          latitude: result.latitude,
          longitude: result.longitude,
          latitudeDelta: 0.1,
          longitudeDelta: 0.1
        });
      } else {
        Alert.alert('Location Not Found', 'Could not find the location you searched for.');
      }
    } catch (error) {
      console.error('Error searching location:', error);
      Alert.alert('Error', 'Failed to search location.');
    } finally {
      setIsSearchingLocation(false);
    }
  };


  const updateWorkingArea = async (lat, lng) => {
    try {
      setIsUpdatingLocation(true);
      await api.put('/professional/profile', { locationLat: lat, locationLng: lng, serveEverywhere: false, serviceRadius: parseInt(serviceRadius) || 10, availabilityStatus: isAvailable ? 'AVAILABLE' : 'UNAVAILABLE', bookingFee: parseFloat(bookingFee) || 0 });
      setLocationLat(lat);
      setLocationLng(lng);
      setMapModalVisible(false);
      Alert.alert('Success', 'Working Area updated successfully!');
    } catch (err) {
      console.log('Update error', err);
      const errMsg = err.response?.data?.message || 'Failed to update location';
      if (Platform.OS === 'web') {
        window.alert(errMsg);
      } else {
        Alert.alert('Location Blocked', errMsg);
      }
    } finally {
      setIsUpdatingLocation(false);
    }
  };

  const fetchDashboard = async () => {
    try {
      const response = await api.get(`/professional/dashboard?filter=${timeFilter}`);
      setStats(response.data.stats);
      setRecents(response.data.recents);
      
      if (response.data.profile) {
        const prof = response.data.profile;
        if (prof.locationLat) setLocationLat(prof.locationLat);
        if (prof.locationLng) setLocationLng(prof.locationLng);
        // removed serveEverywhere
        if (prof.serviceRadius) setServiceRadius(prof.serviceRadius.toString());
        if (prof.bookingFee !== undefined && prof.bookingFee !== null) setBookingFee(prof.bookingFee.toString());
        if (prof.availabilityStatus) setIsAvailable(prof.availabilityStatus === 'AVAILABLE');
        if (prof.walletBalance !== undefined && prof.walletBalance !== null) {
          setWalletBalance(Number(prof.walletBalance));
        }
      }

      const missingBank = response.data.missingBankFields || [];
      setMissingBankFields(missingBank);
      const bankPct =
        typeof response.data.bankCompletionPercentage === 'number'
          ? response.data.bankCompletionPercentage
          : Math.round(((4 - missingBank.length) / 4) * 100);
      setBankCompletionPercent(bankPct);
      
      const allApts = response.data.appointments || [];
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

    } catch (error) {
      console.log('Error fetching dashboard');
    } finally {
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchDashboard();
  };

  const checkAndScheduleNotification = async (count) => {
    if (count === 0) return;
    try {
      const todayStr = new Date().toDateString();
      const lastNotified = await AsyncStorage.getItem('lastAppointmentNotifiedDate');
      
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
              title: "Appointment Reminder 📅",
              body: `You have ${count} appointment(s) scheduled for today. Please check your dashboard!`,
              sound: true,
            },
            trigger: { seconds: 5 }, 
          });
          await AsyncStorage.setItem('lastAppointmentNotifiedDate', todayStr);
        }
      }
    } catch (e) {
      console.log('Notification error', e);
    }
  };

  const renderRecentAppointment = (apt) => {
    const isCanceled = apt.status?.startsWith('CANCELED');
    const badgeLabel =
      apt.status === 'CANCELED_BY_DOCTOR'
        ? 'CANCELED'
        : apt.status === 'CANCELED_BY_PATIENT'
        ? 'CANCELED'
        : apt.status === 'IN_PROGRESS'
        ? 'ACTIVE'
        : apt.status || 'PENDING';
    const subNote =
      apt.status === 'CANCELED_BY_DOCTOR'
        ? ' • Canceled by You'
        : apt.status === 'CANCELED_BY_PATIENT'
        ? ' • Canceled by Patient'
        : '';

    return (
      <View style={styles.recentItem}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
          <View style={styles.iconCircle}>
            <FontAwesome5 name="user" size={16} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.recentTitle} numberOfLines={1}>{apt.patient?.user?.fullName || 'Patient'}</Text>
            <Text style={styles.recentSub} numberOfLines={1}>
              {new Date(apt.scheduledDate).toLocaleDateString()}{subNote}
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.statusBadge,
            { flexShrink: 0 },
            apt.status === 'PENDING'
              ? styles.bgWarning
              : apt.status === 'CONFIRMED'
              ? styles.bgPrimary
              : isCanceled
              ? { backgroundColor: '#fee2e2' }
              : styles.bgSuccess,
          ]}
        >
          <Text style={[styles.statusText, isCanceled && { color: '#991b1b' }]} numberOfLines={1}>
            {badgeLabel}
          </Text>
        </View>
      </View>
    );
  };

  const styles = getStyles(colors);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    <ScrollView 
      style={styles.container} 
      contentContainerStyle={{ paddingBottom: 110 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
    >
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Dr. {user?.fullName}</Text>
          <Text style={styles.roleText}>{user?.role}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, backgroundColor: colors.primary + '20', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, alignSelf: 'flex-start' }}>
            <Ionicons name="location" size={12} color={colors.primary} />
            <Text style={{ fontSize: 12, color: colors.primary, marginLeft: 4, fontWeight: 'bold' }}>
              {!locationLat ? t('service_not_set') : (!isAvailable ? t('currently_unavailable') : t('service_radius', { radius: serviceRadius || 10 }))}
            </Text>
          </View>
        </View>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0}}>
          <LanguageSwitchButton compact={true} />
          <TouchableOpacity onPress={() => navigation.navigate('ProfessionalWallet')} style={styles.headerIconBtn}>
            <Ionicons name="wallet-outline" size={22} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleOpenLocationSetup} style={styles.headerIconBtn}>
            <Ionicons name='map-outline' size={22} color={missingBankFields.length > 0 ? '#d97706' : colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Calendar')} style={styles.headerIconBtn}>
            <Ionicons name="calendar-outline" size={22} color={colors.primary} />
          </TouchableOpacity>
          <NotificationBell />
        </View>
      </View>

      {/* Bank Account Details Required Banner (Must reach 100% before setting working location) */}
      {missingBankFields.length > 0 && (
        <TouchableOpacity
          onPress={() => navigation.navigate('EditProfessionalProfile')}
          activeOpacity={0.85}
          style={{
            marginHorizontal: SIZES.padding,
            marginTop: 12,
            backgroundColor: '#f59e0b18',
            borderWidth: 1.5,
            borderColor: '#f59e0b60',
            borderRadius: 14,
            padding: 12,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: '#f59e0b25', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="business" size={20} color="#d97706" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#d97706' }}>
                Add Bank Details ({bankCompletionPercent}%) to Unlock Location Setup
              </Text>
              <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 2 }}>
                Missing: {missingBankFields.map(f => BANK_FIELD_LABELS[f] || f).join(', ')}
              </Text>
            </View>
            <View style={{ backgroundColor: '#d97706', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
              <Text style={{ color: '#fff', fontSize: 11, fontWeight: 'bold' }}>Add Now →</Text>
            </View>
          </View>
          <View style={{ width: '100%', height: 7, backgroundColor: '#f59e0b25', borderRadius: 4, overflow: 'hidden' }}>
            <View style={{ width: `${bankCompletionPercent}%`, height: '100%', backgroundColor: '#d97706', borderRadius: 4 }} />
          </View>
        </TouchableOpacity>
      )}

      {/* Quick Wallet Summary Card with Live Balance */}
      <TouchableOpacity 
        style={[
          styles.quickWalletCard, 
          { 
            backgroundColor: colors.surface, 
            borderColor: walletBalance < 0 ? '#ef4444' : colors.border,
            borderLeftWidth: 4,
            borderLeftColor: walletBalance < 0 ? '#ef4444' : (walletBalance > 0 ? '#10b981' : colors.primary)
          }
        ]}
        onPress={() => navigation.navigate('ProfessionalWallet')}
        activeOpacity={0.85}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
          <View style={[
            styles.walletCircle, 
            { backgroundColor: walletBalance < 0 ? '#fee2e2' : (walletBalance > 0 ? '#dcfce7' : colors.primary + '18') }
          ]}>
            <Ionicons 
              name="wallet" 
              size={22} 
              color={walletBalance < 0 ? '#dc2626' : (walletBalance > 0 ? '#16a34a' : colors.primary)} 
            />
          </View>
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={{ fontSize: 11, color: colors.textLight, fontWeight: '700', letterSpacing: 0.5 }}>
              {t('my_wallet_earnings')}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
              <Text style={{ 
                fontSize: 18, 
                fontWeight: 'bold', 
                color: walletBalance < 0 ? '#dc2626' : (walletBalance > 0 ? '#16a34a' : colors.text),
                marginRight: 8
              }}>
                {walletBalance < 0 ? `-Rs. ${Math.abs(walletBalance).toFixed(2)}` : `Rs. ${walletBalance.toFixed(2)}`}
              </Text>
              <View style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 4,
                backgroundColor: walletBalance < 0 ? '#fef2f2' : '#f0fdf4'
              }}>
                <Text style={{ 
                  fontSize: 10, 
                  fontWeight: 'bold', 
                  color: walletBalance < 0 ? '#b91c1c' : '#15803d' 
                }}>
                  {walletBalance < 0 ? t('due_to_company') : t('available_balance')}
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.primary, marginRight: 2 }}>{t('common_manage')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </View>
      </TouchableOpacity>

      {/* Consultation Packages Banner Card */}
      {user?.role !== 'PARAMEDIC' && (
        <TouchableOpacity 
          style={styles.packagesCard}
          onPress={() => navigation.navigate('ProfessionalPackages')}
          activeOpacity={0.85}
        >
          <View style={styles.packagesIconWrap}>
            <MaterialCommunityIcons name="package-variant-closed" size={24} color="#0284c7" />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.packagesCardTitle}>Consultation Packages</Text>
              <View style={styles.newBadge}>
                <Text style={styles.newBadgeText}>NEW</Text>
              </View>
            </View>
            <Text style={styles.packagesCardSub}>Offer specialized checkups with flat or combined fees</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
        </TouchableOpacity>
      )}

      {todayAppointments > 0 && (
        <View style={styles.bannerContainer}>
          <Ionicons name="calendar" size={24} color="#fff" style={{marginRight: 10}} />
          <View style={{flex: 1}}>
            <Text style={styles.bannerTitle}>{t('appointment_today')}</Text>
            <Text style={styles.bannerText}>{t('appointment_today_desc', { count: todayAppointments })}</Text>
          </View>
        </View>
      )}

      <TimeFilter selected={timeFilter} onSelect={setTimeFilter} />

      <View style={styles.statsGrid}>
        <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('AppointmentsTab', {statusFilter: 'PENDING'})}>
          <Text style={styles.statTitle}>{t('common_pending')}</Text>
          <Text style={[styles.statCount, {color: colors.warning}]}>{stats.pending}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('AppointmentsTab', {statusFilter: 'CONFIRMED'})}>
          <Text style={styles.statTitle}>{t('common_confirmed')}</Text>
          <Text style={[styles.statCount, {color: colors.primary}]}>{stats.homeVisits}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('AppointmentsTab', {statusFilter: 'COMPLETED'})}>
          <Text style={styles.statTitle}>{t('common_completed')}</Text>
          <Text style={[styles.statCount, {color: colors.success}]}>{stats.completed}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.statCard} onPress={() => navigation.navigate('AppointmentsTab', {statusFilter: 'CANCELED'})}>
          <Text style={styles.statTitle}>{t('common_canceled')}</Text>
          <Text style={[styles.statCount, {color: colors.danger}]}>{stats.canceled}</Text>
        </TouchableOpacity>
      </View>

      <RecentsList 
        title={t('recent_appointments')} 
        items={recents} 
        renderItem={renderRecentAppointment} 
        onSeeAll={() => navigation.navigate('AppointmentsTab')} 
      />
          <Modal visible={mapModalVisible} animationType="slide">
        <View style={{ flex: 1 }}>
          <View style={{ padding: 15, backgroundColor: colors.background, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 40 : 15 }}>
            <Text style={{ fontSize: 18, fontWeight: 'bold', color: colors.text }}>Select Working Area</Text>
            <TouchableOpacity onPress={() => setMapModalVisible(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          
          <View style={{ flex: 1 }}>
            
            <View style={{ flexDirection: 'row', padding: 10, backgroundColor: 'white', zIndex: 10 }}>
              <TextInput 
                style={{ flex: 1, borderWidth: 1, borderColor: '#ddd', borderRadius: 5, padding: 10, marginRight: 10 }}
                placeholder="Search area (e.g. Colombo)"
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={searchLocation}
              />
              <TouchableOpacity 
                style={{ backgroundColor: colors.primary, padding: 10, borderRadius: 5, justifyContent: 'center', alignItems: 'center', minWidth: 50, marginRight: 10 }}
                onPress={searchLocation}
                disabled={isSearchingLocation}
              >
                {isSearchingLocation ? <ActivityIndicator size="small" color="white" /> : <Ionicons name="search" size={20} color="white" />}
              </TouchableOpacity>
              <TouchableOpacity 
                style={{ backgroundColor: '#28a745', padding: 10, borderRadius: 5, justifyContent: 'center', alignItems: 'center', minWidth: 50 }}
                onPress={getCurrentLocation}
                disabled={isGettingLocation}
              >
                {isGettingLocation ? <ActivityIndicator size="small" color="white" /> : <MaterialIcons name="my-location" size={20} color="white" />}
              </TouchableOpacity>
            </View>
            {mapModalVisible && (
              <MapComponent selectedRegion={selectedRegion} setSelectedRegion={setSelectedRegion}  serviceRadius={serviceRadius} isAvailable={isAvailable} />
            )}
            
            
            <View style={{ position: 'absolute', bottom: 30, left: 20, right: 20, backgroundColor: 'rgba(255,255,255,0.9)', padding: 15, borderRadius: 10 }}>
              {user?.role !== 'ELDER_HOME' && (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: (!locationLat ? 5 : 15), paddingBottom: (!locationLat ? 5 : 15), borderBottomWidth: (!locationLat ? 0 : 1), borderBottomColor: '#ddd' }}>
                <Text style={{ fontWeight: 'bold', fontSize: 16, color: !locationLat ? '#999' : '#000' }}>Currently Available</Text>
                <Switch value={isAvailable} onValueChange={setIsAvailable} trackColor={{ true: colors.primary }} />
              </View>
              {!locationLat && (
                <Text style={{ color: 'red', fontSize: 12, marginBottom: 15, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: '#ddd' }}>
                  Please set your available service area first to enable availability.
                </Text>
              )}
              </>
              )}
              
              {user?.role !== 'ELDER_HOME' && isAvailable && (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15 }}>
                    <Text style={{ flex: 1, fontWeight: 'bold' }}>Service Radius (km):</Text>
                      <TextInput 
                        style={{ borderWidth: 1, borderColor: '#ccc', borderRadius: 5, padding: 8, width: 60, textAlign: 'center' }}
                        keyboardType="numeric"
                        value={serviceRadius}
                        onChangeText={setServiceRadius}
                      />
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15 }}>
                      <Text style={{ flex: 1, fontWeight: 'bold' }}>Booking Fee (Rs.):</Text>
                      <TextInput 
                        style={{ borderWidth: 1, borderColor: '#ccc', borderRadius: 5, padding: 8, width: 80, textAlign: 'center' }}
                        keyboardType="numeric"
                        value={bookingFee}
                        onChangeText={setBookingFee}
                      />
                    </View>
                  </>
              )}
              
              <TouchableOpacity 
                style={{ backgroundColor: (user?.role !== 'ELDER_HOME' && !isAvailable) ? '#ccc' : colors.primary, padding: 15, borderRadius: 10, alignItems: 'center', marginTop: (user?.role === 'ELDER_HOME' || isAvailable) ? 0 : 10 }}
                onPress={() => updateWorkingArea(selectedRegion.latitude, selectedRegion.longitude)}
                disabled={isUpdatingLocation || (user?.role !== 'ELDER_HOME' && !isAvailable)}
              >
                {isUpdatingLocation ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16 }}>Confirm Location</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </ScrollView>

      {/* Floating AI Assistant (Fixed over screen, outside ScrollView) */}
      <FloatingChatbotButton bottomOffset={24} />
    </View>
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
    paddingVertical: 18,
    paddingTop: Platform.OS === 'ios' ? 54 : 18,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  headerIconBtn: {
    padding: 3,
  },
  greeting: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: 0.5,
  },
  roleText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
    marginTop: 4,
    letterSpacing: 1,
  },
  quickWalletCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 20,
    marginTop: 15,
    marginBottom: 5,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  walletCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  packagesCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 20,
    marginTop: 8,
    marginBottom: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#bae6fd',
    backgroundColor: '#f0f9ff',
  },
  packagesIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#e0f2fe',
    justifyContent: 'center',
    alignItems: 'center',
  },
  packagesCardTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0369a1',
  },
  packagesCardSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  newBadge: {
    backgroundColor: '#0284c7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  newBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: 'bold',
  },
  bannerContainer: {
    flexDirection: 'row',
    margin: 20,
    padding: 24,
    borderRadius: 24,
    alignItems: 'center',
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  bannerTitle: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 8,
  },
  bannerText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 15,
    lineHeight: 22,
  },
  section: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 20,
    letterSpacing: 0.5,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 15,
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  statCard: {
    backgroundColor: colors.surface,
    width: '47%',
    padding: 20,
    borderRadius: 20,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  statTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textLight,
    marginBottom: 8,
  },
  statCount: {
    fontSize: 32,
    fontWeight: '800',
  },
  recentItem: {
    backgroundColor: colors.surface,
    padding: 16,
    marginHorizontal: 0,
    marginBottom: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  recentTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  recentSub: {
    fontSize: 13,
    color: colors.textLight,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  bgWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
  },
  bgPrimary: {
    backgroundColor: colors.primary + '20',
  },
  bgSuccess: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});

export default ProfessionalDashboard;
// Force rebuild




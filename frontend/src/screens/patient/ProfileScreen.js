import React, { useContext, useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, TextInput, ActivityIndicator, Image, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AuthContext } from '../../context/authContext';
import { useTheme } from '../../context/themeContext';
import { useLanguage } from '../../context/LanguageContext';
import LanguageSelectorModal from '../../components/LanguageSelectorModal';
import { SIZES } from '../../styles/theme';
import { FontAwesome5, Ionicons, MaterialIcons } from '@expo/vector-icons';
import api from '../../api/axios';

const ProfileScreen = ({ navigation, route }) => {
  const { user, logout, checkStatus } = useContext(AuthContext);
  const { colors, isDarkMode, toggleTheme } = useTheme();
  const { language, languages, t } = useLanguage();
  const [langModalVisible, setLangModalVisible] = useState(false);
  
  const currentLang = languages.find(l => l.code === language) || languages[0];
  const styles = getStyles(colors);

  const isPatient = user?.role === 'PATIENT' || user?.role === 'OVERSEAS_GUARDIAN';

  const [distanceCharge, setDistanceCharge] = useState('50');
  const [updatingSettings, setUpdatingSettings] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [profileImage, setProfileImage] = useState(null);
  const [adminContact, setAdminContact] = useState({ phone: '', email: '' });
  const [showHelpCenter, setShowHelpCenter] = useState(false);

  // Patient Account Details state
  const [patientProfile, setPatientProfile] = useState(null);
  const [missingFields, setMissingFields] = useState([]);
  const [loadingPatientProfile, setLoadingPatientProfile] = useState(false);
  const [editingPatient, setEditingPatient] = useState(false);
  const [savingPatient, setSavingPatient] = useState(false);
  const [patientForm, setPatientForm] = useState({
    fullName: '',
    phone: '',
    address: '',
    nicNumber: '',
    emergencyContact: '',
    dob: '',
  });
  const [patientFormError, setPatientFormError] = useState('');
  const [patientFormSuccess, setPatientFormSuccess] = useState('');

  const formatDobInput = (dobValue) => {
    if (!dobValue) return '';
    const d = new Date(dobValue);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().split('T')[0];
  };

  const resolveImage = (imgPath) => {
    if (!imgPath) return null;
    if (imgPath.startsWith('http') || imgPath.startsWith('data:image')) return imgPath;
    const baseUrl = api.defaults.baseURL ? api.defaults.baseURL.replace('/api', '') : 'http://localhost:5000';
    return `${baseUrl}${imgPath}`;
  };

  const fetchProfileData = async () => {
    try {
      if (isPatient) {
        setLoadingPatientProfile(true);
        const res = await api.get('/patient/profile');
        const profile = res.data?.getPatient;
        if (profile) {
          setPatientProfile(profile);
          setMissingFields(res.data?.missingFields || []);
          setPatientForm({
            fullName: profile.fullName || profile.user?.fullName || user?.fullName || '',
            phone: profile.user?.phone || '',
            address: profile.address || '',
            nicNumber: profile.nicNumber || '',
            emergencyContact: profile.emergencyContact || '',
            dob: formatDobInput(profile.dob),
          });
        }
      } else if (user?.role !== 'ADMIN') {
        const res = await api.get('/professional/profile');
        if (res.data?.profileImage) {
          setProfileImage(res.data.profileImage);
        }
      }
    } catch (e) {
      console.log('Profile fetch error:', e?.message);
    } finally {
      setLoadingPatientProfile(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchProfileData();
      if (route?.params?.autoEdit && isPatient) {
        setEditingPatient(true);
        navigation.setParams?.({ autoEdit: false });
      }
    }, [user?.id, route?.params?.autoEdit])
  );

  const handleSavePatientDetails = async () => {
    setPatientFormError('');
    setPatientFormSuccess('');

    if (!patientForm.fullName.trim()) {
      setPatientFormError('Full name is required.');
      return;
    }
    if (patientForm.phone.trim() && !/^\d{10}$/.test(patientForm.phone.trim())) {
      setPatientFormError('Phone number must be exactly 10 digits (e.g., 0771234567).');
      return;
    }
    if (patientForm.emergencyContact.trim() && !/^\d{10}$/.test(patientForm.emergencyContact.trim())) {
      setPatientFormError('Emergency contact must be exactly 10 digits.');
      return;
    }
    if (patientForm.dob.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(patientForm.dob.trim())) {
      setPatientFormError('Date of Birth must be in YYYY-MM-DD format (e.g., 1995-08-15).');
      return;
    }

    try {
      setSavingPatient(true);
      const res = await api.put('/patient/profile', {
        fullName: patientForm.fullName.trim(),
        phone: patientForm.phone.trim(),
        address: patientForm.address.trim(),
        nicNumber: patientForm.nicNumber.trim(),
        emergencyContact: patientForm.emergencyContact.trim(),
        dob: patientForm.dob.trim() || null,
      });

      if (res.data?.getPatient) {
        setPatientProfile(res.data.getPatient);
        setMissingFields(res.data.missingFields || []);
      }
      if (checkStatus) {
        await checkStatus();
      }
      setEditingPatient(false);
      setPatientFormSuccess('Account details saved successfully!');
      setTimeout(() => setPatientFormSuccess(''), 4000);
    } catch (err) {
      setPatientFormError(err.response?.data?.message || 'Failed to update account details.');
    } finally {
      setSavingPatient(false);
    }
  };

  const FIELD_LABELS = {
    phone: 'Phone Number',
    address: 'Home Address',
    nicNumber: 'NIC Number',
    emergencyContact: 'Emergency Contact',
    dob: 'Date of Birth',
  };

  // Live completion tracking (updates as user types in edit mode, or reflects saved profile in view mode)
  const isPhoneValid = (v) => /^\d{10}$/.test(String(v || '').trim());
  const isAddressValid = (v) => String(v || '').trim().length >= 3;
  const isNicValid = (v) => String(v || '').trim().length >= 5;
  const isEmergencyValid = (v) => /^\d{10}$/.test(String(v || '').trim());
  const isDobValid = (v) => {
    const s = String(v || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return !isNaN(new Date(s).getTime());
  };

  const liveFieldStatus = editingPatient
    ? {
        phone: isPhoneValid(patientForm.phone),
        address: isAddressValid(patientForm.address),
        nicNumber: isNicValid(patientForm.nicNumber),
        emergencyContact: isEmergencyValid(patientForm.emergencyContact),
        dob: isDobValid(patientForm.dob),
      }
    : {
        phone: !missingFields.includes('phone'),
        address: !missingFields.includes('address'),
        nicNumber: !missingFields.includes('nicNumber'),
        emergencyContact: !missingFields.includes('emergencyContact'),
        dob: !missingFields.includes('dob'),
      };

  const completedCount = Object.values(liveFieldStatus).filter(Boolean).length;
  const completionPercent = Math.round((completedCount / 5) * 100);
  const progressColor =
    completionPercent === 100
      ? '#10b981'
      : completionPercent >= 60
      ? '#f59e0b'
      : '#ef4444';

  const fetchSettings = async () => {
    try {
      const res = await api.get('/settings');
      if (res.data) {
        if (res.data.DISTANCE_CHARGE_PER_KM) setDistanceCharge(res.data.DISTANCE_CHARGE_PER_KM);
        setAdminContact({
          phone: res.data.SUPPORT_PHONE || '0112345678',
          email: res.data.SUPPORT_EMAIL || 'admin@medicalcare.com'
        });
      }
    } catch(err) {}
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleUpdateSettings = async () => {
    try {
      setUpdatingSettings(true);
      setSuccessMessage('');
      await api.put('/admin/settings', { key: 'DISTANCE_CHARGE_PER_KM', value: distanceCharge });
      setSuccessMessage('Settings updated successfully!');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch(err) { Alert.alert('Error', 'Failed to update settings'); } finally { setUpdatingSettings(false); }
  };

  const handleSupport = () => {
    Alert.alert('Contact Support', 'Our team will reach out to you shortly via email.');
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Profile</Text>
      </View>

      {/* User Info Card */}
      <View style={styles.profileCard}>
        {profileImage ? (
          <Image 
            source={{ uri: resolveImage(profileImage) }} 
            style={[styles.avatar, { width: 80, height: 80, borderRadius: 40, borderWidth: 2, borderColor: colors.primary }]} 
          />
        ) : (
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{user?.fullName?.charAt(0) || 'U'}</Text>
          </View>
        )}
        <Text style={styles.name}>{user?.fullName || 'User Name'}</Text>
        <Text style={styles.email}>{user?.email || 'user@example.com'}</Text>
        <View style={styles.roleBadge}>
          <Text style={styles.roleText}>{user?.role || 'PATIENT'}</Text>
        </View>
      </View>

      {/* Patient Account Details & Missing Fields Section */}
      {isPatient && (
        <View style={styles.section}>
          <View style={styles.accountHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Account Details</Text>
              <View style={[
                styles.completionBadge,
                { backgroundColor: progressColor + '20' }
              ]}>
                <Text style={[
                  styles.completionBadgeText,
                  { color: progressColor }
                ]}>
                  {completionPercent === 100 ? '100% Complete ✓' : `${completionPercent}% (${completedCount}/5)`}
                </Text>
              </View>
            </View>
            {!editingPatient && (
              <TouchableOpacity
                style={styles.editInlineBtn}
                onPress={() => {
                  setPatientFormError('');
                  setEditingPatient(true);
                }}
              >
                <Ionicons name="create-outline" size={16} color={colors.primary} />
                <Text style={styles.editInlineBtnText}>
                  {missingFields.length > 0 ? 'Fill Details' : 'Edit'}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Live 0% - 100% Profile Completion Progress Bar */}
          <View style={styles.progressCard}>
            <View style={styles.progressTopRow}>
              <Text style={styles.progressLabel}>
                {completionPercent === 100
                  ? 'Profile Complete — You can book healthcare professionals ✓'
                  : 'Complete 100% of your details to book healthcare professionals'}
              </Text>
              <Text style={[styles.progressPercentText, { color: progressColor }]}>
                {completionPercent}%
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${completionPercent}%`,
                    backgroundColor: progressColor,
                  },
                ]}
              />
            </View>
          </View>

          {missingFields.length > 0 && !editingPatient && (
            <TouchableOpacity
              style={styles.missingAlertCard}
              onPress={() => setEditingPatient(true)}
              activeOpacity={0.85}
            >
              <Ionicons name="alert-circle" size={22} color="#d97706" style={{ marginRight: 10, marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.missingAlertTitle}>Complete Your Account Details</Text>
                <Text style={styles.missingAlertDesc}>
                  Please fill in your missing details so doctors, pharmacies, and emergency services can reach you properly:
                </Text>
                <View style={styles.missingChipsRow}>
                  {missingFields.map((fieldKey) => (
                    <View key={fieldKey} style={styles.missingChip}>
                      <Text style={styles.missingChipText}>• {FIELD_LABELS[fieldKey] || fieldKey}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </TouchableOpacity>
          )}

          {patientFormSuccess ? (
            <View style={styles.successBanner}>
              <Ionicons name="checkmark-circle" size={18} color="#059669" />
              <Text style={styles.successBannerText}>{patientFormSuccess}</Text>
            </View>
          ) : null}

          <View style={styles.detailsCard}>
            {loadingPatientProfile && !patientProfile ? (
              <ActivityIndicator color={colors.primary} style={{ paddingVertical: 20 }} />
            ) : editingPatient ? (
              <View style={{ gap: 12 }}>
                {patientFormError ? (
                  <Text style={styles.formErrorText}>{patientFormError}</Text>
                ) : null}

                <View>
                  <Text style={styles.fieldLabel}>Full Name *</Text>
                  <TextInput
                    style={styles.fieldInput}
                    placeholder="Enter your full name"
                    placeholderTextColor={colors.textMuted}
                    value={patientForm.fullName}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, fullName: val }))}
                  />
                </View>

                <View>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>Phone Number *</Text>
                    <Text style={[styles.fieldStatusTag, { color: liveFieldStatus.phone ? '#10b981' : '#d97706' }]}>
                      {liveFieldStatus.phone ? '✓ Valid (+20%)' : '10 digits required'}
                    </Text>
                  </View>
                  <TextInput
                    style={[styles.fieldInput, !liveFieldStatus.phone && styles.fieldInputHighlight, liveFieldStatus.phone && styles.fieldInputValid]}
                    placeholder="07X XXX XXXX (10 digits)"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="phone-pad"
                    maxLength={10}
                    value={patientForm.phone}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, phone: val.replace(/[^0-9]/g, '') }))}
                  />
                </View>

                <View>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>Home Address *</Text>
                    <Text style={[styles.fieldStatusTag, { color: liveFieldStatus.address ? '#10b981' : '#d97706' }]}>
                      {liveFieldStatus.address ? '✓ Filled (+20%)' : 'Required'}
                    </Text>
                  </View>
                  <TextInput
                    style={[styles.fieldInput, { minHeight: 72, textAlignVertical: 'top' }, !liveFieldStatus.address && styles.fieldInputHighlight, liveFieldStatus.address && styles.fieldInputValid]}
                    placeholder="Enter your home address for home visits & delivery"
                    placeholderTextColor={colors.textMuted}
                    multiline
                    value={patientForm.address}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, address: val }))}
                  />
                </View>

                <View>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>NIC Number *</Text>
                    <Text style={[styles.fieldStatusTag, { color: liveFieldStatus.nicNumber ? '#10b981' : '#d97706' }]}>
                      {liveFieldStatus.nicNumber ? '✓ Filled (+20%)' : 'Required'}
                    </Text>
                  </View>
                  <TextInput
                    style={[styles.fieldInput, !liveFieldStatus.nicNumber && styles.fieldInputHighlight, liveFieldStatus.nicNumber && styles.fieldInputValid]}
                    placeholder="e.g., 199512345678 or 951234567V"
                    placeholderTextColor={colors.textMuted}
                    value={patientForm.nicNumber}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, nicNumber: val }))}
                  />
                </View>

                <View>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>Emergency Contact Number *</Text>
                    <Text style={[styles.fieldStatusTag, { color: liveFieldStatus.emergencyContact ? '#10b981' : '#d97706' }]}>
                      {liveFieldStatus.emergencyContact ? '✓ Valid (+20%)' : '10 digits required'}
                    </Text>
                  </View>
                  <TextInput
                    style={[styles.fieldInput, !liveFieldStatus.emergencyContact && styles.fieldInputHighlight, liveFieldStatus.emergencyContact && styles.fieldInputValid]}
                    placeholder="Family / guardian 10-digit phone number"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="phone-pad"
                    maxLength={10}
                    value={patientForm.emergencyContact}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, emergencyContact: val.replace(/[^0-9]/g, '') }))}
                  />
                </View>

                <View>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabel}>Date of Birth *</Text>
                    <Text style={[styles.fieldStatusTag, { color: liveFieldStatus.dob ? '#10b981' : '#d97706' }]}>
                      {liveFieldStatus.dob ? '✓ Valid (+20%)' : 'YYYY-MM-DD required'}
                    </Text>
                  </View>
                  <TextInput
                    style={[styles.fieldInput, !liveFieldStatus.dob && styles.fieldInputHighlight, liveFieldStatus.dob && styles.fieldInputValid]}
                    placeholder="YYYY-MM-DD (e.g., 1995-08-15)"
                    placeholderTextColor={colors.textMuted}
                    value={patientForm.dob}
                    onChangeText={(val) => setPatientForm(p => ({ ...p, dob: val }))}
                  />
                </View>

                <View style={styles.formActionsRow}>
                  <TouchableOpacity
                    style={styles.cancelEditBtn}
                    onPress={() => {
                      setEditingPatient(false);
                      setPatientFormError('');
                    }}
                    disabled={savingPatient}
                  >
                    <Text style={styles.cancelEditBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.saveEditBtn}
                    onPress={handleSavePatientDetails}
                    disabled={savingPatient}
                  >
                    {savingPatient ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.saveEditBtnText}>Save Details</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                {[
                  { key: 'phone', icon: 'call-outline', label: 'Phone Number', value: patientProfile?.user?.phone },
                  { key: 'address', icon: 'location-outline', label: 'Home Address', value: patientProfile?.address },
                  { key: 'nicNumber', icon: 'card-outline', label: 'NIC Number', value: patientProfile?.nicNumber },
                  { key: 'emergencyContact', icon: 'medkit-outline', label: 'Emergency Contact', value: patientProfile?.emergencyContact },
                  { key: 'dob', icon: 'calendar-outline', label: 'Date of Birth', value: formatDobInput(patientProfile?.dob) },
                ].map((row) => {
                  const isMissing = !row.value || !String(row.value).trim();
                  return (
                    <TouchableOpacity
                      key={row.key}
                      style={[styles.detailRow, isMissing && styles.detailRowMissing]}
                      onPress={() => setEditingPatient(true)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.detailIconWrap, isMissing && { backgroundColor: '#f59e0b20' }]}>
                        <Ionicons name={row.icon} size={18} color={isMissing ? '#d97706' : colors.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.detailRowLabel}>{row.label}</Text>
                        {isMissing ? (
                          <Text style={styles.detailMissingText}>Not filled yet — Tap to add</Text>
                        ) : (
                          <Text style={styles.detailRowValue}>{row.value}</Text>
                        )}
                      </View>
                      {isMissing ? (
                        <View style={styles.requiredPill}>
                          <Text style={styles.requiredPillText}>Fill</Text>
                        </View>
                      ) : (
                        <Ionicons name="checkmark-circle" size={18} color="#10b981" />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      )}

      {user?.role === 'ADMIN' && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>System Settings</Text>
          
          <View style={[styles.settingItem, { paddingVertical: 12 }]}>
            <View style={styles.settingLeft}>
              <Ionicons name="car" size={24} color={colors.primary} />
              <Text style={styles.settingText}>Travel Fee (per km)</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4 }}>
              <Text style={{ fontSize: 14, color: colors.textMuted }}>Rs.</Text>
              <TextInput 
                style={{ fontSize: 16, fontWeight: 'bold', color: colors.text, width: 40, textAlign: 'center', marginLeft: 4 }}
                value={distanceCharge.toString()}
                onChangeText={setDistanceCharge}
                keyboardType="numeric"
              />
            </View>
          </View>

          <TouchableOpacity 
            style={{ backgroundColor: colors.primary, padding: 14, borderRadius: SIZES.radius, alignItems: 'center', marginTop: 5 }}
            onPress={handleUpdateSettings}
            disabled={updatingSettings}
          >
            {updatingSettings ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#ffffff', fontWeight: 'bold', fontSize: 16 }}>Save Changes</Text>}
          </TouchableOpacity>
          {successMessage ? <Text style={{ color: colors.success || '#10b981', textAlign: 'center', marginTop: 10, fontWeight: 'bold' }}>{successMessage}</Text> : null}
        </View>
      )}

      {/* Settings Options */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Settings</Text>
        
        <TouchableOpacity
          style={styles.settingItem}
          onPress={() => {
            if (isPatient) {
              setEditingPatient(true);
            } else if (user.role !== 'ADMIN') {
              navigation.navigate('EditProfessionalProfile');
            } else {
              Alert.alert('Profile', 'Admin profile settings are managed above.');
            }
          }}
        >
          <View style={styles.settingLeft}>
            <Ionicons name="person-circle-outline" size={24} color={colors.primary} />
            <Text style={styles.settingText}>{isPatient ? 'Edit Account Details' : 'Edit Profile'}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {isPatient && missingFields.length > 0 && (
              <View style={styles.requiredPill}>
                <Text style={styles.requiredPillText}>{missingFields.length} Missing</Text>
              </View>
            )}
            <FontAwesome5 name="chevron-right" size={14} color={colors.textMuted} />
          </View>
        </TouchableOpacity>

        {user?.role === 'PATIENT' && (
          <TouchableOpacity style={styles.settingItem} onPress={() => navigation.navigate('PatientFinance')}>
            <View style={styles.settingLeft}>
              <Ionicons name="receipt-outline" size={24} color={colors.primary} />
              <Text style={styles.settingText}>{t('billing_history')}</Text>
            </View>
            <FontAwesome5 name="chevron-right" size={14} color={colors.textMuted} />
          </TouchableOpacity>
        )}

        {/* Language Selection Setting */}
        <TouchableOpacity style={styles.settingItem} onPress={() => setLangModalVisible(true)}>
          <View style={styles.settingLeft}>
            <Ionicons name="globe-outline" size={24} color={colors.primary} />
            <Text style={styles.settingText}>{t('language')}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.primary }}>
              {currentLang.flag} {currentLang.nativeLabel}
            </Text>
            <FontAwesome5 name="chevron-right" size={14} color={colors.textMuted} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={styles.settingItem} onPress={toggleTheme}>
          <View style={styles.settingLeft}>
            <Ionicons name={isDarkMode ? "moon" : "sunny"} size={24} color={colors.primary} />
            <Text style={styles.settingText}>{t('dark_mode')}</Text>
          </View>
          <View style={styles.toggleTrack}>
            <View style={[styles.toggleThumb, isDarkMode ? styles.thumbDark : styles.thumbLight]} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={styles.settingItem} onPress={() => navigation.navigate('Notifications')}>
          <View style={styles.settingLeft}>
            <Ionicons name="notifications-outline" size={24} color={colors.primary} />
            <Text style={styles.settingText}>{t('notifications')}</Text>
          </View>
          <FontAwesome5 name="chevron-right" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Support Options */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Support</Text>
        
        <TouchableOpacity 
          style={styles.settingItem} 
          onPress={() => setShowHelpCenter(!showHelpCenter)}
        >
          <View style={styles.settingLeft}>
            <MaterialIcons name="support-agent" size={24} color={colors.primary} />
            <Text style={styles.settingText}>Help Center & Support Hotline</Text>
          </View>
          <FontAwesome5 name={showHelpCenter ? "chevron-up" : "chevron-down"} size={14} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Inline Help Center Details Card */}
        {showHelpCenter && (
          <View style={{
            marginTop: 12,
            padding: 16,
            borderRadius: 12,
            backgroundColor: colors.background,
            borderWidth: 1,
            borderColor: colors.border
          }}>
            <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text, marginBottom: 4 }}>
              Direct Support & Assistance 🎧
            </Text>
            <Text style={{ fontSize: 12, color: colors.textLight, lineHeight: 18, marginBottom: 14 }}>
              For queries, technical assistance, appointment issues or general support, you can contact our Admin helpdesk team:
            </Text>

            <View style={{ gap: 10 }}>
              {adminContact.phone ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${adminContact.phone}`)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border
                  }}
                >
                  <View style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: colors.primary + '18',
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginRight: 12
                  }}>
                    <Ionicons name="call" size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: colors.textLight }}>Support Hotline / WhatsApp</Text>
                    <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.primary }}>{adminContact.phone}</Text>
                  </View>
                  <Ionicons name="open-outline" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}

              {adminContact.email ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`mailto:${adminContact.email}?subject=Patient / Professional Helpdesk Support Request`)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border
                  }}
                >
                  <View style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: colors.primary + '18',
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginRight: 12
                  }}>
                    <Ionicons name="mail" size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: colors.textLight }}>Official Support Email</Text>
                    <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.primary }}>{adminContact.email}</Text>
                  </View>
                  <Ionicons name="open-outline" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}
      </View>

      {/* Logout */}
      <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
        <Ionicons name="log-out-outline" size={24} color={colors.danger} />
        <Text style={styles.logoutText}>{t('logout')}</Text>
      </TouchableOpacity>

      <LanguageSelectorModal
        visible={langModalVisible}
        onClose={() => setLangModalVisible(false)}
      />

    </ScrollView>
  );
};

const getStyles = (colors) => StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: colors.background, 
  },
  header: {
    padding: SIZES.padding,
    paddingTop: 40,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: { 
    fontSize: 28, 
    fontWeight: 'bold', 
    color: colors.text, 
  },
  profileCard: {
    alignItems: 'center',
    padding: 20,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primary + '20', // 20% opacity primary
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: colors.primary,
  },
  name: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.text,
    marginBottom: 4,
  },
  email: {
    fontSize: 14,
    color: colors.textLight,
    marginBottom: 12,
  },
  roleBadge: {
    backgroundColor: colors.roles.PATIENT.bgTint,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  roleText: {
    color: colors.roles.PATIENT.textTint,
    fontWeight: 'bold',
    fontSize: 12,
  },
  section: {
    marginTop: 24,
    paddingHorizontal: SIZES.padding,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textLight,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    padding: 16,
    borderRadius: SIZES.radius,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  settingText: {
    fontSize: 16,
    color: colors.text,
    marginLeft: 12,
    fontWeight: '500',
  },
  toggleTrack: {
    width: 50,
    height: 28,
    backgroundColor: colors.surfaceLight,
    borderRadius: 14,
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleThumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  thumbLight: {
    backgroundColor: '#cbd5e1',
    alignSelf: 'flex-start',
  },
  thumbDark: {
    backgroundColor: colors.primary,
    alignSelf: 'flex-end',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SIZES.padding,
    marginTop: 40,
    marginBottom: 40,
    padding: 16,
    borderRadius: SIZES.radius,
    backgroundColor: colors.danger + '10',
    borderWidth: 1,
    borderColor: colors.danger + '30',
  },
  logoutText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.danger,
    marginLeft: 10,
  },
  accountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  completionBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  completionBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  editInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: colors.primary + '15',
  },
  editInlineBtnText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  missingAlertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#f59e0b15',
    borderWidth: 1,
    borderColor: '#f59e0b50',
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 12,
  },
  missingAlertTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#d97706',
    marginBottom: 4,
  },
  missingAlertDesc: {
    fontSize: 12,
    color: colors.textLight,
    lineHeight: 18,
    marginBottom: 8,
  },
  missingChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  missingChip: {
    backgroundColor: '#f59e0b22',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  missingChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#b45309',
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#10b98118',
    borderWidth: 1,
    borderColor: '#10b98140',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  successBannerText: {
    color: '#059669',
    fontSize: 13,
    fontWeight: '600',
  },
  detailsCard: {
    backgroundColor: colors.surface,
    borderRadius: SIZES.radius,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailRowMissing: {
    borderColor: '#f59e0b55',
    backgroundColor: '#f59e0b0a',
  },
  detailIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  detailRowLabel: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '600',
  },
  detailRowValue: {
    fontSize: 14,
    color: colors.text,
    fontWeight: '600',
    marginTop: 2,
  },
  detailMissingText: {
    fontSize: 13,
    color: '#d97706',
    fontWeight: '600',
    marginTop: 2,
  },
  requiredPill: {
    backgroundColor: '#f59e0b25',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
  },
  requiredPillText: {
    color: '#d97706',
    fontSize: 11,
    fontWeight: 'bold',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
  },
  fieldInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.text,
  },
  fieldInputHighlight: {
    borderColor: '#f59e0b80',
  },
  fieldInputValid: {
    borderColor: '#10b98170',
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  fieldStatusTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  progressCard: {
    backgroundColor: colors.surface,
    borderRadius: SIZES.radius,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  progressTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 10,
  },
  progressLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textLight,
  },
  progressPercentText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  progressTrack: {
    width: '100%',
    height: 10,
    backgroundColor: colors.background,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  progressFill: {
    height: '100%',
    borderRadius: 6,
  },
  formErrorText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  formActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  cancelEditBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cancelEditBtnText: {
    color: colors.textLight,
    fontSize: 14,
    fontWeight: '700',
  },
  saveEditBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: colors.primary,
  },
  saveEditBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: 'bold',
  }
});

export default ProfileScreen;

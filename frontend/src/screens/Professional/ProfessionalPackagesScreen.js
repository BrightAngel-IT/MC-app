import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView
} from 'react-native';
import { Ionicons, FontAwesome5, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/themeContext';
import { useLanguage } from '../../context/LanguageContext';
import api from '../../api/axios';
import { SIZES } from '../../styles/theme';

const ProfessionalPackagesScreen = ({ navigation }) => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const styles = getStyles(colors);

  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingPackage, setEditingPackage] = useState(null);

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [includeBookingFee, setIncludeBookingFee] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [durationType, setDurationType] = useState('MINUTES'); // 'MINUTES', 'DAYS', 'WEEKS'
  const [durationValue, setDurationValue] = useState('1'); // e.g. 7 days or 2 weeks
  const [sessionsCount, setSessionsCount] = useState('1'); // total visits/sessions

  const fetchPackages = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/professional/packages');
      setPackages(res.data.packages || []);
    } catch (err) {
      console.error('Fetch packages error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPackages();
  }, [fetchPackages]);

  const openCreateModal = () => {
    setEditingPackage(null);
    setTitle('');
    setDescription('');
    setPrice('');
    setIncludeBookingFee(false);
    setDurationMinutes('45');
    setDurationType('MINUTES');
    setDurationValue('1');
    setSessionsCount('1');
    setModalVisible(true);
  };

  const openEditModal = (pkg) => {
    setEditingPackage(pkg);
    setTitle(pkg.title || '');
    setDescription(pkg.description || '');
    setPrice(pkg.price !== undefined ? String(pkg.price) : '');
    setIncludeBookingFee(Boolean(pkg.includeBookingFee));
    setDurationMinutes(pkg.durationMinutes ? String(pkg.durationMinutes) : '45');
    setDurationType(pkg.durationType || 'MINUTES');
    setDurationValue(pkg.durationValue ? String(pkg.durationValue) : '1');
    setSessionsCount(pkg.sessionsCount ? String(pkg.sessionsCount) : '1');
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      if (Platform.OS === 'web') window.alert('Please enter a package title.');
      else Alert.alert('Required', 'Please enter a package title.');
      return;
    }

    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice < 0) {
      if (Platform.OS === 'web') window.alert('Please enter a valid price.');
      else Alert.alert('Invalid Price', 'Please enter a valid price.');
      return;
    }

    const numDuration = parseInt(durationMinutes) || 45;
    const numValue = parseInt(durationValue) || 1;
    const numSessions = parseInt(sessionsCount) || (durationType === 'DAYS' ? numValue : 1);

    try {
      setSaving(true);
      const payload = {
        title: title.trim(),
        description: description.trim(),
        price: numPrice,
        includeBookingFee,
        durationMinutes: numDuration,
        durationType,
        durationValue: numValue,
        sessionsCount: numSessions
      };

      if (editingPackage) {
        await api.put(`/professional/packages/${editingPackage.id}`, payload);
      } else {
        await api.post('/professional/packages', payload);
      }

      setModalVisible(false);
      fetchPackages();
    } catch (err) {
      console.error('Save package error:', err);
      const msg = err.response?.data?.message || 'Failed to save package.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (pkgId) => {
    const doDelete = async () => {
      try {
        await api.delete(`/professional/packages/${pkgId}`);
        fetchPackages();
      } catch (err) {
        console.error('Delete error:', err);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm('Are you sure you want to delete this package?')) {
        doDelete();
      }
    } else {
      Alert.alert('Delete Package', 'Are you sure you want to delete this package?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: doDelete }
      ]);
    }
  };

  const handleToggleActive = async (pkg) => {
    try {
      await api.put(`/professional/packages/${pkg.id}`, { isActive: !pkg.isActive });
      setPackages(prev => prev.map(p => p.id === pkg.id ? { ...p, isActive: !p.isActive } : p));
    } catch (err) {
      console.error('Toggle active error:', err);
    }
  };

  const renderPackageItem = ({ item }) => {
    return (
      <View style={[styles.packageCard, !item.isActive && styles.inactiveCard]}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.packageTitle}>{item.title}</Text>
              {!item.isActive && (
                <View style={styles.pausedBadge}>
                  <Text style={styles.pausedText}>Paused</Text>
                </View>
              )}
            </View>
            <Text style={styles.durationText}>
              {item.durationType === 'DAYS' ? (
                `🗓️ ${item.durationValue || 1} Days Plan • ${item.durationMinutes || 45} mins/day (${item.sessionsCount || item.durationValue || 1} visits)`
              ) : item.durationType === 'WEEKS' ? (
                `🗓️ ${item.durationValue || 1} Weeks Plan • ${item.durationMinutes || 45} mins/session (${item.sessionsCount || 1} visits)`
              ) : (
                `⏱️ ${item.durationMinutes || 45} mins Single Session`
              )}
            </Text>
          </View>
          <Switch
            value={item.isActive}
            onValueChange={() => handleToggleActive(item)}
            trackColor={{ false: '#cbd5e1', true: colors.primary + '80' }}
            thumbColor={item.isActive ? colors.primary : '#f1f5f9'}
          />
        </View>

        {item.description ? (
          <Text style={styles.packageDesc}>{item.description}</Text>
        ) : null}

        <View style={styles.feeBanner}>
          <View>
            <Text style={styles.priceLabel}>Package Price</Text>
            <Text style={styles.priceAmount}>Rs. {item.price.toFixed(2)}</Text>
          </View>
          <View style={[
            styles.feeTypePill,
            item.includeBookingFee ? styles.feeTypeWithBooking : styles.feeTypeFlat
          ]}>
            <Text style={[
              styles.feeTypeText,
              { color: item.includeBookingFee ? '#0369a1' : '#15803d' }
            ]}>
              {item.includeBookingFee ? '+ Base Booking Fee' : '✓ Flat Rate (No Extra Booking Fee)'}
            </Text>
          </View>
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.border }]}
            onPress={() => openEditModal(item)}
          >
            <Ionicons name="create-outline" size={16} color={colors.primary} />
            <Text style={[styles.actionBtnText, { color: colors.primary }]}>Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: '#fca5a5' }]}
            onPress={() => handleDelete(item.id)}
          >
            <Ionicons name="trash-outline" size={16} color="#ef4444" />
            <Text style={[styles.actionBtnText, { color: '#ef4444' }]}>Delete</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.headerTitle}>Consultation Packages</Text>
          <Text style={styles.headerSub}>Offer custom checkup or treatment packages</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openCreateModal}>
          <Ionicons name="add" size={20} color="#fff" />
          <Text style={styles.addBtnText}>Create</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={packages}
          keyExtractor={item => item.id}
          renderItem={renderPackageItem}
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="package-variant-closed" size={60} color={colors.textLight} />
              <Text style={styles.emptyTitle}>No Packages Added Yet</Text>
              <Text style={styles.emptySub}>
                Create packages like "Full Body Checkup", "Senior Consultation", or "Monthly Care" with flat or combined fees.
              </Text>
              <TouchableOpacity style={styles.emptyCreateBtn} onPress={openCreateModal}>
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={styles.emptyCreateBtnText}>Create First Package</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}

      {/* Package Create / Edit Modal */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingPackage ? 'Edit Package' : 'Create New Package'}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Package Name *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Full Body Health Checkup"
                placeholderTextColor={colors.textLight}
                value={title}
                onChangeText={setTitle}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Description & Services Included</Text>
              <TextInput
                style={[styles.formInput, { height: 75, textAlignVertical: 'top' }]}
                placeholder="e.g. Blood pressure check, ECG review, prescription & lifestyle counseling"
                placeholderTextColor={colors.textLight}
                multiline
                value={description}
                onChangeText={setDescription}
              />
            </View>

            {/* Duration Type Selector */}
            <View style={styles.formGroup}>
              <Text style={styles.formLabel}>Package Duration Type *</Text>
              <View style={styles.durationSelectorRow}>
                {[
                  { key: 'MINUTES', label: 'Single Session', icon: 'timer-outline' },
                  { key: 'DAYS', label: 'Daily Plan', icon: 'calendar-outline' },
                  { key: 'WEEKS', label: 'Weekly Plan', icon: 'today-outline' }
                ].map(opt => (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.durationOptionBtn,
                      durationType === opt.key && { backgroundColor: colors.primary, borderColor: colors.primary }
                    ]}
                    onPress={() => setDurationType(opt.key)}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={15}
                      color={durationType === opt.key ? '#fff' : colors.textLight}
                    />
                    <Text style={[
                      styles.durationOptionText,
                      durationType === opt.key && { color: '#fff', fontWeight: 'bold' }
                    ]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Dynamic Duration Fields depending on Type */}
            {durationType === 'MINUTES' ? (
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Package Price (Rs.) *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. 3500"
                    placeholderTextColor={colors.textLight}
                    keyboardType="numeric"
                    value={price}
                    onChangeText={setPrice}
                  />
                </View>

                <View style={[styles.formGroup, { flex: 1 }]}>
                  <Text style={styles.formLabel}>Session Duration (Mins)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="45"
                    placeholderTextColor={colors.textLight}
                    keyboardType="numeric"
                    value={durationMinutes}
                    onChangeText={setDurationMinutes}
                  />
                </View>
              </View>
            ) : durationType === 'DAYS' ? (
              <View>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Days Count (e.g. 7) *</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="7"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={durationValue}
                      onChangeText={(val) => {
                        setDurationValue(val);
                        setSessionsCount(val); // default visits = days
                      }}
                    />
                  </View>

                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Daily Mins / Visit</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="60"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={durationMinutes}
                      onChangeText={setDurationMinutes}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Total Visits (Sessions)</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="7"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={sessionsCount}
                      onChangeText={setSessionsCount}
                    />
                  </View>

                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Package Price (Rs.) *</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="e.g. 15000"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={price}
                      onChangeText={setPrice}
                    />
                  </View>
                </View>
              </View>
            ) : (
              /* WEEKS Plan */
              <View>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Weeks Count (e.g. 2, 4) *</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="2"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={durationValue}
                      onChangeText={setDurationValue}
                    />
                  </View>

                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Mins / Session</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="45"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={durationMinutes}
                      onChangeText={setDurationMinutes}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Total Sessions / Visits</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="6"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={sessionsCount}
                      onChangeText={setSessionsCount}
                    />
                  </View>

                  <View style={[styles.formGroup, { flex: 1 }]}>
                    <Text style={styles.formLabel}>Package Price (Rs.) *</Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder="e.g. 20000"
                      placeholderTextColor={colors.textLight}
                      keyboardType="numeric"
                      value={price}
                      onChangeText={setPrice}
                    />
                  </View>
                </View>
              </View>
            )}

            {/* Fee Mode Toggle */}
            <View style={styles.toggleCard}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.toggleTitle}>Include Base Booking Fee</Text>
                <Text style={styles.toggleSub}>
                  {includeBookingFee 
                    ? 'Total will include your Doctor Base Booking Fee + Package Price.' 
                    : 'Flat Price: Patient only pays this package fee (without base booking fee).'}
                </Text>
              </View>
              <Switch
                value={includeBookingFee}
                onValueChange={setIncludeBookingFee}
                trackColor={{ false: '#cbd5e1', true: colors.primary + '80' }}
                thumbColor={includeBookingFee ? colors.primary : '#f1f5f9'}
              />
            </View>

            {/* Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setModalVisible(false)}
                disabled={saving}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingPackage ? 'Save Changes' : 'Create Package'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const getStyles = (colors) => StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  backBtn: {
    padding: 6,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.text,
  },
  headerSub: {
    fontSize: 12,
    color: colors.textLight,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 4,
  },
  addBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: 'bold',
  },
  packageCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  inactiveCard: {
    opacity: 0.65,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  packageTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: colors.text,
  },
  pausedBadge: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pausedText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#b91c1c',
  },
  durationText: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
  },
  packageDesc: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 18,
    marginBottom: 12,
  },
  feeBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceLight || '#f8fafc',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  priceLabel: {
    fontSize: 11,
    color: colors.textLight,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  priceAmount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.primary,
  },
  feeTypePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  feeTypeFlat: {
    backgroundColor: '#dcfce7',
  },
  feeTypeWithBooking: {
    backgroundColor: '#e0f2fe',
  },
  feeTypeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.text,
    marginTop: 14,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textLight,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  emptyCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    marginTop: 18,
    gap: 6,
  },
  emptyCreateBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  modalBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderRadius: 20,
    padding: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.text,
  },
  formGroup: {
    marginBottom: 14,
  },
  durationSelectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  durationOptionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceLight || '#f8fafc',
  },
  durationOptionText: {
    fontSize: 12,
    color: colors.text,
  },
  formLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
  },
  formInput: {
    backgroundColor: colors.surfaceLight || '#f8fafc',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.text,
  },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceLight || '#f8fafc',
    padding: 12,
    borderRadius: 12,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: colors.text,
  },
  toggleSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  cancelBtnText: {
    color: colors.textLight,
    fontWeight: '600',
  },
  saveBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  saveBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
});

export default ProfessionalPackagesScreen;


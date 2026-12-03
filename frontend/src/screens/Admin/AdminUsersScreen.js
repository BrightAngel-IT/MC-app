import React, { useEffect, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Image,
  Modal,
  TouchableWithoutFeedback,
  TextInput,
  Linking,
  Dimensions,
  Platform,
  Alert,
} from 'react-native';
import { useTheme } from '../../context/themeContext';
import { SIZES } from '../../styles/theme';
import api from '../../api/axios';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const ImageWithFallback = ({ uri, style, onPress, colors }) => {
  const [loadError, setLoadError] = useState(false);

  if (loadError || !uri) {
    return (
      <View
        style={[
          style,
          {
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: colors.surfaceLight,
            borderWidth: 1,
            borderColor: colors.border,
            borderStyle: 'dashed',
          },
        ]}
      >
        <Ionicons name="document-text-outline" size={26} color={colors.textLight} />
        <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 4, fontWeight: '500' }}>
          Document File
        </Text>
      </View>
    );
  }

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} style={{ width: '100%', height: '100%' }}>
      <Image source={{ uri }} style={style} resizeMode="cover" onError={() => setLoadError(true)} />
    </TouchableOpacity>
  );
};

const AdminUsersScreen = ({ route, navigation }) => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('APPROVED');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);

  // Unified User Details Modal (Profile | Finance | Bank | Payouts)
  const [selectedUser, setSelectedUser] = useState(null);
  const [activeDetailTab, setActiveDetailTab] = useState('PROFILE'); // 'PROFILE' | 'FINANCE' | 'BANK' | 'PAYOUTS'
  const [selectedDoctorWallet, setSelectedDoctorWallet] = useState(null);
  const [loadingWallet, setLoadingWallet] = useState(false);

  // Inline Payout Approval & Wallet Block states
  const [payoutRefMap, setPayoutRefMap] = useState({});
  const [payoutNoteMap, setPayoutNoteMap] = useState({});
  const [processingPayoutId, setProcessingPayoutId] = useState(null);
  const [togglingWalletBlock, setTogglingWalletBlock] = useState(false);
  const [modalFeedback, setModalFeedback] = useState({ type: '', text: '' });

  const { colors } = useTheme();
  const styles = getStyles(colors);

  const fetchDoctorFinance = async (professionalId, docName) => {
    try {
      setLoadingWallet(true);
      const res = await api.get(`/admin/wallet/${professionalId}`);
      if (res.data) {
        setSelectedDoctorWallet(res.data);
      }
    } catch (err) {
      console.log('Error fetching doctor wallet:', err);
      setSelectedDoctorWallet({
        professionalId,
        doctorName: docName,
        walletBalance: 0,
        isWalletBlocked: false,
        bankDetails: {},
        transactions: [],
        payoutRequests: [],
      });
    } finally {
      setLoadingWallet(false);
    }
  };

  const openUserDetails = async (userObj, initialTab = 'PROFILE') => {
    setSelectedUser(userObj);
    setActiveDetailTab(initialTab);
    setModalFeedback({ type: '', text: '' });
    setSelectedDoctorWallet(null);
    if (userObj?.professionalProfile?.id) {
      await fetchDoctorFinance(userObj.professionalProfile.id, userObj.fullName);
    }
  };

  const closeUserDetails = () => {
    setSelectedUser(null);
    setSelectedDoctorWallet(null);
    setModalFeedback({ type: '', text: '' });
  };

  const handleProcessPayout = async (requestId, action) => {
    const refNo = (payoutRefMap[requestId] || '').trim();
    const note = (payoutNoteMap[requestId] || '').trim();

    if (action === 'APPROVE' && !refNo) {
      const msg = 'Please enter the Bank Transfer Reference / Slip Number before marking as paid.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Reference Required', msg);
      return;
    }

    const doProcess = async () => {
      try {
        setProcessingPayoutId(requestId);
        setModalFeedback({ type: '', text: '' });
        const res = await api.put(`/wallet/admin/payout/${requestId}`, {
          action,
          referenceNumber: refNo || undefined,
          adminNote: note || (action === 'APPROVE' ? 'Transferred by Admin' : 'Declined by Admin'),
        });

        setModalFeedback({
          type: action === 'APPROVE' ? 'success' : 'error',
          text: res.data?.message || (action === 'APPROVE' ? 'Payout approved & transferred!' : 'Payout request rejected.'),
        });

        setPayoutRefMap((prev) => ({ ...prev, [requestId]: '' }));
        setPayoutNoteMap((prev) => ({ ...prev, [requestId]: '' }));

        if (selectedUser?.professionalProfile?.id) {
          await fetchDoctorFinance(selectedUser.professionalProfile.id, selectedUser.fullName);
        }
        await fetchUsers();
      } catch (err) {
        const errMsg = err.response?.data?.message || 'Failed to process payout request.';
        setModalFeedback({ type: 'error', text: errMsg });
      } finally {
        setProcessingPayoutId(null);
      }
    };

    if (Platform.OS === 'web') {
      const ok = window.confirm(
        action === 'APPROVE'
          ? `Confirm bank transfer & approve payout (Ref: ${refNo})?`
          : 'Are you sure you want to reject this payout request?'
      );
      if (ok) await doProcess();
    } else {
      Alert.alert(
        action === 'APPROVE' ? 'Confirm Payout Transfer' : 'Reject Payout Request',
        action === 'APPROVE'
          ? `Mark this withdrawal as paid & deduct from wallet? (Ref: ${refNo})`
          : 'Are you sure you want to decline this payout request?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: action === 'APPROVE' ? 'Approve & Pay' : 'Reject',
            style: action === 'APPROVE' ? 'default' : 'destructive',
            onPress: doProcess,
          },
        ]
      );
    }
  };

  const handleToggleWalletBlock = async () => {
    const profId = selectedUser?.professionalProfile?.id;
    if (!profId) return;
    const currentlyBlocked = Boolean(selectedDoctorWallet?.isWalletBlocked);

    try {
      setTogglingWalletBlock(true);
      setModalFeedback({ type: '', text: '' });
      if (currentlyBlocked) {
        const res = await api.post('/wallet/unblock-wallet', { professionalId: profId });
        setModalFeedback({ type: 'success', text: res.data?.message || 'Wallet unblocked!' });
      } else {
        const res = await api.post('/wallet/block-wallets', { professionalId: profId });
        setModalFeedback({ type: 'error', text: res.data?.message || 'Wallet blocked!' });
      }
      await fetchDoctorFinance(profId, selectedUser.fullName);
      await fetchUsers();
    } catch (err) {
      setModalFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to update wallet status.',
      });
    } finally {
      setTogglingWalletBlock(false);
    }
  };

  const downloadImage = async () => {
    if (!selectedImage) return;
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = selectedImage;
        link.download = 'user_document.png';
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        const fileUri = FileSystem.documentDirectory + `user_document_${Date.now()}.png`;
        if (selectedImage.startsWith('http')) {
          await FileSystem.downloadAsync(selectedImage, fileUri);
        }
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, { mimeType: 'image/png' });
        }
      }
    } catch (e) {
      console.log('Download error:', e);
    }
  };

  const resolveImage = (imgPath) => {
    if (!imgPath) return null;
    let url = imgPath;
    if (url.includes('localhost:5000')) {
      url = url.replace('http://localhost:5000', 'https://mcbackend.crescereluna.com');
    }
    if (url.startsWith('http://mcbackend.crescereluna.com')) {
      url = url.replace('http://', 'https://');
    }
    if (url.startsWith('http') || url.startsWith('data:image')) {
      return url;
    }
    const cleanPath = url.startsWith('/') ? url : `/${url}`;
    const baseUrl = api.defaults.baseURL
      ? api.defaults.baseURL.replace('/api', '')
      : 'https://mcbackend.crescereluna.com';
    return `${baseUrl}${cleanPath}`;
  };

  const fetchUsers = async () => {
    try {
      const response = await api.get('/admin/users');
      const fetched = response.data.users || [];
      setUsers(fetched);
      // Keep selectedUser fresh if modal is open
      setSelectedUser((prev) => {
        if (!prev) return null;
        return fetched.find((x) => x.id === prev.id) || prev;
      });
    } catch (error) {
      console.log('Failed to fetch users');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchUsers();
    }, [])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchUsers();
  }, []);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const formatDateTime = (dateVal) => {
    if (!dateVal) return null;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const filteredUsers = users
    .filter((u) => {
      const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
      const matchesStatus = statusFilter === 'ALL' || u.verificationStatus === statusFilter;
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.toLowerCase().includes(q);
      return matchesRole && matchesStatus && matchesSearch;
    })
    .sort((a, b) => {
      const aApproval =
        a.approvedAt ||
        (a.activityLogs && a.activityLogs[0]?.createdAt) ||
        (a.verificationStatus === 'APPROVED' ? a.createdAt : null);
      const bApproval =
        b.approvedAt ||
        (b.activityLogs && b.activityLogs[0]?.createdAt) ||
        (b.verificationStatus === 'APPROVED' ? b.createdAt : null);

      const timeA = aApproval ? new Date(aApproval).getTime() : 0;
      const timeB = bApproval ? new Date(bApproval).getTime() : 0;

      if (timeA !== timeB) {
        return timeB - timeA;
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

  const roles = [
    { id: 'ALL', label: 'All Users' },
    { id: 'PATIENT', label: 'Patients' },
    { id: 'DOCTOR', label: 'Doctors' },
    { id: 'PARAMEDIC', label: 'Paramedics' },
    { id: 'NURSE', label: 'Nurses' },
    { id: 'LAB_TECH', label: 'Lab Techs' },
    { id: 'CAREGIVER', label: 'Caregivers' },
    { id: 'PHARMACIST', label: 'Pharmacies' },
    { id: 'ELDER_HOME', label: 'Elder Homes' },
  ];

  const modalPayouts =
    selectedDoctorWallet?.payoutRequests ||
    selectedUser?.professionalProfile?.payoutRequests ||
    [];
  const pendingModalPayoutCount = modalPayouts.filter((r) => r.status === 'PENDING').length;

  const modalBank = selectedDoctorWallet?.bankDetails || {
    bankName: selectedUser?.professionalProfile?.bankName || '',
    accountNumber: selectedUser?.professionalProfile?.bankAccountNumber || '',
    accountHolderName: selectedUser?.professionalProfile?.bankAccountHolderName || '',
    branchName: selectedUser?.professionalProfile?.bankBranchName || '',
  };

  const hasBankAccount = Boolean(modalBank.accountNumber && modalBank.accountNumber.trim());

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ padding: SIZES.padding, paddingBottom: 0 }}>
        <Text style={styles.headerTitle}>All Approved Users</Text>
        <Text style={styles.headerSub}>Search users to view Profile, Finance, Bank & Payout Requests</Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScroll}
          contentContainerStyle={{ gap: 10, paddingRight: 20 }}
        >
          {roles.map((role) => (
            <TouchableOpacity
              key={role.id}
              style={[styles.filterBtn, roleFilter === role.id && styles.filterBtnActive]}
              onPress={() => setRoleFilter(role.id)}
            >
              <Text style={[styles.filterText, roleFilter === role.id && styles.filterTextActive]}>
                {role.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by name, email or phone..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {filteredUsers.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.noData}>No users found for this role.</Text>
          </View>
        ) : (
          filteredUsers.map((u) => {
            const prof = u.professionalProfile;
            const pendingPayouts = (prof?.payoutRequests || []).filter((r) => r.status === 'PENDING');
            const walletBal = Number(prof?.walletBalance || 0);
            const hasBank = Boolean(prof?.bankAccountNumber);

            return (
              <View key={u.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.name}>{u.fullName}</Text>
                    <Text style={styles.email}>{u.email}</Text>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: (colors.roles[u.role]?.primary || colors.primary) + '20' },
                    ]}
                  >
                    <Text style={[styles.badgeText, { color: colors.roles[u.role]?.primary || colors.text }]}>
                      {u.role}
                    </Text>
                  </View>
                </View>

                {Boolean(u.phone) && (
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 5 }}
                    onPress={() => Linking.openURL(`tel:${u.phone}`)}
                  >
                    <Ionicons name="call" size={14} color={colors.primary} />
                    <Text style={{ fontSize: 13, color: colors.primary, fontWeight: 'bold' }}>{u.phone}</Text>
                  </TouchableOpacity>
                )}

                {/* Quick Summary Chips for Healthcare Professionals */}
                {prof && (
                  <View style={styles.quickChipsRow}>
                    <View
                      style={[
                        styles.quickChip,
                        {
                          backgroundColor: walletBal >= 0 ? '#ecfdf5' : '#fef2f2',
                          borderColor: walletBal >= 0 ? '#10b98140' : '#ef444440',
                        },
                      ]}
                    >
                      <Ionicons
                        name="wallet-outline"
                        size={13}
                        color={walletBal >= 0 ? '#059669' : '#dc2626'}
                      />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: 'bold',
                          color: walletBal >= 0 ? '#059669' : '#dc2626',
                        }}
                      >
                        {walletBal >= 0 ? `+Rs. ${walletBal.toFixed(0)}` : `-Rs. ${Math.abs(walletBal).toFixed(0)}`}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.quickChip,
                        {
                          backgroundColor: hasBank ? '#eff6ff' : '#fffbeb',
                          borderColor: hasBank ? '#3b82f640' : '#f59e0b50',
                        },
                      ]}
                    >
                      <Ionicons
                        name="business-outline"
                        size={13}
                        color={hasBank ? '#2563eb' : '#d97706'}
                      />
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: hasBank ? '#2563eb' : '#d97706',
                        }}
                      >
                        {hasBank ? prof.bankName : 'No Bank Set'}
                      </Text>
                    </View>

                    {prof.isWalletBlocked && (
                      <View style={[styles.quickChip, { backgroundColor: '#fef2f2', borderColor: '#ef444460' }]}>
                        <Ionicons name="lock-closed" size={12} color="#dc2626" />
                        <Text style={{ fontSize: 11, fontWeight: 'bold', color: '#dc2626' }}>BLOCKED</Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Pending Payout Request Alert Banner right on User Card */}
                {pendingPayouts.length > 0 && (
                  <TouchableOpacity
                    style={styles.pendingPayoutBanner}
                    onPress={() => openUserDetails(u, 'PAYOUTS')}
                    activeOpacity={0.85}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <Ionicons name="cash" size={18} color="#b45309" />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#92400e' }}>
                          {pendingPayouts.length} Pending Payout Request{pendingPayouts.length > 1 ? 's' : ''}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#b45309' }}>
                          Rs. {Number(pendingPayouts[0].amount || 0).toFixed(2)} • Tap to review & pay
                        </Text>
                      </View>
                    </View>
                    <View style={styles.payNowPill}>
                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: 'bold' }}>Pay Now →</Text>
                    </View>
                  </TouchableOpacity>
                )}

                {/* Action Buttons */}
                <View style={styles.cardActionsRow}>
                  <TouchableOpacity
                    style={[styles.viewDetailsMainBtn, { backgroundColor: colors.primary }]}
                    onPress={() => openUserDetails(u, 'PROFILE')}
                  >
                    <Ionicons name="person-circle-outline" size={17} color="#fff" />
                    <Text style={styles.viewDetailsMainBtnText}>View User Details</Text>
                    <Ionicons name="chevron-forward" size={15} color="#fff" />
                  </TouchableOpacity>

                  {prof && (
                    <TouchableOpacity
                      style={[styles.secondaryOutlineBtn, { borderColor: colors.border, backgroundColor: colors.surfaceLight }]}
                      onPress={() => openUserDetails(u, 'FINANCE')}
                    >
                      <Ionicons name="stats-chart-outline" size={15} color={colors.primary} />
                      <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.primary }}>Finance</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.timestampContainer}>
                  <View style={styles.timestampItem}>
                    <Ionicons name="calendar-outline" size={13} color={colors.textLight} style={{ marginRight: 5 }} />
                    <Text style={styles.timestampLabel}>Registered:</Text>
                    <Text style={styles.timestampValue}>{formatDateTime(u.createdAt) || 'N/A'}</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* ================================================================= */}
      {/* UNIFIED 4-TAB VIEW USER DETAILS MODAL (Profile/Finance/Bank/Pay)  */}
      {/* ================================================================= */}
      <Modal
        visible={Boolean(selectedUser)}
        transparent={true}
        animationType="slide"
        onRequestClose={closeUserDetails}
      >
        <View style={styles.walletModalBg}>
          <View style={[styles.detailModalContent, { backgroundColor: colors.surface }]}>
            {/* Modal Header */}
            <View style={[styles.walletModalHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={[styles.walletModalTitle, { color: colors.text }]}>
                    {selectedUser?.fullName || 'User Details'}
                  </Text>
                  {selectedUser?.role && (
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: (colors.roles[selectedUser.role]?.primary || colors.primary) + '20' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: colors.roles[selectedUser.role]?.primary || colors.primary },
                        ]}
                      >
                        {selectedUser.role}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontSize: 12, color: colors.textLight, marginTop: 2 }}>
                  {selectedUser?.email} {selectedUser?.phone ? `• ${selectedUser.phone}` : ''}
                </Text>
              </View>
              <TouchableOpacity onPress={closeUserDetails} style={{ padding: 4 }}>
                <Ionicons name="close-circle" size={28} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            {/* 4-Tab Bar for Healthcare Professionals */}
            {selectedUser?.professionalProfile && (
              <View style={[styles.detailTabBar, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
                {[
                  { id: 'PROFILE', label: 'Profile', icon: 'person-outline' },
                  { id: 'FINANCE', label: 'Finance', icon: 'wallet-outline' },
                  { id: 'BANK', label: 'Bank', icon: 'business-outline' },
                  { id: 'PAYOUTS', label: 'Payouts', icon: 'cash-outline', badge: pendingModalPayoutCount },
                ].map((tab) => {
                  const active = activeDetailTab === tab.id;
                  return (
                    <TouchableOpacity
                      key={tab.id}
                      style={[
                        styles.detailTabItem,
                        active && { borderBottomWidth: 2.5, borderBottomColor: colors.primary, backgroundColor: colors.surface },
                      ]}
                      onPress={() => {
                        setActiveDetailTab(tab.id);
                        setModalFeedback({ type: '', text: '' });
                      }}
                    >
                      <Ionicons
                        name={tab.icon}
                        size={15}
                        color={active ? colors.primary : colors.textLight}
                      />
                      <Text
                        style={[
                          styles.detailTabLabel,
                          { color: active ? colors.primary : colors.textLight },
                        ]}
                      >
                        {tab.label}
                      </Text>
                      {tab.badge > 0 && (
                        <View style={styles.tabBadge}>
                          <Text style={styles.tabBadgeText}>{tab.badge}</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Inline Feedback Banner */}
            {modalFeedback.text ? (
              <View
                style={{
                  marginHorizontal: 16,
                  marginTop: 12,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: modalFeedback.type === 'success' ? '#10b98118' : '#ef444418',
                  borderWidth: 1,
                  borderColor: modalFeedback.type === 'success' ? '#10b98150' : '#ef444450',
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: 'bold',
                    color: modalFeedback.type === 'success' ? '#059669' : '#dc2626',
                  }}
                >
                  {modalFeedback.text}
                </Text>
              </View>
            ) : null}

            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }}>
              {/* ================= TAB 1: PROFILE DETAILS ================= */}
              {(!selectedUser?.professionalProfile || activeDetailTab === 'PROFILE') && selectedUser && (
                <View style={{ gap: 12 }}>
                  {/* Quick Contact & Status Card */}
                  <View style={[styles.sectionCard, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}>
                    <Text style={styles.sectionCardTitle}>Basic Information</Text>
                    <Text style={styles.detailText}>
                      <Text style={styles.detailLabel}>Full Name: </Text>
                      {selectedUser.fullName}
                    </Text>
                    <Text style={styles.detailText}>
                      <Text style={styles.detailLabel}>Email: </Text>
                      {selectedUser.email}
                    </Text>
                    <Text style={styles.detailText}>
                      <Text style={styles.detailLabel}>Phone: </Text>
                      {selectedUser.phone || 'Not provided'}
                    </Text>
                    <Text style={styles.detailText}>
                      <Text style={styles.detailLabel}>Verification Status: </Text>
                      <Text
                        style={{
                          fontWeight: 'bold',
                          color:
                            selectedUser.verificationStatus === 'APPROVED'
                              ? '#10b981'
                              : selectedUser.verificationStatus === 'PENDING'
                              ? '#f59e0b'
                              : '#ef4444',
                        }}
                      >
                        {selectedUser.verificationStatus}
                      </Text>
                    </Text>
                    <Text style={styles.detailText}>
                      <Text style={styles.detailLabel}>Registered On: </Text>
                      {formatDateTime(selectedUser.createdAt) || 'N/A'}
                    </Text>
                  </View>

                  {/* Healthcare Professional Details */}
                  {selectedUser.professionalProfile && (
                    <View style={[styles.sectionCard, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}>
                      <Text style={styles.sectionCardTitle}>Professional Credentials</Text>
                      {Boolean(selectedUser.professionalProfile.address) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Address: </Text>
                          {selectedUser.professionalProfile.address}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.idCardNumber) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>NIC / ID Card: </Text>
                          {selectedUser.professionalProfile.idCardNumber}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.workingHospital) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Working Hospital: </Text>
                          {selectedUser.professionalProfile.workingHospital}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.attachedHospital) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Attached Hospital: </Text>
                          {selectedUser.professionalProfile.attachedHospital}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.ambulanceVehicleNumber) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Ambulance Vehicle No: </Text>
                          {selectedUser.professionalProfile.ambulanceVehicleNumber}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.specialization) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Specialization: </Text>
                          {selectedUser.professionalProfile.specialization}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.qualifications) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>Qualifications: </Text>
                          {selectedUser.professionalProfile.qualifications}
                        </Text>
                      )}
                      {Boolean(selectedUser.professionalProfile.licenseNumber) && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>License Number: </Text>
                          {selectedUser.professionalProfile.licenseNumber}
                        </Text>
                      )}
                      {selectedUser.professionalProfile.licenseIssuedYear && (
                        <Text style={styles.detailText}>
                          <Text style={styles.detailLabel}>License Issued Year: </Text>
                          {selectedUser.professionalProfile.licenseIssuedYear} (Exp:{' '}
                          {new Date().getFullYear() - selectedUser.professionalProfile.licenseIssuedYear} yrs)
                        </Text>
                      )}
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Base Booking Fee: </Text>
                        Rs. {Number(selectedUser.professionalProfile.bookingFee || 0).toFixed(2)}
                      </Text>

                      {/* Elder Home Specifics */}
                      {selectedUser.role === 'ELDER_HOME' && (
                        <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                          {Boolean(selectedUser.professionalProfile.facilities) && (
                            <Text style={styles.detailText}>
                              <Text style={styles.detailLabel}>Facilities: </Text>
                              {selectedUser.professionalProfile.facilities}
                            </Text>
                          )}
                          {Boolean(selectedUser.professionalProfile.policies) && (
                            <Text style={styles.detailText}>
                              <Text style={styles.detailLabel}>Policies: </Text>
                              {selectedUser.professionalProfile.policies}
                            </Text>
                          )}
                          <TouchableOpacity
                            style={styles.viewProfileBtn}
                            onPress={() => {
                              const u = selectedUser;
                              closeUserDetails();
                              navigation.navigate('ElderHomeDetail', {
                                id: u.professionalProfile?.id || u.id,
                                elderHomeId: u.professionalProfile?.id || u.id,
                                elderHome: {
                                  ...u.professionalProfile,
                                  userId: u.id,
                                  user: u,
                                  fullName: u.fullName,
                                },
                              });
                            }}
                          >
                            <MaterialCommunityIcons name="home-heart" size={18} color="#fff" />
                            <Text style={styles.viewProfileBtnText}>Open Full Elder Home Page</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {/* Uploaded NIC & License Documents */}
                      {(selectedUser.professionalProfile.idFrontImage ||
                        selectedUser.professionalProfile.idBackImage) && (
                        <View style={{ marginTop: 12 }}>
                          <Text style={styles.detailLabel}>ID / NIC Documents:</Text>
                          <View style={styles.imageRow}>
                            {selectedUser.professionalProfile.idFrontImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Front Side</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.professionalProfile.idFrontImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.professionalProfile.idFrontImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                            {selectedUser.professionalProfile.idBackImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Back Side</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.professionalProfile.idBackImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.professionalProfile.idBackImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                          </View>
                        </View>
                      )}

                      {(selectedUser.professionalProfile.licenseFrontImage ||
                        selectedUser.professionalProfile.licenseBackImage) && (
                        <View style={{ marginTop: 12 }}>
                          <Text style={styles.detailLabel}>License Documents:</Text>
                          <View style={styles.imageRow}>
                            {selectedUser.professionalProfile.licenseFrontImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Front Side</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.professionalProfile.licenseFrontImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.professionalProfile.licenseFrontImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                            {selectedUser.professionalProfile.licenseBackImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Back Side</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.professionalProfile.licenseBackImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.professionalProfile.licenseBackImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                          </View>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Pharmacist Details */}
                  {selectedUser.pharmacistProfile && (
                    <View style={[styles.sectionCard, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}>
                      <Text style={styles.sectionCardTitle}>Pharmacy Details</Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Business Name: </Text>
                        {selectedUser.pharmacistProfile.businessName || 'N/A'}
                      </Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>License Number: </Text>
                        {selectedUser.pharmacistProfile.licenseNumber || 'N/A'}
                      </Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Address: </Text>
                        {selectedUser.pharmacistProfile.address || 'N/A'}
                      </Text>
                      {(selectedUser.pharmacistProfile.licenseFrontImage ||
                        selectedUser.pharmacistProfile.licenseBackImage) && (
                        <View style={{ marginTop: 10 }}>
                          <Text style={styles.detailLabel}>License Documents:</Text>
                          <View style={styles.imageRow}>
                            {selectedUser.pharmacistProfile.licenseFrontImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Front</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.pharmacistProfile.licenseFrontImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.pharmacistProfile.licenseFrontImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                            {selectedUser.pharmacistProfile.licenseBackImage && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.imageLabel}>Back</Text>
                                <ImageWithFallback
                                  uri={resolveImage(selectedUser.pharmacistProfile.licenseBackImage)}
                                  style={styles.licenseImg}
                                  onPress={() =>
                                    setSelectedImage(resolveImage(selectedUser.pharmacistProfile.licenseBackImage))
                                  }
                                  colors={colors}
                                />
                              </View>
                            )}
                          </View>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Patient Details */}
                  {selectedUser.patientProfile && (
                    <View style={[styles.sectionCard, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}>
                      <Text style={styles.sectionCardTitle}>Patient Account Details</Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>NIC Number: </Text>
                        {selectedUser.patientProfile.nicNumber || 'Not filled'}
                      </Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Address: </Text>
                        {selectedUser.patientProfile.address || 'Not filled'}
                      </Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Emergency Contact: </Text>
                        {selectedUser.patientProfile.emergencyContact || 'Not filled'}
                      </Text>
                      <Text style={styles.detailText}>
                        <Text style={styles.detailLabel}>Date of Birth: </Text>
                        {selectedUser.patientProfile.dob
                          ? new Date(selectedUser.patientProfile.dob).toISOString().split('T')[0]
                          : 'Not filled'}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* ================= TAB 2: FINANCE DETAILS ================= */}
              {selectedUser?.professionalProfile && activeDetailTab === 'FINANCE' && (
                <View>
                  {loadingWallet ? (
                    <View style={{ padding: 40, alignItems: 'center' }}>
                      <ActivityIndicator size="large" color={colors.primary} />
                      <Text style={{ color: colors.textLight, marginTop: 10 }}>Loading finance ledger...</Text>
                    </View>
                  ) : (
                    <>
                      <View
                        style={[
                          styles.adminWalletBalanceCard,
                          { backgroundColor: (selectedDoctorWallet?.walletBalance || 0) >= 0 ? '#065f46' : '#991b1b' },
                        ]}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: 'bold' }}>
                            CURRENT WALLET BALANCE
                          </Text>
                          {selectedDoctorWallet?.isWalletBlocked && (
                            <View style={{ backgroundColor: '#ef4444', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                              <Text style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>WALLET BLOCKED</Text>
                            </View>
                          )}
                        </View>
                        <Text style={{ color: '#fff', fontSize: 28, fontWeight: 'bold', marginTop: 4 }}>
                          {(selectedDoctorWallet?.walletBalance || 0) >= 0
                            ? `+Rs. ${Number(selectedDoctorWallet?.walletBalance || 0).toFixed(2)}`
                            : `-Rs. ${Math.abs(Number(selectedDoctorWallet?.walletBalance || 0)).toFixed(2)}`}
                        </Text>
                        <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12, marginTop: 4 }}>
                          {(selectedDoctorWallet?.walletBalance || 0) >= 0
                            ? 'Payable earnings owed to professional from online Card visits.'
                            : 'Commission due owed to Company from Cash visits.'}
                        </Text>

                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                          <TouchableOpacity
                            style={{
                              flex: 1,
                              backgroundColor: 'rgba(255,255,255,0.2)',
                              paddingVertical: 8,
                              paddingHorizontal: 12,
                              borderRadius: 8,
                              alignItems: 'center',
                              flexDirection: 'row',
                              justifyContent: 'center',
                              gap: 6,
                            }}
                            onPress={handleToggleWalletBlock}
                            disabled={togglingWalletBlock}
                          >
                            <Ionicons
                              name={selectedDoctorWallet?.isWalletBlocked ? 'lock-open-outline' : 'lock-closed-outline'}
                              size={15}
                              color="#fff"
                            />
                            <Text style={{ color: '#fff', fontSize: 12, fontWeight: 'bold' }}>
                              {togglingWalletBlock
                                ? 'Updating...'
                                : selectedDoctorWallet?.isWalletBlocked
                                ? 'Unblock Wallet'
                                : 'Block Wallet'}
                            </Text>
                          </TouchableOpacity>

                          {pendingModalPayoutCount > 0 && (
                            <TouchableOpacity
                              style={{
                                flex: 1,
                                backgroundColor: '#f59e0b',
                                paddingVertical: 8,
                                paddingHorizontal: 12,
                                borderRadius: 8,
                                alignItems: 'center',
                                flexDirection: 'row',
                                justifyContent: 'center',
                                gap: 6,
                              }}
                              onPress={() => setActiveDetailTab('PAYOUTS')}
                            >
                              <Ionicons name="cash-outline" size={15} color="#fff" />
                              <Text style={{ color: '#fff', fontSize: 12, fontWeight: 'bold' }}>
                                Pay Request ({pendingModalPayoutCount})
                              </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text, marginBottom: 10, marginTop: 16 }}>
                        Transaction History ({selectedDoctorWallet?.transactions?.length || 0} entries)
                      </Text>

                      {!selectedDoctorWallet?.transactions || selectedDoctorWallet.transactions.length === 0 ? (
                        <View style={{ padding: 30, alignItems: 'center' }}>
                          <Ionicons name="receipt-outline" size={40} color={colors.textLight} />
                          <Text style={{ color: colors.textLight, marginTop: 8, fontStyle: 'italic' }}>
                            No financial transactions recorded yet.
                          </Text>
                        </View>
                      ) : (
                        selectedDoctorWallet.transactions.map((tx) => {
                          const isCredit = tx.type === 'CREDIT';
                          return (
                            <View
                              key={tx.id}
                              style={[styles.adminTxCard, { backgroundColor: colors.surfaceLight, borderColor: colors.border }]}
                            >
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <View
                                    style={{
                                      paddingHorizontal: 6,
                                      paddingVertical: 2,
                                      borderRadius: 4,
                                      backgroundColor:
                                        tx.paymentMethod === 'CARD'
                                          ? '#dbeafe'
                                          : tx.paymentMethod === 'BANK_TRANSFER'
                                          ? '#ede9fe'
                                          : '#fef3c7',
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 10,
                                        fontWeight: 'bold',
                                        color:
                                          tx.paymentMethod === 'CARD'
                                            ? '#1e40af'
                                            : tx.paymentMethod === 'BANK_TRANSFER'
                                            ? '#6d28d9'
                                            : '#92400e',
                                      }}
                                    >
                                      {tx.paymentMethod}
                                    </Text>
                                  </View>
                                  <Text style={{ fontSize: 11, color: colors.textLight }}>{formatDateTime(tx.createdAt)}</Text>
                                </View>

                                <Text
                                  style={{
                                    fontSize: 14,
                                    fontWeight: 'bold',
                                    color: isCredit ? '#10b981' : '#ef4444',
                                  }}
                                >
                                  {isCredit
                                    ? `+Rs. ${Math.abs(tx.amount).toFixed(2)}`
                                    : `-Rs. ${Math.abs(tx.amount).toFixed(2)}`}
                                </Text>
                              </View>

                              <Text style={{ fontSize: 12, color: colors.text, marginTop: 6 }}>{tx.description}</Text>

                              <View
                                style={{
                                  flexDirection: 'row',
                                  justifyContent: 'space-between',
                                  marginTop: 8,
                                  paddingTop: 6,
                                  borderTopWidth: 1,
                                  borderTopColor: colors.border,
                                }}
                              >
                                <Text style={{ fontSize: 11, color: colors.textLight }}>
                                  Total: Rs. {Number(tx.totalFee || 0).toFixed(2)}
                                </Text>
                                <Text style={{ fontSize: 11, color: '#ef4444' }}>
                                  Comm: Rs. {Number(tx.commissionAmount || 0).toFixed(2)}
                                </Text>
                                <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.text }}>
                                  Bal: Rs. {Number(tx.balanceAfter || 0).toFixed(2)}
                                </Text>
                              </View>
                            </View>
                          );
                        })
                      )}
                    </>
                  )}
                </View>
              )}

              {/* ================= TAB 3: BANK ACCOUNT DETAILS (ADMIN ONLY) ================= */}
              {selectedUser?.professionalProfile && activeDetailTab === 'BANK' && (
                <View style={{ gap: 14 }}>
                  <View
                    style={[
                      styles.sectionCard,
                      {
                        backgroundColor: hasBankAccount ? colors.surfaceLight : '#f59e0b12',
                        borderColor: hasBankAccount ? colors.primary + '50' : '#f59e0b60',
                        borderWidth: 1.5,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Ionicons name="business" size={22} color={hasBankAccount ? colors.primary : '#d97706'} />
                        <Text style={{ fontSize: 15, fontWeight: 'bold', color: colors.text }}>
                          Registered Payout Bank Account
                        </Text>
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                          backgroundColor: hasBankAccount ? '#10b98120' : '#f59e0b25',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: 'bold',
                            color: hasBankAccount ? '#059669' : '#b45309',
                          }}
                        >
                          {hasBankAccount ? 'VERIFIED' : 'NOT SET'}
                        </Text>
                      </View>
                    </View>

                    {hasBankAccount ? (
                      <View style={{ gap: 10 }}>
                        <View style={styles.bankDetailRow}>
                          <Text style={styles.bankDetailLabel}>Bank Name</Text>
                          <Text style={styles.bankDetailValue}>{modalBank.bankName || 'N/A'}</Text>
                        </View>
                        <View style={styles.bankDetailRow}>
                          <Text style={styles.bankDetailLabel}>Branch Name</Text>
                          <Text style={styles.bankDetailValue}>{modalBank.branchName || 'N/A'}</Text>
                        </View>
                        <View style={styles.bankDetailRow}>
                          <Text style={styles.bankDetailLabel}>Account Number</Text>
                          <Text style={[styles.bankDetailValue, { fontSize: 16, color: colors.primary }]}>
                            {modalBank.accountNumber}
                          </Text>
                        </View>
                        <View style={styles.bankDetailRow}>
                          <Text style={styles.bankDetailLabel}>Account Holder Name</Text>
                          <Text style={styles.bankDetailValue}>{modalBank.accountHolderName || 'N/A'}</Text>
                        </View>
                      </View>
                    ) : (
                      <Text style={{ fontSize: 13, color: colors.textLight, lineHeight: 20 }}>
                        This healthcare professional has not added their payout bank account details yet. They must complete 100% of their bank details before setting up a new working location.
                      </Text>
                    )}
                  </View>

                  <View
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      backgroundColor: colors.surfaceLight,
                      borderWidth: 1,
                      borderColor: colors.border,
                      flexDirection: 'row',
                      gap: 8,
                    }}
                  >
                    <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
                    <Text style={{ flex: 1, fontSize: 12, color: colors.textLight, lineHeight: 17 }}>
                      <Text style={{ fontWeight: 'bold', color: colors.text }}>Admin Only:</Text> Patients never see these bank details. All card payments go to the Company PayHere account, and Admin transfers payouts to this bank account upon request.
                    </Text>
                  </View>
                </View>
              )}

              {/* ================= TAB 4: PAYOUT / FINANCE REQUESTS (PAY RIGHT HERE!) ================= */}
              {selectedUser?.professionalProfile && activeDetailTab === 'PAYOUTS' && (
                <View style={{ gap: 12 }}>
                  {loadingWallet ? (
                    <View style={{ padding: 40, alignItems: 'center' }}>
                      <ActivityIndicator size="large" color={colors.primary} />
                      <Text style={{ color: colors.textLight, marginTop: 10 }}>Loading payout requests...</Text>
                    </View>
                  ) : modalPayouts.length === 0 ? (
                    <View style={{ padding: 36, alignItems: 'center' }}>
                      <Ionicons name="cash-outline" size={46} color={colors.textLight} />
                      <Text style={{ color: colors.text, fontWeight: 'bold', marginTop: 10, fontSize: 15 }}>
                        No Payout Requests Yet
                      </Text>
                      <Text style={{ color: colors.textLight, fontSize: 12, textAlign: 'center', marginTop: 4 }}>
                        When this healthcare professional submits a withdrawal request from their wallet, you can approve and mark it paid right here.
                      </Text>
                    </View>
                  ) : (
                    modalPayouts.map((req) => {
                      const isPending = req.status === 'PENDING';
                      const isApproved = req.status === 'APPROVED';
                      const isProcessing = processingPayoutId === req.id;

                      return (
                        <View
                          key={req.id}
                          style={[
                            styles.sectionCard,
                            {
                              backgroundColor: colors.surfaceLight,
                              borderColor: isPending ? '#f59e0b' : isApproved ? '#10b98150' : '#ef444450',
                              borderWidth: isPending ? 1.5 : 1,
                            },
                          ]}
                        >
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontSize: 20, fontWeight: 'bold', color: colors.primary }}>
                              Rs. {Number(req.amount || 0).toFixed(2)}
                            </Text>
                            <View
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 4,
                                borderRadius: 8,
                                backgroundColor: isPending ? '#fef3c7' : isApproved ? '#d1fae5' : '#fee2e2',
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: 'bold',
                                  color: isPending ? '#92400e' : isApproved ? '#065f46' : '#991b1b',
                                }}
                              >
                                {req.status}
                              </Text>
                            </View>
                          </View>

                          <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 2, marginBottom: 10 }}>
                            Requested: {formatDateTime(req.createdAt) || 'N/A'}
                          </Text>

                          {/* Transfer Destination Bank Info */}
                          <View
                            style={{
                              backgroundColor: colors.surface,
                              padding: 10,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: colors.border,
                              marginBottom: 10,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.textLight, marginBottom: 4 }}>
                              TRANSFER TO BANK ACCOUNT
                            </Text>
                            <Text style={{ fontSize: 13, fontWeight: 'bold', color: colors.text }}>
                              {req.bankName} {req.branchName ? `— ${req.branchName}` : ''}
                            </Text>
                            <Text style={{ fontSize: 13, color: colors.primary, fontWeight: 'bold', marginTop: 2 }}>
                              A/C: {req.accountNumber}
                            </Text>
                            <Text style={{ fontSize: 12, color: colors.textLight, marginTop: 2 }}>
                              Holder: {req.accountHolderName}
                            </Text>
                          </View>

                          {isPending ? (
                            <View style={{ gap: 8 }}>
                              <TextInput
                                style={[
                                  styles.modalInput,
                                  { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border },
                                ]}
                                placeholder="Bank Transfer Reference / Slip No *"
                                placeholderTextColor={colors.textMuted}
                                value={payoutRefMap[req.id] || ''}
                                onChangeText={(val) => setPayoutRefMap((p) => ({ ...p, [req.id]: val }))}
                              />
                              <TextInput
                                style={[
                                  styles.modalInput,
                                  { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border },
                                ]}
                                placeholder="Optional Admin Note (e.g. Transferred via BOC Online)"
                                placeholderTextColor={colors.textMuted}
                                value={payoutNoteMap[req.id] || ''}
                                onChangeText={(val) => setPayoutNoteMap((p) => ({ ...p, [req.id]: val }))}
                              />
                              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                                <TouchableOpacity
                                  style={[styles.rejectPayoutBtn, isProcessing && { opacity: 0.6 }]}
                                  onPress={() => handleProcessPayout(req.id, 'REJECT')}
                                  disabled={isProcessing}
                                >
                                  <Ionicons name="close-circle-outline" size={16} color="#dc2626" />
                                  <Text style={{ color: '#dc2626', fontWeight: 'bold', fontSize: 13 }}>Reject</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                  style={[styles.approvePayoutBtn, isProcessing && { opacity: 0.6 }]}
                                  onPress={() => handleProcessPayout(req.id, 'APPROVE')}
                                  disabled={isProcessing}
                                >
                                  {isProcessing ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                  ) : (
                                    <>
                                      <Ionicons name="checkmark-circle" size={16} color="#fff" />
                                      <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 13 }}>
                                        Approve & Pay
                                      </Text>
                                    </>
                                  )}
                                </TouchableOpacity>
                              </View>
                            </View>
                          ) : (
                            <View style={{ gap: 2 }}>
                              {Boolean(req.referenceNumber) && (
                                <Text style={{ fontSize: 12, color: colors.text }}>
                                  <Text style={{ fontWeight: 'bold' }}>Transfer Ref: </Text>
                                  {req.referenceNumber}
                                </Text>
                              )}
                              {Boolean(req.adminNote) && (
                                <Text style={{ fontSize: 12, color: colors.textLight }}>
                                  <Text style={{ fontWeight: 'bold' }}>Admin Note: </Text>
                                  {req.adminNote}
                                </Text>
                              )}
                              {req.processedAt && (
                                <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 2 }}>
                                  Processed: {formatDateTime(req.processedAt)}
                                </Text>
                              )}
                            </View>
                          )}
                        </View>
                      );
                    })
                  )}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Fullscreen Document Image Viewer Modal */}
      <Modal
        visible={!!selectedImage}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedImage(null)}
      >
        <View style={styles.modalBg}>
          <ScrollView
            contentContainerStyle={styles.modalContent}
            maximumZoomScale={5}
            minimumZoomScale={1}
            centerContent={true}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
          >
            <TouchableWithoutFeedback>
              <Image source={{ uri: selectedImage }} style={styles.fullImage} resizeMode="contain" />
            </TouchableWithoutFeedback>
          </ScrollView>
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.downloadBtn} onPress={downloadImage}>
              <Ionicons name="download-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
              <Text style={[styles.closeBtnText, { color: '#fff' }]}>Download</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.closeBtn} onPress={() => setSelectedImage(null)}>
              <Text style={styles.closeBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const getStyles = (colors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    center: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: 24, fontWeight: 'bold', color: colors.text, marginTop: 10 },
    headerSub: { fontSize: 13, color: colors.textLight, marginBottom: 10 },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: SIZES.radius,
      paddingHorizontal: 15,
      marginBottom: 15,
      height: 45,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchIcon: { marginRight: 10 },
    searchInput: { flex: 1, color: colors.text, fontSize: 14 },
    emptyState: { padding: 40, alignItems: 'center' },
    noData: { color: colors.textLight, fontStyle: 'italic', textAlign: 'center' },
    card: {
      backgroundColor: colors.surface,
      borderRadius: SIZES.radius,
      padding: 16,
      marginBottom: 12,
      elevation: 1,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    name: { fontSize: 16, fontWeight: 'bold', color: colors.text },
    badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
    badgeText: { fontSize: 10, fontWeight: 'bold' },
    email: { fontSize: 13, color: colors.textLight, marginTop: 2 },
    quickChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    quickChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 8,
      borderWidth: 1,
    },
    pendingPayoutBanner: {
      marginTop: 10,
      padding: 10,
      borderRadius: 10,
      backgroundColor: '#fffbeb',
      borderWidth: 1.5,
      borderColor: '#f59e0b',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    payNowPill: {
      backgroundColor: '#d97706',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
    },
    cardActionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
    },
    viewDetailsMainBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 16,
      borderRadius: 10,
      alignSelf: 'flex-start',
    },
    viewDetailsMainBtnText: {
      color: '#fff',
      fontSize: 12,
      fontWeight: 'bold',
    },
    secondaryOutlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 10,
      borderWidth: 1,
    },
    detailText: { fontSize: 13, color: colors.text, marginBottom: 5, lineHeight: 19 },
    detailLabel: { fontWeight: 'bold', color: colors.textLight },
    timestampContainer: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
    timestampItem: { flexDirection: 'row', alignItems: 'center' },
    timestampLabel: { fontSize: 11, color: colors.textLight, fontWeight: '600', marginRight: 5 },
    timestampValue: { fontSize: 11, color: colors.text },
    filterScroll: { flexGrow: 0, marginBottom: 10, marginTop: 12 },
    filterBtn: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    filterText: { fontSize: 13, color: colors.textLight, fontWeight: '600' },
    filterTextActive: { color: '#fff' },
    imageRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
    imageLabel: { fontSize: 12, color: colors.textLight, marginBottom: 4 },
    licenseImg: { width: '100%', height: 110, borderRadius: SIZES.radius, backgroundColor: colors.border },
    modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center', padding: 20 },
    modalContent: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    fullImage: { width: Dimensions.get('window').width * 0.9, height: Dimensions.get('window').height * 0.75 },
    modalActions: { flexDirection: 'row', position: 'absolute', bottom: 30, gap: 15, zIndex: 10 },
    downloadBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 12,
      backgroundColor: colors.primary,
      borderRadius: 20,
      paddingHorizontal: 25,
    },
    closeBtn: { padding: 12, backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 30 },
    closeBtnText: { color: colors.text, fontWeight: 'bold' },
    viewProfileBtn: {
      marginTop: 10,
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: SIZES.radius,
    },
    viewProfileBtnText: { color: '#fff', fontSize: 13, fontWeight: 'bold' },
    walletModalBg: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 14,
    },
    detailModalContent: {
      width: '100%',
      maxWidth: 640,
      maxHeight: '90%',
      borderRadius: 16,
      overflow: 'hidden',
      elevation: 6,
    },
    walletModalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: 16,
      borderBottomWidth: 1,
    },
    walletModalTitle: { fontSize: 18, fontWeight: 'bold' },
    detailTabBar: {
      flexDirection: 'row',
      borderBottomWidth: 1,
    },
    detailTabItem: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 12,
      paddingHorizontal: 4,
    },
    detailTabLabel: {
      fontSize: 12,
      fontWeight: 'bold',
    },
    tabBadge: {
      backgroundColor: '#ef4444',
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
      marginLeft: 2,
    },
    tabBadgeText: {
      color: '#fff',
      fontSize: 10,
      fontWeight: 'bold',
    },
    sectionCard: {
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
    },
    sectionCardTitle: {
      fontSize: 13,
      fontWeight: 'bold',
      color: colors.primary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 10,
    },
    bankDetailRow: {
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    bankDetailLabel: {
      fontSize: 11,
      color: colors.textLight,
      fontWeight: '600',
    },
    bankDetailValue: {
      fontSize: 14,
      color: colors.text,
      fontWeight: 'bold',
      marginTop: 2,
    },
    modalInput: {
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
    },
    approvePayoutBtn: {
      flex: 1.5,
      backgroundColor: '#10b981',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 11,
      borderRadius: 9,
    },
    rejectPayoutBtn: {
      flex: 1,
      backgroundColor: '#fef2f2',
      borderWidth: 1,
      borderColor: '#ef444460',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 11,
      borderRadius: 9,
    },
    adminWalletBalanceCard: {
      borderRadius: 12,
      padding: 16,
    },
    adminTxCard: {
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      marginBottom: 8,
    },
  });

export default AdminUsersScreen;

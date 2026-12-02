import React, { useEffect, useState, useContext } from 'react';
import { TouchableOpacity, Text, View, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { Ionicons } from '@expo/vector-icons';
import { AuthContext } from '../context/authContext';
import { useTheme } from '../context/themeContext';
import { GOOGLE_AUTH_CONFIG } from '../config/googleAuth';
import { SIZES } from '../styles/theme';

WebBrowser.maybeCompleteAuthSession();

const GooglePatientAuthButton = ({ mode = 'signin', onError }) => {
  const { googleLogin } = useContext(AuthContext);
  const { colors, isDarkMode } = useTheme();
  const [submitting, setSubmitting] = useState(false);

  const webRedirectUri =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.origin
      : undefined;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: GOOGLE_AUTH_CONFIG.webClientId,
    androidClientId: GOOGLE_AUTH_CONFIG.androidClientId,
    iosClientId: GOOGLE_AUTH_CONFIG.iosClientId,
    ...(webRedirectUri ? { redirectUri: webRedirectUri } : {}),
    selectAccount: true,
  });

  useEffect(() => {
    if (!response) return;

    if (response.type === 'success') {
      const idToken = response.authentication?.idToken || response.params?.id_token || null;
      const accessToken = response.authentication?.accessToken || response.params?.access_token || null;

      if (!idToken && !accessToken) {
        onError?.('Could not get Google authentication token. Please try again.');
        return;
      }

      (async () => {
        setSubmitting(true);
        onError?.('');
        const result = await googleLogin({ idToken, accessToken });
        setSubmitting(false);
        if (!result.success) {
          onError?.(result.message || 'Google Sign-In failed');
        }
      })();
    } else if (response.type === 'error') {
      const msg = response.error?.message || 'Google Sign-In failed. Please try again.';
      onError?.(msg);
    }
  }, [response]);

  const handlePress = async () => {
    onError?.('');
    try {
      await promptAsync();
    } catch (err) {
      onError?.('Unable to open Google Sign-In. Please try again.');
    }
  };

  const styles = getStyles(colors, isDarkMode);
  const label = mode === 'signup' ? 'Sign up with Google' : 'Continue with Google';

  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        style={[styles.button, (!request || submitting) && styles.buttonDisabled]}
        onPress={handlePress}
        disabled={!request || submitting}
        activeOpacity={0.85}
      >
        {submitting ? (
          <ActivityIndicator color={colors.primary} size="small" />
        ) : (
          <View style={styles.row}>
            <View style={styles.iconCircle}>
              <Ionicons name="logo-google" size={18} color="#DB4437" />
            </View>
            <View style={styles.textGroup}>
              <Text style={styles.buttonText}>{label}</Text>
              <Text style={styles.patientTag}>For Patients Only</Text>
            </View>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
};

const getStyles = (colors, isDarkMode) =>
  StyleSheet.create({
    wrapper: {
      width: '100%',
    },
    button: {
      backgroundColor: isDarkMode ? colors.surfaceLight : '#ffffff',
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: SIZES.radius,
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDarkMode ? 0.2 : 0.08,
      shadowRadius: 4,
      elevation: 2,
    },
    buttonDisabled: {
      opacity: 0.6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
    },
    iconCircle: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: '#fef2f2',
      alignItems: 'center',
      justifyContent: 'center',
    },
    textGroup: {
      alignItems: 'flex-start',
    },
    buttonText: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    patientTag: {
      color: colors.textMuted || colors.textLight,
      fontSize: 11,
      fontWeight: '500',
      marginTop: 1,
    },
  });

export default GooglePatientAuthButton;

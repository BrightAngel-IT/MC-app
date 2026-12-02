import React, { createContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api/axios';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUser();
    
    const interceptor = api.interceptors.response.use(
      (response) => response,
      async (error) => {
        if (error.response && error.response.status === 401) {
          await logout();
        }
        return Promise.reject(error);
      }
    );
    
    return () => {
      api.interceptors.response.eject(interceptor);
    };
  }, []);

  // App eka on wanakota user wa auto load ganna
  const loadUser = async () => {
    try {
      const storedUser = await AsyncStorage.getItem('userData');
      if (storedUser) {
        setUser(JSON.parse(storedUser));
      }
    } catch (e) {
      console.log('Failed to load user', e);
    }
    setLoading(false);
  };

  const login = async (email, password) => {
    try {
      const response = await api.post('/auth/login', { email, password });
      const { token, user: userData } = response.data;
      
      await AsyncStorage.setItem('userToken', token);
      await AsyncStorage.setItem('userData', JSON.stringify(userData));
      setUser(userData);
      return { success: true };
    } catch (error) {
      return { 
        success: false, 
        message: error.response?.data?.message || 'Login failed' 
      };
    }
  };

  const register = async (userData) => {
    try {
      const response = await api.post('/auth/register', userData);
      const { token, user: registeredUser } = response.data;
      
      await AsyncStorage.setItem('userToken', token);
      await AsyncStorage.setItem('userData', JSON.stringify(registeredUser));
      setUser(registeredUser);
      return { success: true };
    } catch (error) {
      return { 
        success: false, 
        message: error.response?.data?.message || 'Registration failed' 
      };
    }
  };

  const googleLogin = async ({ idToken, accessToken }) => {
    try {
      const response = await api.post('/auth/google', { idToken, accessToken });
      const { token, user: googleUser, isNewUser } = response.data;

      await AsyncStorage.setItem('userToken', token);
      await AsyncStorage.setItem('userData', JSON.stringify(googleUser));
      setUser(googleUser);
      return { success: true, isNewUser };
    } catch (error) {
      return {
        success: false,
        message: error.response?.data?.message || 'Google Sign-In failed'
      };
    }
  };

  const logout = async () => {
    try {
      const token = await AsyncStorage.getItem('userToken');
      if (token) {
        await api.put('/auth/push-token', { expoPushToken: null }).catch(() => {});
      }
    } catch (e) {}
    await AsyncStorage.removeItem('userToken');
    await AsyncStorage.removeItem('userData');
    setUser(null);
  };

  const checkStatus = async () => {
    try {
      const response = await api.get('/auth/me');
      const latestUser = response.data.user;
      await AsyncStorage.setItem('userData', JSON.stringify(latestUser));
      setUser(latestUser);
    } catch (error) {
      // 401 interceptor will handle logout
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, googleLogin, logout, checkStatus }}>
      {children}
    </AuthContext.Provider>
  );
};

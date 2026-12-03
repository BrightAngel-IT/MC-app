import React, { useContext } from 'react';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View, Text, ActivityIndicator, Platform } from 'react-native';
import { FontAwesome5, Ionicons } from '@expo/vector-icons';

import { AuthContext } from '../context/authContext';
import { useTheme } from '../context/themeContext';
import { useLanguage } from '../context/LanguageContext';
import LoginScreen from '../screens/Auth/loginScreen';
import RegisterScreen from '../screens/Auth/registerScreen';
import PendingApprovalScreen from '../screens/Auth/PendingApprovalScreen';

import PatientDashboard from '../screens/patient/patientDashboard';
import DoctorSearch from '../screens/patient/DoctorSearch';
import AppointmentsScreen from '../screens/patient/AppointmentsScreen';
import ProfileScreen from '../screens/patient/ProfileScreen';
import PharmacyScreen from '../screens/patient/PharmacyScreen';
import PharmacyShopScreen from '../screens/patient/PharmacyShopScreen';
import AllProductsScreen from '../screens/patient/AllProductsScreen';
import NurseScreen from '../screens/patient/NurseScreen';
import LabTechSearch from '../screens/patient/LabTechSearch';
import ParamedicSearch from '../screens/patient/ParamedicSearch';
import CaregiverSearch from '../screens/patient/CaregiverSearch';
import ElderHomeSearch from '../screens/patient/ElderHomeSearch';
import ElderHomeDetailScreen from '../screens/patient/ElderHomeDetailScreen';
import PatientFinanceScreen from '../screens/patient/PatientFinanceScreen';
import ElderHomeDashboard from '../screens/ElderHome/ElderHomeDashboard';
import ProfessionalDashboard from '../screens/Professional/ProfessionalDashboard';
import ProfessionalAppointments from '../screens/Professional/ProfessionalAppointments';
import ParamedicSOS from '../screens/Professional/ParamedicSOS';
import VendorDashboard from '../screens/Vendor/VendorDashboard';
import VendorProductsScreen from '../screens/Vendor/VendorProductsScreen';
import VendorOrdersScreen from '../screens/Vendor/VendorOrdersScreen';
import AdminDashboard from '../screens/Admin/AdminDashboard';
import ReportsScreen from '../screens/ReportsScreen';
import AdminReportsScreen from '../screens/Admin/AdminReportsScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CalendarScreen from '../screens/CalendarScreen';
import EditProfessionalProfileScreen from '../screens/Professional/EditProfessionalProfileScreen';
import ProfessionalWalletScreen from '../screens/Professional/ProfessionalWalletScreen';
import AdminProfileScreen from '../screens/Admin/AdminProfileScreen';
import ChatbotScreen from '../screens/ChatbotScreen';
import ProfessionalPackagesScreen from '../screens/Professional/ProfessionalPackagesScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// Common responsive tab bar options helper (guarantees visible labels on Mobile Web, Desktop Web, Android & iOS)
const getCommonTabBarStyle = (colors) => ({
  backgroundColor: colors.surface,
  borderTopColor: colors.border,
  borderTopWidth: 1,
  elevation: 8,
  shadowColor: '#000',
  shadowOffset: { width: 0, height: -2 },
  shadowOpacity: 0.08,
  shadowRadius: 6,
  height: Platform.OS === 'web' ? 64 : 66,
  paddingBottom: Platform.OS === 'web' ? 6 : 8,
  paddingTop: 4,
});

const getCommonTabScreenOptions = (colors) => ({
  headerShown: false,
  tabBarShowLabel: true,
  tabBarLabelPosition: 'below-icon',
  tabBarStyle: getCommonTabBarStyle(colors),
  tabBarActiveTintColor: colors.primary,
  tabBarInactiveTintColor: colors.textMuted,
  tabBarItemStyle: {
    paddingVertical: 0,
    height: 54,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBarIconStyle: {
    height: 24,
    marginBottom: 0,
  },
  tabBarLabelStyle: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 13,
    marginTop: 2,
    marginBottom: 0,
  },
});

const renderTabLabel = (text) => ({ color }) => (
  <Text
    numberOfLines={1}
    ellipsizeMode="tail"
    style={{
      color,
      fontSize: 10,
      fontWeight: '600',
      lineHeight: 13,
      marginTop: 2,
      textAlign: 'center',
    }}
  >
    {text}
  </Text>
);

// Patient Bottom Tabs
const PatientTabs = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Tab.Navigator screenOptions={getCommonTabScreenOptions(colors)}>
      <Tab.Screen 
        name="HomeTab" 
        component={PatientDashboard} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_home')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="home" color={color} size={19} />
          )
        }} 
      />
      <Tab.Screen 
        name="AppointmentsTab" 
        component={AppointmentsScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_appointments')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="calendar-alt" color={color} size={19} />
          )
        }} 
      />
      <Tab.Screen 
        name="PrescriptionsTab" 
        component={PharmacyScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_prescriptions')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="file-medical" color={color} size={19} />
          )
        }} 
      />
      <Tab.Screen 
        name="FinanceTab" 
        component={PatientFinanceScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_billing')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="file-invoice-dollar" color={color} size={19} />
          )
        }} 
      />
      <Tab.Screen 
        name="ReportsTab" 
        component={ReportsScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_reports')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="chart-bar" color={color} size={19} />
          )
        }} 
      />
      <Tab.Screen 
        name="ProfileTab" 
        component={ProfileScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_profile')),
          tabBarIcon: ({ color }) => (
            <Ionicons name="person" color={color} size={20} />
          )
        }} 
      />
    </Tab.Navigator>
  );
};

// Professional Bottom Tabs
const ProfessionalTabs = () => {
  const { colors } = useTheme();
  const { user } = useContext(AuthContext);
  const { t } = useLanguage();

  return (
    <Tab.Navigator screenOptions={getCommonTabScreenOptions(colors)}>
      <Tab.Screen 
        name="ProfessionalHome" 
        component={ProfessionalDashboard} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_home')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="home" color={color} size={20} />
          )
        }} 
      />
      {user?.role === 'PARAMEDIC' ? (
        <Tab.Screen 
          name="SOSRequests" 
          component={ParamedicSOS} 
          options={{
            tabBarLabel: renderTabLabel('SOS Alerts'),
            tabBarIcon: ({ color }) => (
              <FontAwesome5 name="ambulance" color={color} size={20} />
            )
          }} 
        />
      ) : (
        <Tab.Screen 
          name="AppointmentsTab" 
          component={ProfessionalAppointments} 
          options={{
            tabBarLabel: renderTabLabel(t('nav_appointments')),
            tabBarIcon: ({ color }) => (
              <FontAwesome5 name="calendar-check" color={color} size={20} />
            )
          }} 
        />
      )}
      <Tab.Screen 
        name="ReportsTab" 
        component={ReportsScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_reports')),
          tabBarIcon: ({ color }) => (
            <FontAwesome5 name="chart-bar" color={color} size={20} />
          )
        }} 
      />
      <Tab.Screen 
        name="ProfileTab" 
        component={ProfileScreen} 
        options={{
          tabBarLabel: renderTabLabel(t('nav_profile')),
          tabBarIcon: ({ color }) => (
            <Ionicons name="person" color={color} size={21} />
          )
        }} 
      />
    </Tab.Navigator>
  );
};

// Vendor Bottom Tabs
const VendorTabs = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Tab.Navigator screenOptions={getCommonTabScreenOptions(colors)}>
      <Tab.Screen 
        name="VendorHome" component={VendorDashboard} 
        options={{ tabBarLabel: renderTabLabel(t('nav_home')), tabBarIcon: ({ color }) => (<FontAwesome5 name="store" color={color} size={19} />) }} 
      />
      <Tab.Screen 
        name="VendorOrders" component={VendorOrdersScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_orders')), tabBarIcon: ({ color }) => (<FontAwesome5 name="clipboard-list" color={color} size={19} />) }} 
      />
      <Tab.Screen 
        name="VendorProducts" component={VendorProductsScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_products')), tabBarIcon: ({ color }) => (<FontAwesome5 name="box-open" color={color} size={19} />) }} 
      />
      <Tab.Screen 
        name="ReportsTab" component={ReportsScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_reports')), tabBarIcon: ({ color }) => (<FontAwesome5 name="chart-bar" color={color} size={19} />) }} 
      />
      <Tab.Screen 
        name="ProfileTab" component={ProfileScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_profile')), tabBarIcon: ({ color }) => (<Ionicons name="person" color={color} size={20} />) }} 
      />
    </Tab.Navigator>
  );
};

// Admin Bottom Tabs
const AdminTabs = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Tab.Navigator screenOptions={getCommonTabScreenOptions(colors)}>
      <Tab.Screen 
        name="AdminHome" component={AdminDashboard} 
        options={{ tabBarLabel: renderTabLabel(t('nav_dashboard')), tabBarIcon: ({ color }) => (<FontAwesome5 name="tachometer-alt" color={color} size={20} />) }} 
      />
      <Tab.Screen 
        name="AdminReports" component={AdminReportsScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_reports')), tabBarIcon: ({ color }) => (<FontAwesome5 name="chart-pie" color={color} size={20} />) }} 
      />
      <Tab.Screen 
        name="ProfileTab" component={AdminProfileScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_profile')), tabBarIcon: ({ color }) => (<Ionicons name="person" color={color} size={21} />) }} 
      />
    </Tab.Navigator>
  );
};

// Elder Home Bottom Tabs
const ElderHomeTabs = () => {
  const { colors } = useTheme();
  const { t } = useLanguage();
  return (
    <Tab.Navigator screenOptions={getCommonTabScreenOptions(colors)}>
      <Tab.Screen 
        name="ElderHomeHome" component={ElderHomeDashboard} 
        options={{ tabBarLabel: renderTabLabel(t('nav_dashboard')), tabBarIcon: ({ color }) => (<FontAwesome5 name="home" color={color} size={20} />) }} 
      />
      <Tab.Screen 
        name="ReportsTab" component={ReportsScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_reports')), tabBarIcon: ({ color }) => (<FontAwesome5 name="chart-bar" color={color} size={20} />) }} 
      />
      <Tab.Screen 
        name="ProfileTab" component={ProfileScreen} 
        options={{ tabBarLabel: renderTabLabel(t('nav_profile')), tabBarIcon: ({ color }) => (<Ionicons name="person" color={color} size={21} />) }} 
      />
    </Tab.Navigator>
  );
};

// Main Patient Stack (includes Tabs + hidden screens like DoctorSearch)
const PatientStack = () => {
  const { colors } = useTheme();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MainTabs" component={PatientTabs} />
      <Stack.Screen 
        name="DoctorSearch" 
        component={DoctorSearch} 
        options={{ 
          headerShown: true, 
          title: 'Find a Doctor',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="PharmacyScreen" 
        component={PharmacyScreen} 
        options={{ 
          headerShown: true, 
          title: 'Online Pharmacy',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="PharmacyShopScreen" 
        component={PharmacyShopScreen} 
        options={({ route }) => ({ 
          headerShown: true, 
          title: route.params?.pharmacyName || 'Pharmacy Shop',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        })} 
      />
      <Stack.Screen 
        name="AllProductsScreen" 
        component={AllProductsScreen} 
        options={{ 
          headerShown: true, 
          title: 'Medical Equipment & Products',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="NurseScreen" 
        component={NurseScreen} 
        options={{ 
          headerShown: true, 
          title: 'Home Nursing',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="LabTechSearch" 
        component={LabTechSearch} 
        options={{ 
          headerShown: true, 
          title: 'Medical Tests',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="ParamedicSearch" 
        component={ParamedicSearch} 
        options={{ 
          headerShown: true, 
          title: 'Ambulance & Transport',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="CaregiverSearch" 
        component={CaregiverSearch} 
        options={{ 
          headerShown: true, 
          title: 'Elder Care',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="ElderHomeSearch" 
        component={ElderHomeSearch} 
        options={{ 
          headerShown: true, 
          title: 'Elder Homes',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        }} 
      />
      <Stack.Screen 
        name="ElderHomeDetail" 
        component={ElderHomeDetailScreen} 
        options={({ route }) => ({ 
          headerShown: true, 
          title: route.params?.elderHome?.fullName || 'Elder Home Profile',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
        })} 
      />
      <Stack.Screen 
        name="PatientFinance" 
        component={PatientFinanceScreen} 
        options={{ 
          headerShown: false,
        }} 
      />
      <Stack.Screen 
        name="Chatbot" 
        component={ChatbotScreen} 
        options={{ 
          headerShown: false,
        }} 
      />
    </Stack.Navigator>
  );
};

const linking = {
  prefixes: ['/'],
  config: {
    screens: {
      Login: 'login',
      Register: 'register',
      PendingApproval: 'pending-approval',
      AdminApp: 'admin',
      VendorApp: 'vendor',
      ElderHomeApp: 'elder-home',
      ProfessionalApp: 'doctor',
      PatientApp: 'patient',
      EditProfessionalProfile: 'EditProfessionalProfile',
      ElderHomeDetail: 'elder-home-detail/:id?',
      Notifications: 'notifications',
      Calendar: 'calendar',
      PatientFinance: 'patient-finance',
    }
  }
};

const AppNavigator = () => {
  const { user, loading } = useContext(AuthContext);
  const { colors } = useTheme();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#0891b2" />
      </View>
    );
  }

  const renderScreens = () => {
    if (!user) {
      return (
        <>
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Register" component={RegisterScreen} />
        </>
      );
    }

    if (user.verificationStatus === 'PENDING' || user.verificationStatus === 'REJECTED') {
      return (
        <Stack.Screen name="PendingApproval" component={PendingApprovalScreen} />
      );
    }

    let MainRoleApp = PatientStack;
    let mainRoleName = "PatientApp";

    if (user.role === 'ADMIN') {
      MainRoleApp = AdminTabs;
      mainRoleName = "AdminApp";
    } else if (user.role === 'VENDOR' || user.role === 'PHARMACIST') {
      MainRoleApp = VendorTabs;
      mainRoleName = "VendorApp";
    } else if (user.role === 'ELDER_HOME') {
      MainRoleApp = ElderHomeTabs;
      mainRoleName = "ElderHomeApp";
    } else if (['DOCTOR', 'NURSE', 'PARAMEDIC', 'LAB_TECH', 'CAREGIVER'].includes(user.role)) {
      MainRoleApp = ProfessionalTabs;
      mainRoleName = "ProfessionalApp";
    }

    return (
      <>
        <Stack.Screen name={mainRoleName} component={MainRoleApp} />
        <Stack.Screen 
          name="EditProfessionalProfile" 
          component={EditProfessionalProfileScreen} 
          options={{ 
            headerShown: true, 
            title: 'Edit Personal Details',
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
          }} 
        />
        <Stack.Screen 
          name="Notifications" 
          component={NotificationsScreen} 
          options={{ 
            headerShown: true, 
            title: 'Notifications',
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
          }} 
        />
        <Stack.Screen 
          name="Calendar" 
          component={CalendarScreen} 
          options={{ 
            headerShown: true, 
            title: 'My Calendar',
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
          }} 
        />
        <Stack.Screen 
          name="ElderHomeDetail" 
          component={ElderHomeDetailScreen} 
          options={({ route }) => ({ 
            headerShown: true, 
            title: route.params?.elderHome?.fullName || 'Elder Home Profile',
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
          })} 
        />
        <Stack.Screen 
          name="ProfessionalWallet" 
          component={ProfessionalWalletScreen} 
          options={{ 
            headerShown: false,
          }} 
        />
        <Stack.Screen 
          name="PatientFinance" 
          component={PatientFinanceScreen} 
          options={{ 
            headerShown: false,
          }} 
        />
        <Stack.Screen 
          name="ProfessionalPackages" 
          component={ProfessionalPackagesScreen} 
          options={{ 
            headerShown: false,
          }} 
        />
        <Stack.Screen 
          name="Chatbot" 
          component={ChatbotScreen} 
          options={{ 
            headerShown: false,
          }} 
        />
      </>
    );
  };

  const baseTheme = colors.isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...baseTheme,
    dark: colors.isDark,
    colors: {
      ...baseTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      notification: colors.primary,
    },
  };

  return (
    <NavigationContainer linking={linking} theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        {renderScreens()}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default AppNavigator;

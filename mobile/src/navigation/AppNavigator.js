import React, { useEffect } from 'react';
import {
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { addNotificationResponseListener } from '../lib/push';
import {
  HomeIcon,
  RfqIcon,
  ChatIcon,
  CartIcon,
  YouIcon,
  BuildingIcon,
  OrdersIcon,
} from '../components/AppIcons';

import LoginScreen from '../screens/LoginScreen';
import HomeScreen from '../screens/HomeScreen';
import ProductDetailScreen from '../screens/ProductDetailScreen';
import ChatListScreen from '../screens/ChatListScreen';
import ChatScreen from '../screens/ChatScreen';
import CartScreen from '../screens/CartScreen';
import CheckoutScreen from '../screens/CheckoutScreen';
import SellerBulkUploadScreen from '../screens/SellerBulkUploadScreen';
import SellerHubScreen from '../screens/SellerHubScreen';
import AccountScreen from '../screens/AccountScreen';
import ProfileScreen from '../screens/ProfileScreen';
import OrdersScreen from '../screens/OrdersScreen';
import OrderDetailScreen from '../screens/OrderDetailScreen';
import DealsScreen from '../screens/DealsScreen';
import PrimeMembershipScreen from '../screens/PrimeMembershipScreen';
import LoyaltyRewardsScreen from '../screens/LoyaltyRewardsScreen';
import PostRfqScreen from '../screens/PostRfqScreen';
import PrivacyScreen from '../screens/PrivacyScreen';
import SupportScreen from '../screens/SupportScreen';
import InquiriesScreen from '../screens/InquiriesScreen';
import InquiryThreadScreen from '../screens/InquiryThreadScreen';
import DisputesScreen from '../screens/DisputesScreen';
import DisputeDetailScreen from '../screens/DisputeDetailScreen';
import TurnkeyLineScreen from '../screens/TurnkeyLineScreen';
import BookServiceScreen from '../screens/BookServiceScreen';
import CareersScreen from '../screens/CareersScreen';
import SubscriptionsScreen from '../screens/SubscriptionsScreen';
import LegalSafetyScreen from '../screens/LegalSafetyScreen';
import RoiCalculatorScreen from '../screens/RoiCalculatorScreen';
import BuyerBusinessProfileScreen from '../screens/BuyerBusinessProfileScreen';
import MyRfqsScreen from '../screens/MyRfqsScreen';
import SellerOperationsScreen from '../screens/SellerOperationsScreen';
import SellerTasksScreen from '../screens/SellerTasksScreen';
import AdminOpsScreen from '../screens/AdminOpsScreen';
import BuyerAssistantScreen from '../screens/BuyerAssistantScreen';
import MenuScreen from '../screens/MenuScreen';
import ServiceMarketplaceScreen from '../screens/ServiceMarketplaceScreen';
import ServiceBookingsScreen from '../screens/ServiceBookingsScreen';
import EdgeHubScreen from '../screens/EdgeHubScreen';
import WishlistScreen from '../screens/WishlistScreen';
import CompareScreen from '../screens/CompareScreen';
import SuppliersScreen from '../screens/SuppliersScreen';
import SellerStorefrontScreen from '../screens/SellerStorefrontScreen';
import TechnicianWorkOrderScreen from '../screens/TechnicianWorkOrderScreen';
import ReturnsWarrantyScreen from '../screens/ReturnsWarrantyScreen';
import EnterpriseProcurementScreen from '../screens/EnterpriseProcurementScreen';
import NotificationsInboxScreen from '../screens/NotificationsInboxScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef();

function MainTabs() {
  const { user } = useAuth();
  const { theme } = useTheme();
  const { items } = useCart();
  const insets = useSafeAreaInsets();
  const cartCount = (items || []).reduce((sum, i) => sum + i.qty, 0);
  const isSeller = user?.role === 'SELLER';
  const isTechnician = user?.role === 'TECHNICIAN' || user?.role === 'ENGINEER';
  const bottomPad = Math.max(8, insets.bottom);

  return (
    <Tab.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: theme.headerBg || '#0F172A' },
        headerTintColor: '#fff',
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          height: 56 + bottomPad,
          paddingBottom: bottomPad,
          paddingTop: 6,
        },
        tabBarActiveTintColor: '#F97316',
        tabBarInactiveTintColor: theme.textMuted,
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '700' },
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          headerShown: false,
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, focused }) => (
            <HomeIcon color={focused ? '#F97316' : color} focused={focused} size={22} />
          ),
        }}
      />
      {isSeller ? (
        <Tab.Screen
          name="SellerHubTab"
          component={SellerHubScreen}
          options={{
            title: 'Seller Merchant Hub',
            tabBarLabel: 'My Store',
            tabBarIcon: ({ color, focused }) => (
              <BuildingIcon color={focused ? '#10B981' : color} focused={focused} size={22} />
            ),
          }}
        />
      ) : isTechnician ? (
        <Tab.Screen
          name="TechnicianTab"
          component={TechnicianWorkOrderScreen}
          options={{
            title: 'Field Work Orders',
            tabBarLabel: 'Jobs',
            tabBarIcon: ({ color, focused }) => (
              <OrdersIcon color={focused ? '#F97316' : color} focused={focused} size={22} />
            ),
          }}
        />
      ) : (
        <Tab.Screen
          name="PostRfqTab"
          component={PostRfqScreen}
          options={{
            title: 'Post Buy Requirement (RFQ)',
            tabBarLabel: 'Post RFQ',
            tabBarIcon: ({ color, focused }) => (
              <RfqIcon color={focused ? '#FF9900' : color} focused={focused} size={22} />
            ),
          }}
        />
      )}
      <Tab.Screen
        name="ChatsTab"
        component={ChatListScreen}
        options={{
          title: 'Conversations',
          tabBarLabel: 'Chats',
          tabBarIcon: ({ color, focused }) => (
            <ChatIcon color={focused ? '#1A3FA0' : color} focused={focused} size={22} />
          ),
        }}
      />
      {isSeller ? (
        <Tab.Screen
          name="OrdersTab"
          component={OrdersScreen}
          options={{
            title: 'Store Orders',
            tabBarLabel: 'Orders',
            tabBarIcon: ({ color, focused }) => (
              <OrdersIcon color={focused ? '#1A3FA0' : color} focused={focused} size={22} />
            ),
          }}
        />
      ) : (
        <Tab.Screen
          name="CartTab"
          component={CartScreen}
          options={{
            title: 'Shopping Cart',
            tabBarLabel: 'Cart',
            tabBarIcon: ({ color, focused }) => (
              <CartIcon color={focused ? '#1A3FA0' : color} count={cartCount} focused={focused} size={22} />
            ),
          }}
        />
      )}
      <Tab.Screen
        name="AccountTab"
        component={AccountScreen}
        options={{
          title: 'My Account',
          tabBarLabel: 'You',
          tabBarIcon: ({ color, focused }) => (
            <YouIcon color={focused ? '#1A3FA0' : color} focused={focused} size={22} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const { token, loading } = useAuth();
  const { theme } = useTheme();

  useEffect(() => {
    const subscription = addNotificationResponseListener(navigationRef);
    return () => subscription.remove();
  }, []);

  if (loading) return null;

  const navTheme = {
    ...(theme.mode === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme.mode === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
      background: theme.bg,
      card: theme.surface,
      text: theme.text,
      border: theme.border,
    },
  };

  const linking = {
    prefixes: ['bharathmart://', 'https://bharathmart.up.railway.app'],
    config: {
      screens: {
        Main: {
          screens: {
            HomeTab: 'home',
            ChatsTab: 'chat',
            CartTab: 'cart',
            AccountTab: 'account',
          },
        },
        ProductDetail: 'products/:productId',
        Suppliers: 'suppliers',
        SellerStorefront: 'sellers/:sellerId',
        Wishlist: 'wishlist',
        Compare: 'compare',
        Deals: 'deals',
        ServiceMarketplace: 'services',
        EdgeHub: 'edge',
      },
    },
  };

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme} linking={linking}>
      <Stack.Navigator
        initialRouteName="Main"
        screenOptions={{
          headerStyle: { backgroundColor: theme.headerBg || '#0F172A' },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '700', fontSize: 16 },
          contentStyle: { backgroundColor: theme.bg },
        }}
      >
        <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
            <Stack.Screen name="ProductDetail" component={ProductDetailScreen} options={{ title: 'Product' }} />
            <Stack.Screen name="Chats" component={ChatListScreen} options={{ title: 'Conversations' }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
            <Stack.Screen name="Cart" component={CartScreen} options={{ title: 'My Cart' }} />
            <Stack.Screen name="Checkout" component={CheckoutScreen} options={{ title: 'Checkout' }} />
            <Stack.Screen name="SellerBulkUpload" component={SellerBulkUploadScreen} options={{ title: 'Bulk Upload' }} />
            <Stack.Screen name="SellerHub" component={SellerHubScreen} options={{ title: 'Seller Merchant Hub' }} />
            <Stack.Screen name="Account" component={AccountScreen} options={{ title: 'My Account' }} />
            <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'User Profile' }} />
            <Stack.Screen name="Orders" component={OrdersScreen} options={{ title: 'My Orders' }} />
            <Stack.Screen name="OrderDetail" component={OrderDetailScreen} options={{ title: 'Order Details' }} />
            <Stack.Screen name="Deals" component={DealsScreen} options={{ title: 'Lightning Deals' }} />
            <Stack.Screen name="PrimeMembership" component={PrimeMembershipScreen} options={{ title: 'Prime Membership' }} />
            <Stack.Screen name="LoyaltyRewards" component={LoyaltyRewardsScreen} options={{ title: 'Rewards & Referrals' }} />
            <Stack.Screen name="PostRfq" component={PostRfqScreen} options={{ title: 'Post Buy Requirement' }} />
            <Stack.Screen name="Privacy" component={PrivacyScreen} options={{ title: 'Privacy & Data' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
            <Stack.Screen name="Inquiries" component={InquiriesScreen} options={{ title: 'My Inquiries' }} />
            <Stack.Screen name="InquiryThread" component={InquiryThreadScreen} options={{ title: 'Negotiation' }} />
            <Stack.Screen name="Disputes" component={DisputesScreen} options={{ title: 'My Disputes' }} />
            <Stack.Screen name="DisputeDetail" component={DisputeDetailScreen} options={{ title: 'Dispute' }} />
            <Stack.Screen name="TurnkeyLine" component={TurnkeyLineScreen} options={{ title: 'Turnkey Plants & Automation' }} />
            <Stack.Screen name="BookService" component={BookServiceScreen} options={{ title: 'Book Service & AMC Desk' }} />
            <Stack.Screen name="Careers" component={CareersScreen} options={{ title: 'Manufacturing Careers' }} />
            <Stack.Screen name="Subscriptions" component={SubscriptionsScreen} options={{ title: 'Subscribe & Save' }} />
            <Stack.Screen name="LegalSafety" component={LegalSafetyScreen} options={{ title: 'Legal & Compliance' }} />
            <Stack.Screen name="RoiCalculator" component={RoiCalculatorScreen} options={{ title: 'Automation ROI & Payback' }} />
            <Stack.Screen name="BuyerBusinessProfile" component={BuyerBusinessProfileScreen} options={{ title: 'Business Profile & KYC' }} />
            <Stack.Screen name="MyRfqs" component={MyRfqsScreen} options={{ title: 'My RFQs & Quotations' }} />
            <Stack.Screen name="SellerOperations" component={SellerOperationsScreen} options={{ title: 'Seller Operations Hub' }} />
            <Stack.Screen name="SellerTasks" component={SellerTasksScreen} options={{ title: "Today's Seller Tasks" }} />
            <Stack.Screen name="AdminOps" component={AdminOpsScreen} options={{ title: 'Admin Command & Approvals' }} />
            <Stack.Screen name="BuyerAssistant" component={BuyerAssistantScreen} options={{ title: 'Smart Buyer Assistant' }} />
            <Stack.Screen name="Menu" component={MenuScreen} options={{ title: 'Explore Departments' }} />
            <Stack.Screen name="ServiceMarketplace" component={ServiceMarketplaceScreen} options={{ title: 'Commercial Services' }} />
            <Stack.Screen name="ServiceBookings" component={ServiceBookingsScreen} options={{ title: 'Service Work Orders' }} />
            <Stack.Screen name="EdgeHub" component={EdgeHubScreen} options={{ title: 'Reverse Auctions, BOM & Credit' }} />
            <Stack.Screen name="Wishlist" component={WishlistScreen} options={{ title: 'My Wishlist' }} />
            <Stack.Screen name="Compare" component={CompareScreen} options={{ title: 'Compare Products' }} />
            <Stack.Screen name="Suppliers" component={SuppliersScreen} options={{ title: 'Verified Suppliers' }} />
            <Stack.Screen name="SellerStorefront" component={SellerStorefrontScreen} options={{ title: 'Supplier Storefront' }} />
            <Stack.Screen name="TechnicianWorkOrder" component={TechnicianWorkOrderScreen} options={{ title: 'Technician Work Order' }} />
            <Stack.Screen name="ReturnsWarranty" component={ReturnsWarrantyScreen} options={{ title: 'Returns, RMA & Warranty' }} />
            <Stack.Screen name="EnterpriseProcurement" component={EnterpriseProcurementScreen} options={{ title: 'B2B Enterprise Procurement' }} />
            <Stack.Screen name="NotificationsInbox" component={NotificationsInboxScreen} options={{ title: 'Notifications Inbox' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

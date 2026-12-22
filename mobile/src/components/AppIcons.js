import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

/**
 * Universal crisp icon suite for TechnoMart mobile app,
 * arranged matching Amazon's mobile shopping app design language.
 */

export function HomeIcon({ color = '#111827', size = 22, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '500' }]}>
        {focused ? '⌂' : '⌂'}
      </Text>
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function YouIcon({ color = '#111827', size = 22, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '500' }]}>
        {focused ? '👤' : '👤'}
      </Text>
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function CartIcon({ color = '#111827', size = 22, count = 0, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 6, height: size + 6 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '500' }]}>
        🛒
      </Text>
      {count > 0 && (
        <View style={styles.cartBadge}>
          <Text style={styles.cartBadgeText}>{count > 99 ? '99+' : count}</Text>
        </View>
      )}
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function ChatIcon({ color = '#111827', size = 22, count = 0, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '500' }]}>
        💬
      </Text>
      {count > 0 && (
        <View style={styles.dotBadge}>
          <Text style={styles.dotBadgeText}>{count}</Text>
        </View>
      )}
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function MenuIcon({ color = '#111827', size = 22, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '700' }]}>
        ☰
      </Text>
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function SearchIcon({ color = '#6B7280', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🔍
    </Text>
  );
}

export function CameraIcon({ color = '#1A3FA0', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      📷
    </Text>
  );
}

export function MicIcon({ color = '#6B7280', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🎙️
    </Text>
  );
}

export function BellIcon({ color = '#FFFFFF', size = 20, count = 0 }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size }]}>
        🔔
      </Text>
      {count > 0 && (
        <View style={styles.bellBadge}>
          <Text style={styles.bellBadgeText}>{count}</Text>
        </View>
      )}
    </View>
  );
}

export function PinIcon({ color = '#111827', size = 14 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      📍
    </Text>
  );
}

export function HeartIcon({ color = '#EF4444', size = 18, filled = false }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      {filled ? '❤️' : '🤍'}
    </Text>
  );
}

export function StarIcon({ color = '#F59E0B', size = 13, filled = true }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      {filled ? '★' : '☆'}
    </Text>
  );
}

export function OrdersIcon({ color = '#1A3FA0', size = 22 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      📦
    </Text>
  );
}

export function DealsIcon({ color = '#E63946', size = 22 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🏷️
    </Text>
  );
}

export function ShieldIcon({ color = '#007065', size = 20 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🛡️
    </Text>
  );
}

export function PrimeCrownIcon({ color = '#F59E0B', size = 20 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      👑
    </Text>
  );
}

export function TruckIcon({ color = '#1A3FA0', size = 16 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🚚
    </Text>
  );
}

export function LogoutIcon({ color = '#EF4444', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🚪
    </Text>
  );
}

export function RfqIcon({ color = '#111827', size = 22, focused = false }) {
  return (
    <View style={[styles.iconContainer, { width: size + 4, height: size + 4 }]}>
      <Text style={[styles.glyph, { color, fontSize: size, fontWeight: focused ? '900' : '600' }]}>
        📋
      </Text>
      {focused && <View style={[styles.activeDot, { backgroundColor: color }]} />}
    </View>
  );
}

export function BuildingIcon({ color = '#1A3FA0', size = 20 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🏭
    </Text>
  );
}

export function AwardIcon({ color = '#F59E0B', size = 20 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🏆
    </Text>
  );
}

export function GiftIcon({ color = '#E63946', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      🎁
    </Text>
  );
}

export function CheckCircleIcon({ color = '#10B981', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      ✅
    </Text>
  );
}

export function ChevronRightIcon({ color = '#9CA3AF', size = 16 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      ›
    </Text>
  );
}

export function SparklesIcon({ color = '#8B5CF6', size = 18 }) {
  return (
    <Text style={[styles.glyph, { color, fontSize: size }]}>
      ✨
    </Text>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  glyph: {
    textAlign: 'center',
    lineHeight: 24,
  },
  activeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 2,
  },
  cartBadge: {
    position: 'absolute',
    top: -4,
    right: -8,
    backgroundColor: '#E63946',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  cartBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
    lineHeight: 12,
  },
  dotBadge: {
    position: 'absolute',
    top: -3,
    right: -5,
    backgroundColor: '#007065',
    borderRadius: 7,
    minWidth: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  dotBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#F59E0B',
    borderRadius: 7,
    minWidth: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: '#1A3FA0',
  },
  bellBadgeText: {
    color: '#111827',
    fontSize: 9,
    fontWeight: '900',
  },
});

/**
 * Mobile Brand Logo with the Dynamic Saffron/Amber Industrial Smile Arc
 */
export function BharathMartLogoMobile({ color = '#FFFFFF', size = 20, showTagline = false }) {
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ fontSize: size, fontWeight: '900', color, letterSpacing: -0.5 }}>
          Bharath<Text style={{ color: '#F97316' }}>Mart</Text>
        </Text>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981', marginLeft: 4, marginBottom: 8 }} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: -2, width: size * 5.2 }}>
        <View style={{ height: 2.5, backgroundColor: '#F97316', flex: 1, borderBottomLeftRadius: 4, borderBottomRightRadius: 2 }} />
        <Text style={{ color: '#F97316', fontSize: 9, fontWeight: '900', marginLeft: -2, marginTop: -3 }}>▶</Text>
      </View>
      {showTagline && (
        <Text style={{ fontSize: 8.5, fontWeight: '700', color: '#CBD5E1', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 2 }}>
          India Manufactures • Bharat Connects
        </Text>
      )}
    </View>
  );
}

export const TechnoMartLogoMobile = BharathMartLogoMobile;




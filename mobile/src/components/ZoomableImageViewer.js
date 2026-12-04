import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Dimensions,
  Animated,
  PanResponder,
  ScrollView,
  StatusBar,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export default function ZoomableImageViewer({
  visible,
  images = [],
  initialIndex = 0,
  onClose,
  productName = '',
}) {
  const insets = useSafeAreaInsets();
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [scaleValue, setScaleValue] = useState(1);

  // Animated values for transform
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const panAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  // Refs for tracking gestures
  const currentScaleRef = useRef(1);
  const currentPanRef = useRef({ x: 0, y: 0 });
  const initialDistanceRef = useRef(null);
  const initialScaleRef = useRef(1);
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (visible) {
      setCurrentIndex(initialIndex);
      resetZoom(false);
    }
  }, [visible, initialIndex]);

  function resetZoom(animated = true) {
    currentScaleRef.current = 1;
    currentPanRef.current = { x: 0, y: 0 };
    setScaleValue(1);
    if (animated) {
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 7,
          tension: 40,
          useNativeDriver: true,
        }),
        Animated.spring(panAnim, {
          toValue: { x: 0, y: 0 },
          friction: 7,
          tension: 40,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      scaleAnim.setValue(1);
      panAnim.setValue({ x: 0, y: 0 });
    }
  }

  function zoomTo(targetScale) {
    const clamped = Math.min(Math.max(targetScale, 1), 4);
    currentScaleRef.current = clamped;
    setScaleValue(clamped);
    if (clamped === 1) {
      currentPanRef.current = { x: 0, y: 0 };
    }
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: clamped,
        friction: 7,
        tension: 40,
        useNativeDriver: true,
      }),
      clamped === 1
        ? Animated.spring(panAnim, {
            toValue: { x: 0, y: 0 },
            friction: 7,
            tension: 40,
            useNativeDriver: true,
          })
        : Animated.timing(panAnim, {
            toValue: currentPanRef.current,
            duration: 0,
            useNativeDriver: true,
          }),
    ]).start();
  }

  function handleDoubleTap() {
    if (currentScaleRef.current > 1.2) {
      resetZoom(true);
    } else {
      zoomTo(2.5);
    }
  }

  function handleNext() {
    if (currentIndex < images.length - 1) {
      setCurrentIndex(currentIndex + 1);
      resetZoom(false);
    }
  }

  function handlePrev() {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
      resetZoom(false);
    }
  }

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (evt, gestureState) => {
        return (
          evt.nativeEvent.touches.length === 2 ||
          currentScaleRef.current > 1 ||
          Math.abs(gestureState.dx) > 10
        );
      },
      onPanResponderGrant: (evt) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length === 2) {
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          initialDistanceRef.current = Math.hypot(dx, dy);
          initialScaleRef.current = currentScaleRef.current;
        } else if (touches.length === 1) {
          // Check for double tap
          const now = Date.now();
          if (now - lastTapRef.current < 300) {
            handleDoubleTap();
            lastTapRef.current = 0;
            return;
          }
          lastTapRef.current = now;
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length === 2 && initialDistanceRef.current) {
          // Pinch to zoom
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          const distance = Math.hypot(dx, dy);
          const ratio = distance / initialDistanceRef.current;
          const newScale = Math.min(Math.max(initialScaleRef.current * ratio, 0.8), 4.5);

          currentScaleRef.current = newScale;
          setScaleValue(newScale);
          scaleAnim.setValue(newScale);
        } else if (touches.length === 1 && currentScaleRef.current > 1) {
          // Drag / Pan when zoomed in
          const maxPanX = (SCREEN_WIDTH * (currentScaleRef.current - 1)) / 1.8;
          const maxPanY = (SCREEN_HEIGHT * 0.65 * (currentScaleRef.current - 1)) / 1.8;

          const newX = Math.min(
            Math.max(currentPanRef.current.x + gestureState.dx, -maxPanX),
            maxPanX
          );
          const newY = Math.min(
            Math.max(currentPanRef.current.y + gestureState.dy, -maxPanY),
            maxPanY
          );

          panAnim.setValue({ x: newX, y: newY });
        }
      },
      onPanResponderRelease: (evt, gestureState) => {
        initialDistanceRef.current = null;

        // Snap scale back if below 1x or above 4x
        if (currentScaleRef.current < 1) {
          resetZoom(true);
        } else if (currentScaleRef.current > 4) {
          zoomTo(4);
        } else if (currentScaleRef.current > 1) {
          // Commit current pan offset
          const maxPanX = (SCREEN_WIDTH * (currentScaleRef.current - 1)) / 1.8;
          const maxPanY = (SCREEN_HEIGHT * 0.65 * (currentScaleRef.current - 1)) / 1.8;

          currentPanRef.current = {
            x: Math.min(Math.max(currentPanRef.current.x + gestureState.dx, -maxPanX), maxPanX),
            y: Math.min(Math.max(currentPanRef.current.y + gestureState.dy, -maxPanY), maxPanY),
          };
        } else {
          // If at 1x, check horizontal swipe gesture to change images
          if (gestureState.dx < -60) {
            handleNext();
          } else if (gestureState.dx > 60) {
            handlePrev();
          }
        }
      },
    })
  ).current;

  if (!visible || !images || images.length === 0) return null;

  const currentUri = images[currentIndex] || images[0];

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose}>
      <StatusBar barStyle="light-content" backgroundColor="#0B0F19" />
      <View style={styles.modalRoot}>
        {/* Top Header Bar */}
        <View style={[styles.headerBar, { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0, 16) }]}>
          <TouchableOpacity style={styles.closeBtn} onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={styles.closeBtnText}>✕ Close</Text>
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            <Text style={styles.counterText}>
              {currentIndex + 1} of {images.length}
            </Text>
            {productName ? (
              <Text style={styles.productNameHeader} numberOfLines={1}>
                {productName}
              </Text>
            ) : null}
          </View>

          <View style={styles.scaleBadge}>
            <Text style={styles.scaleBadgeText}>{scaleValue.toFixed(1)}x</Text>
          </View>
        </View>

        {/* Instructions banner */}
        <View style={styles.hintBar}>
          <Text style={styles.hintText}>
            💡 Pinch with two fingers or double-tap to zoom in/out
          </Text>
        </View>

        {/* Center Zoomable Image View */}
        <View style={styles.viewerStage}>
          <Animated.View
            style={[
              styles.imageContainer,
              {
                transform: [
                  { scale: scaleAnim },
                  { translateX: panAnim.x },
                  { translateY: panAnim.y },
                ],
              },
            ]}
            {...panResponder.panHandlers}
          >
            <Image
              source={{ uri: currentUri }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          </Animated.View>

          {/* Previous / Next Arrow Overlays (visible when at 1x) */}
          {scaleValue <= 1.05 && images.length > 1 && (
            <>
              {currentIndex > 0 && (
                <TouchableOpacity style={[styles.navArrow, styles.navArrowLeft]} onPress={handlePrev}>
                  <Text style={styles.navArrowText}>‹</Text>
                </TouchableOpacity>
              )}
              {currentIndex < images.length - 1 && (
                <TouchableOpacity style={[styles.navArrow, styles.navArrowRight]} onPress={handleNext}>
                  <Text style={styles.navArrowText}>›</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>

        {/* Floating Quick Zoom Buttons */}
        <View style={[styles.controlsRow, images.length <= 1 && { paddingBottom: Math.max(insets.bottom + 12, 16) }]}>
          <TouchableOpacity
            style={styles.controlPill}
            onPress={() => zoomTo(Math.max(scaleValue - 0.5, 1))}
          >
            <Text style={styles.controlPillText}>－ Zoom Out</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.controlPill, styles.controlPillPrimary]}
            onPress={() => (scaleValue > 1 ? resetZoom(true) : zoomTo(2.5))}
          >
            <Text style={[styles.controlPillText, styles.controlPillTextPrimary]}>
              {scaleValue > 1 ? '↺ Reset (1.0x)' : '🔍 Zoom (2.5x)'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.controlPill}
            onPress={() => zoomTo(Math.min(scaleValue + 0.5, 4))}
          >
            <Text style={styles.controlPillText}>＋ Zoom In</Text>
          </TouchableOpacity>
        </View>

        {/* Bottom Thumbnail Strip (if multiple images) */}
        {images.length > 1 && (
          <View style={[styles.bottomThumbnailsContainer, { paddingBottom: Math.max(insets.bottom + 6, 12) }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbnailScroll}>
              {images.map((imgUri, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => {
                    setCurrentIndex(idx);
                    resetZoom(true);
                  }}
                  style={[
                    styles.thumbWrap,
                    currentIndex === idx && styles.thumbWrapActive,
                  ]}
                >
                  <Image source={{ uri: imgUri }} style={styles.thumbImage} resizeMode="cover" />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: '#0B0F19',
    justifyContent: 'space-between',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 48 : 16,
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#111827',
    borderBottomWidth: 1,
    borderBottomColor: '#1F2937',
  },
  closeBtn: {
    backgroundColor: '#374151',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 12,
  },
  counterText: {
    color: '#F3F4F6',
    fontWeight: '700',
    fontSize: 14,
  },
  productNameHeader: {
    color: '#9CA3AF',
    fontSize: 11,
    marginTop: 2,
    maxWidth: SCREEN_WIDTH * 0.45,
  },
  scaleBadge: {
    backgroundColor: '#1A3FA0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  scaleBadgeText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  hintBar: {
    backgroundColor: '#1F2937',
    paddingVertical: 6,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  hintText: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '500',
  },
  viewerStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  imageContainer: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT * 0.62,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullImage: {
    width: SCREEN_WIDTH * 0.95,
    height: SCREEN_HEIGHT * 0.58,
  },
  navArrow: {
    position: 'absolute',
    top: '46%',
    backgroundColor: 'rgba(31, 41, 55, 0.75)',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  navArrowLeft: {
    left: 14,
  },
  navArrowRight: {
    right: 14,
  },
  navArrowText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '300',
    lineHeight: 32,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 12,
    backgroundColor: 'rgba(17, 24, 39, 0.85)',
  },
  controlPill: {
    backgroundColor: '#1F2937',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#374151',
  },
  controlPillPrimary: {
    backgroundColor: '#1A3FA0',
    borderColor: '#2563EB',
  },
  controlPillText: {
    color: '#E5E7EB',
    fontSize: 12,
    fontWeight: '600',
  },
  controlPillTextPrimary: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  bottomThumbnailsContainer: {
    paddingVertical: 10,
    backgroundColor: '#111827',
    borderTopWidth: 1,
    borderTopColor: '#1F2937',
  },
  thumbnailScroll: {
    paddingHorizontal: 16,
    gap: 10,
  },
  thumbWrap: {
    width: 54,
    height: 54,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
    backgroundColor: '#1F2937',
  },
  thumbWrapActive: {
    borderColor: '#E63946',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
});


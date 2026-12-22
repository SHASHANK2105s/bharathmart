// Mobile parity for the web's photo/video review UI (Phase 11 —
// gap-analysis item #14). Reuses the exact same backend endpoints as
// frontend/src/components/ProductReviews.tsx (/reviews/product/:id,
// POST /reviews, POST /uploads/review-media) — see that file for the
// feature this ports.
//
// One deliberate simplification versus the web version: video playback.
// This app has no video-playback library (expo-av/expo-video) as a
// dependency yet, so an attached/uploaded video is shown as a thumbnail
// that opens in the device's own browser/player via Linking.openURL()
// rather than an in-app inline player — honest about the gap rather than
// pulling in a new native dependency I can't verify actually works in
// this environment (no device/EAS build available here — see Phase 1's
// own push-notification file for the same "not verified on a real
// device" caveat).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator, Alert, Linking, Modal } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../api/client';
import { resolveMediaUrl } from '../utils/productImage';
import { useAuth } from '../context/AuthContext';
import CriteriaStarRating, {
  PRODUCT_RATING_CRITERIA,
  computeCriteriaAverage,
  hasAllCriteriaRated,
} from './CriteriaStarRating';

const STAR = '★';
const MAX_MEDIA = 5;

function Stars({ value, size = 16, onPress }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {[1, 2, 3, 4, 5].map((s) => {
        const filled = s <= value;
        const Wrapper = onPress ? TouchableOpacity : View;
        return (
          <Wrapper key={s} onPress={onPress ? () => onPress(s) : undefined}>
            <Text style={{ fontSize: size, color: filled ? '#F4A100' : '#D1D5DB', marginRight: 2 }}>{STAR}</Text>
          </Wrapper>
        );
      })}
    </View>
  );
}

export default function ProductReviews({ productId, sellerId }) {
  const { user, token } = useAuth();
  const [reviews, setReviews] = useState([]);
  const [average, setAverage] = useState(0);
  const [count, setCount] = useState(0);
  const [criteriaAverages, setCriteriaAverages] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [criteriaValues, setCriteriaValues] = useState({});
  const [ratingValidationError, setRatingValidationError] = useState(null);
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [comment, setComment] = useState('');
  const [media, setMedia] = useState([]); // [{ url, kind }]
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lightbox, setLightbox] = useState(null); // { url, kind }

  const load = useCallback(() => {
    api
      .getProductReviews(productId)
      .then((data) => {
        setReviews(data.reviews || []);
        setAverage(data.average || 0);
        setCount(data.count || 0);
        setCriteriaAverages(data.criteriaAverages || null);
      })
      .catch(() => undefined);
  }, [productId]);

  useEffect(() => {
    load();
  }, [load]);

  async function pickMedia() {
    if (media.length >= MAX_MEDIA) {
      Alert.alert('Limit reached', `You can attach up to ${MAX_MEDIA} photos/videos to a review.`);
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Photo library permission is required to attach media.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.All, quality: 0.8 });
    if (result.canceled || !result.assets?.length) return;

    const asset = result.assets[0];
    setUploading(true);
    try {
      const uploaded = await api.uploadReviewMedia(token, {
        uri: asset.uri,
        name: asset.fileName || (asset.type === 'video' ? 'video.mp4' : 'photo.jpg'),
        mimeType: asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      });
      setMedia((m) => [...m, uploaded]);
    } catch (err) {
      Alert.alert('Upload failed', err.message);
    } finally {
      setUploading(false);
    }
  }

  function removeMedia(index) {
    setMedia((m) => m.filter((_, i) => i !== index));
  }

  async function submitReview() {
    if (!hasAllCriteriaRated(criteriaValues, PRODUCT_RATING_CRITERIA)) {
      setHighlightMissing(true);
      setRatingValidationError('Please rate all 5 criteria before posting your review.');
      return;
    }
    setHighlightMissing(false);
    setRatingValidationError(null);
    const overall = Math.max(1, Math.min(5, Math.round(computeCriteriaAverage(criteriaValues, PRODUCT_RATING_CRITERIA))));
    setSubmitting(true);
    try {
      await api.submitReview(token, {
        sellerId,
        productId,
        rating: overall,
        criteriaRatings: criteriaValues,
        comment: comment.trim() || undefined,
        images: media.filter((m) => m.kind === 'image').map((m) => m.url),
        videos: media.filter((m) => m.kind === 'video').map((m) => m.url),
      });
      setComment('');
      setCriteriaValues({});
      setMedia([]);
      setShowForm(false);
      load();
    } catch (err) {
      Alert.alert('Couldn\u2019t post review', err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Ratings & Reviews</Text>

      <View style={styles.summaryRow}>
        <View style={styles.summaryBox}>
          <Text style={styles.averageText}>{average.toFixed(1)}</Text>
          <Stars value={Math.round(average)} />
          <Text style={styles.countText}>
            {count} review{count === 1 ? '' : 's'}
          </Text>
        </View>
      </View>

      {criteriaAverages && Object.keys(criteriaAverages).length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {PRODUCT_RATING_CRITERIA.map((c) => {
            const val = criteriaAverages[c.key];
            if (typeof val !== 'number') return null;
            return (
              <View
                key={c.key}
                style={{
                  backgroundColor: '#FFFBEB',
                  borderColor: '#FDE68A',
                  borderWidth: 1,
                  borderRadius: 8,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
                  {c.label}: {val.toFixed(1)}★
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {user?.role === 'BUYER' && !showForm && (
        <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowForm(true)}>
          <Text style={styles.secondaryButtonText}>Write a review</Text>
        </TouchableOpacity>
      )}

      {showForm && (
        <View style={styles.formCard}>
          <CriteriaStarRating
            criteria={PRODUCT_RATING_CRITERIA}
            values={criteriaValues}
            onChange={(next) => {
              setCriteriaValues(next);
              if (hasAllCriteriaRated(next, PRODUCT_RATING_CRITERIA)) {
                setRatingValidationError(null);
                setHighlightMissing(false);
              }
            }}
            validationError={ratingValidationError}
            highlightMissing={highlightMissing}
            title="Rate Across 5 Criteria"
          />
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Share your experience with this product..."
            placeholderTextColor="#9CA3AF"
            style={styles.textArea}
            multiline
            numberOfLines={4}
          />

          <TouchableOpacity style={styles.secondaryButton} onPress={pickMedia} disabled={uploading}>
            <Text style={styles.secondaryButtonText}>{uploading ? 'Uploading\u2026' : 'Add photo / video'}</Text>
          </TouchableOpacity>

          {media.length > 0 && (
            <View style={styles.mediaRow}>
              {media.map((m, i) => (
                <View key={m.url} style={styles.mediaThumbWrap}>
                  {m.kind === 'video' ? (
                    <View style={[styles.mediaThumb, styles.videoThumb]}>
                      <Text style={styles.videoThumbText}>\u25B6</Text>
                    </View>
                  ) : (
                    <Image source={{ uri: m.url }} style={styles.mediaThumb} />
                  )}
                  <TouchableOpacity style={styles.removeMediaBtn} onPress={() => removeMedia(i)}>
                    <Text style={styles.removeMediaText}>\u00D7</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          <View style={styles.formActions}>
            <TouchableOpacity style={styles.primaryButton} onPress={submitReview} disabled={submitting || uploading}>
              <Text style={styles.primaryButtonText}>{submitting ? 'Posting\u2026' : 'Post review'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowForm(false)}>
              <Text style={styles.secondaryButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {reviews.length === 0 ? (
        <Text style={styles.emptyText}>No reviews yet for this product.</Text>
      ) : (
        reviews.map((r) => (
          <View key={r.id} style={styles.reviewCard}>
            <View style={styles.reviewHeaderRow}>
              <Text style={styles.reviewerName}>{r.buyer?.name ?? 'Buyer'}</Text>
              {r.verifiedPurchase && (
                <View style={styles.verifiedBadge}>
                  <Text style={styles.verifiedBadgeText}>\u2713 Verified Purchase</Text>
                </View>
              )}
            </View>
            <Stars value={r.rating} size={13} />
            {r.criteriaRatings && typeof r.criteriaRatings === 'object' && Object.keys(r.criteriaRatings).length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {PRODUCT_RATING_CRITERIA.map((c) =>
                  r.criteriaRatings[c.key] != null ? (
                    <Text key={c.key} style={{ fontSize: 11, color: '#64748B' }}>
                      {c.label}: {r.criteriaRatings[c.key]}★
                    </Text>
                  ) : null
                )}
              </View>
            )}
            {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}

            {(r.images?.length > 0 || r.videos?.length > 0) && (
              <View style={styles.mediaRow}>
                {r.images?.map((url) => {
                  const mediaUri = resolveMediaUrl(url) || url;
                  return (
                    <TouchableOpacity key={url} onPress={() => setLightbox({ url: mediaUri, kind: 'image' })}>
                      <Image source={{ uri: mediaUri }} style={styles.mediaThumb} />
                    </TouchableOpacity>
                  );
                })}
                {r.videos?.map((url) => {
                  const videoUri = resolveMediaUrl(url) || url;
                  return (
                    <TouchableOpacity
                      key={url}
                      style={[styles.mediaThumb, styles.videoThumb]}
                      onPress={() => Linking.openURL(videoUri)}
                    >
                      <Text style={styles.videoThumbText}>\u25B6</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {r.sellerReply ? (
              <View style={styles.sellerReplyBox}>
                <Text style={styles.sellerReplyLabel}>Seller response: </Text>
                <Text style={styles.sellerReplyText}>{r.sellerReply}</Text>
              </View>
            ) : null}
          </View>
        ))
      )}

      {/* Image lightbox only — a video lightbox would need expo-av; videos
          open externally instead (see this file's header comment). */}
      <Modal visible={!!lightbox} transparent animationType="fade" onRequestClose={() => setLightbox(null)}>
        <TouchableOpacity style={styles.lightboxBackdrop} activeOpacity={1} onPress={() => setLightbox(null)}>
          {lightbox && <Image source={{ uri: lightbox.url }} style={styles.lightboxImage} resizeMode="contain" />}
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#fff', marginTop: 8 },
  heading: { fontSize: 18, fontWeight: '800', color: '#1F2430', marginBottom: 12 },
  summaryRow: { flexDirection: 'row', marginBottom: 12 },
  summaryBox: { backgroundColor: '#F7F8FA', borderRadius: 12, padding: 16, alignItems: 'center', flex: 1 },
  averageText: { fontSize: 32, fontWeight: '800', color: '#1F2430' },
  countText: { fontSize: 12, color: '#6B7280', marginTop: 4 },
  secondaryButton: { borderColor: '#6C3EC9', borderWidth: 1.5, borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginBottom: 8 },
  secondaryButtonText: { color: '#6C3EC9', fontWeight: '700', fontSize: 13 },
  primaryButton: { flex: 1, backgroundColor: '#1A3FA0', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  primaryButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  formCard: { backgroundColor: '#F7F8FA', borderRadius: 12, padding: 14, marginBottom: 14 },
  textArea: { backgroundColor: '#fff', borderRadius: 10, padding: 10, marginVertical: 10, minHeight: 80, textAlignVertical: 'top', color: '#1F2430' },
  formActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  mediaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  mediaThumbWrap: { position: 'relative' },
  mediaThumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: '#E5E7EB' },
  videoThumb: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#111827CC' },
  videoThumbText: { color: '#fff', fontSize: 18 },
  removeMediaBtn: { position: 'absolute', top: -4, right: -4, backgroundColor: '#00000099', borderRadius: 10, width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  removeMediaText: { color: '#fff', fontSize: 12, lineHeight: 14 },
  emptyText: { color: '#9CA3AF', fontSize: 13 },
  reviewCard: { borderTopWidth: 1, borderTopColor: '#EEF0F3', paddingVertical: 12 },
  reviewHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  reviewerName: { fontWeight: '700', fontSize: 13, color: '#1F2430' },
  verifiedBadge: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', borderWidth: 1, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  verifiedBadgeText: { color: '#047857', fontSize: 10, fontWeight: '700' },
  reviewComment: { color: '#1F2430', fontSize: 13, marginTop: 4, lineHeight: 18 },
  sellerReplyBox: { borderLeftWidth: 2, borderLeftColor: '#1A3FA050', paddingLeft: 10, marginTop: 8 },
  sellerReplyLabel: { color: '#1A3FA0', fontWeight: '700', fontSize: 12 },
  sellerReplyText: { color: '#6B7280', fontSize: 12 },
  lightboxBackdrop: { flex: 1, backgroundColor: '#000000DD', alignItems: 'center', justifyContent: 'center' },
  lightboxImage: { width: '92%', height: '80%' },
});


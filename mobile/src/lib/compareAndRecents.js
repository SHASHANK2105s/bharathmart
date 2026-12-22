import AsyncStorage from '@react-native-async-storage/async-storage';

const COMPARE_KEY = 'bharathmart_mobile_compare_ids';
const RECENTS_KEY = 'bharathmart_mobile_recently_viewed';

export async function getCompareIds() {
  try {
    const raw = await AsyncStorage.getItem(COMPARE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function toggleCompareProduct(product) {
  try {
    const list = await getCompareIds();
    const exists = list.some((p) => p.id === product.id);
    const next = exists
      ? list.filter((p) => p.id !== product.id)
      : [
          {
            id: product.id,
            name: product.name,
            priceFixed: product.priceFixed,
            priceMin: product.priceMin,
            gstRatePercent: product.gstRatePercent ?? 18,
            moq: product.moq ?? 1,
            image: product.images?.[0] || null,
            companyName: product.seller?.companyName || 'Verified Seller',
            rating: product.rating || product.seller?.rating || null,
            specs: product.specs || {},
          },
          ...list,
        ].slice(0, 4);
    await AsyncStorage.setItem(COMPARE_KEY, JSON.stringify(next));
    return { items: next, added: !exists };
  } catch {
    return { items: [], added: false };
  }
}

export async function removeCompareId(id) {
  try {
    const list = await getCompareIds();
    const next = list.filter((p) => p.id !== id);
    await AsyncStorage.setItem(COMPARE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export async function getRecentlyViewed() {
  try {
    const raw = await AsyncStorage.getItem(RECENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function recordRecentlyViewed(product) {
  if (!product?.id) return;
  try {
    const list = await getRecentlyViewed();
    const entry = {
      id: product.id,
      name: product.name,
      priceFixed: product.priceFixed,
      priceMin: product.priceMin,
      gstRatePercent: product.gstRatePercent ?? 18,
      images: product.images || [],
      seller: product.seller ? { companyName: product.seller.companyName, verificationStatus: product.seller.verificationStatus, rating: product.seller.rating } : null,
      moq: product.moq || 1,
    };
    const next = [entry, ...list.filter((p) => p.id !== product.id)].slice(0, 10);
    await AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // non-blocking
  }
}

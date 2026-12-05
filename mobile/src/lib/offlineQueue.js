function getDefaultStorage() {
  try {
    // Lazy-load React Native AsyncStorage so Node/Vitest tests can pass a mock storage without Metro
    // eslint-disable-next-line global-require
    return require('@react-native-async-storage/async-storage').default;
  } catch {
    return null;
  }
}

const QUEUE_STORAGE_KEY = '@bharathmart_offline_queue_v1';

/**
 * Pure in-memory/AsyncStorage offline mutation queue with deduplication and
 * idempotency keys so offline taps synchronize safely without duplicates.
 */
export function buildQueuedAction({ path, method = 'POST', body = {}, dedupKey, label }) {
  const idempotencyKey = `mq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id: idempotencyKey,
    path,
    method,
    body: { ...body, idempotencyKey },
    dedupKey: dedupKey || `${method}:${path}:${JSON.stringify(body)}`,
    label: label || `${method} ${path}`,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
}

export function deduplicateQueueItems(existingQueue, incomingAction) {
  const alreadyExists = existingQueue.some((item) => item.dedupKey === incomingAction.dedupKey);
  if (alreadyExists) {
    return { queue: existingQueue, deduplicated: true };
  }
  return { queue: [...existingQueue, incomingAction], deduplicated: false };
}

export async function getOfflineQueue(storage = getDefaultStorage()) {
  if (!storage) return [];
  try {
    const raw = await storage.getItem(QUEUE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function enqueueOfflineAction(actionInput, storage = getDefaultStorage()) {
  const action = buildQueuedAction(actionInput);
  const current = await getOfflineQueue(storage);
  const { queue, deduplicated } = deduplicateQueueItems(current, action);
  if (!deduplicated && storage) {
    await storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
  }
  return { action, deduplicated, queueLength: queue.length };
}

export async function flushOfflineQueue(requester, token, storage = getDefaultStorage()) {
  const queue = await getOfflineQueue(storage);
  if (queue.length === 0) return { synced: 0, remaining: 0, errors: [] };

  const remaining = [];
  const errors = [];
  let synced = 0;
  let abortedOffline = false;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (abortedOffline) {
      remaining.push(item);
      continue;
    }

    try {
      await requester(item.path, {
        method: item.method,
        token,
        body: item.body,
        headers: { 'X-Idempotency-Key': item.id },
      });
      synced += 1;
    } catch (err) {
      if (err?.isOffline) {
        abortedOffline = true;
        remaining.push(item);
      } else {
        // Non-offline 4xx/5xx error: increment attempts, drop after 3 permanent failures
        const nextAttempts = (item.attempts || 0) + 1;
        errors.push({ id: item.id, label: item.label, error: err?.message || 'Sync error' });
        if (nextAttempts < 3) {
          remaining.push({ ...item, attempts: nextAttempts });
        }
      }
    }
  }

  if (storage) {
    await storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(remaining));
  }
  return { synced, remaining: remaining.length, errors };
}

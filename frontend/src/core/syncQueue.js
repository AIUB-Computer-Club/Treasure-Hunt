/**
 * Offline Outbox & Background Sync Manager
 * Safely buffers scan records locally in IndexedDB/localStorage and automatically flushes
 * them to the central backend whenever internet connectivity is restored.
 */

const STORAGE_KEY = "jarvis_sync_queue_v1";

/**
 * Loads pending scans from storage
 */
export function loadQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Saves queue to storage
 */
export function saveQueue(queue) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.error("Failed to save sync queue:", err);
  }
}

/**
 * Enqueues a new scan record into the offline outbox
 */
export function enqueueScan(scanRecord) {
  const queue = loadQueue();
  // Prevent duplicate queuing of same record id
  if (!queue.some(item => item.id === scanRecord.id)) {
    queue.push({ ...scanRecord, queuedAt: Date.now(), synced: false });
    saveQueue(queue);
  }
  return queue;
}

/**
 * Marks specified scan IDs as successfully synced
 */
export function markSynced(syncedIds = []) {
  if (!syncedIds.length) return loadQueue();
  const queue = loadQueue();
  const updated = queue.map(item =>
    syncedIds.includes(item.id) ? { ...item, synced: true, syncedAt: Date.now() } : item
  );
  saveQueue(updated);
  return updated;
}

/**
 * Clears synced records older than retention period (default 24h)
 */
export function pruneSyncedRecords(maxAgeMs = 24 * 60 * 60 * 1000) {
  const queue = loadQueue();
  const now = Date.now();
  const pruned = queue.filter(item => !item.synced || (now - (item.syncedAt || 0) < maxAgeMs));
  saveQueue(pruned);
  return pruned;
}

/**
 * Flushes pending unsynced records to the backend endpoint
 */
export async function flushQueue(endpoint = "/api/sync.php", customFetch = null) {
  const fetchFn = customFetch || window.fetch;
  const queue = loadQueue();
  const pending = queue.filter(item => !item.synced);

  if (pending.length === 0) {
    return { success: true, count: 0, message: "Queue is clean." };
  }

  try {
    const response = await fetchFn(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batch: pending }),
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const data = await response.json();
    if (data.ok && Array.isArray(data.syncedIds)) {
      markSynced(data.syncedIds);
      return { success: true, count: data.syncedIds.length, message: "Successfully synced with server." };
    } else {
      throw new Error(data.message || "Invalid sync response from server.");
    }
  } catch (error) {
    return {
      success: false,
      count: 0,
      error: error.message,
      message: "Offline or server unreachable. Scans are preserved locally.",
    };
  }
}

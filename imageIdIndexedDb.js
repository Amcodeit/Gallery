/**
 * imageIdIndexedDb.js
 * IndexedDB wrapper for persisting image metadata and thumbnail blobs.
 * Database: GalleryDB | Object store: images (keyPath: "id")
 */

const DB_NAME = 'GalleryDB';
const DB_VERSION = 1;
const STORE_NAME = 'images';

let dbPromise = null;

/**
 * Opens (or creates/upgrades) the GalleryDB database.
 * Returns a Promise<IDBDatabase>.
 */
export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

/**
 * Store image metadata (and optionally a thumbnail blob) in IndexedDB.
 */
export async function storeImageMeta(id, meta) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({ id, ...meta });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Store a thumbnail Blob alongside the image metadata entry.
 */
export async function storeImageBlob(id, blob) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result || { id };
      existing.thumbnailBlob = blob;
      existing.cachedAt = Date.now();
      store.put(existing);
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Retrieve the thumbnail Blob for a given image id.
 */
export async function getImageBlob(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const result = req.result;
      resolve(result?.thumbnailBlob ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Retrieve all stored image metadata entries.
 */
export async function getAllImageMeta() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * previewImageCache.js
 * In-memory cache for full-size preview images loaded in the modal.
 * Stores blob URLs keyed by the original download URL.
 */

const cache = new Map(); // Map<downloadUrl, objectURL>

export const previewImageCache = {
  has(url) {
    return cache.has(url);
  },

  get(url) {
    return cache.get(url);
  },

  set(url, objectURL) {
    cache.set(url, objectURL);
  },
};

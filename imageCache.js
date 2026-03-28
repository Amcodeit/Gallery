/**
 * imageCache.js
 * In-memory cache for already-decoded thumbnail blob URLs.
 * Prevents re-fetching when scrolling back up through the virtualized grid.
 */

const cache = new Map(); // Map<imageId, objectURL>

export const imageCache = {
  /**
   * Check if a thumbnail is already cached in memory.
   */
  has(id) {
    return cache.has(id);
  },

  /**
   * Get the cached blob URL for a thumbnail.
   */
  get(id) {
    return cache.get(id);
  },

  /**
   * Cache a blob URL for a thumbnail.
   */
  set(id, objectURL) {
    cache.set(id, objectURL);
  },

  /**
   * Number of cached items.
   */
  get size() {
    return cache.size;
  },
};

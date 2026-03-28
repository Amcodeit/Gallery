# What Improved and Why — IndexedDB + In-Memory Caching

## Before
Every page load fetched all 100 image metadata records from the Picsum API, and every thumbnail was requested fresh from the CDN. Scrolling back up through the virtualized grid would trigger re-renders that had no local copy of previously decoded images, causing visible shimmer placeholders and redundant network round-trips. The Network tab showed ~100+ image requests on every visit, regardless of whether the user had seen those images seconds ago.

## After
A two-tier caching strategy was added:

1. **IndexedDB (persistent):** On first load, image metadata and thumbnail blobs are stored in a `GalleryDB` database. On subsequent visits, the gallery renders instantly from IndexedDB before the API call completes — a stale-while-revalidate approach. The Network tab on a second visit shows zero thumbnail requests for cached images.

2. **In-memory Map (session):** Once a thumbnail is decoded, its blob URL is held in a `Map`. When scrolling back up, images appear instantly with no flicker — no network fetch, no IndexedDB read, just a direct blob URL swap.

**Why IndexedDB, not localStorage?** localStorage is limited to ~5 MB of string data. Thumbnail blobs for 100 images easily exceed this. IndexedDB stores structured data including binary Blobs with virtually no size limit, making it the correct choice for image caching.

**Result:** Second-visit load time drops dramatically (cached metadata + blobs), scroll-back rendering is instantaneous, and the visual "⚡ Cached" badge confirms data origin at a glance.

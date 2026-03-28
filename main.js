import './style.css';
import { openDB, storeImageMeta, getAllImageMeta, storeImageBlob, getImageBlob } from './imageIdIndexedDb.js';
import { imageCache } from './imageCache.js';
import { previewImageCache } from './previewImageCache.js';

const state = {
  images: [],
  selectedIds: new Set(),
  containerWidth: 0,
  scrollTop: 0,
  itemWidth: 250, 
  itemHeight: 250,
  cols: 1,
  rows: 0,
  buffer: 2, // render 2 rows above and below visible area
  fromCache: false, // true when images were loaded from IndexedDB
};

const DOMElements = {
  container: document.getElementById('gallery-container'),
  scroller: document.getElementById('gallery-scroller'),
  selectAllBtn: document.getElementById('select-all-checkbox'),
  tray: document.getElementById('selection-tray'),
  selectionCount: document.getElementById('selection-count'),
  downloadBtn: document.getElementById('download-selected-btn'),
  modal: document.getElementById('preview-modal'),
  previewImage: document.getElementById('preview-image'),
  cacheBadge: document.getElementById('cache-badge'),
};

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

async function init() {
  // Initialize IndexedDB early
  await openDB();

  DOMElements.container.addEventListener('scroll', onScroll);
  window.addEventListener('resize', onResize);
  
  DOMElements.selectAllBtn.addEventListener('change', toggleSelectAll);
  DOMElements.downloadBtn.addEventListener('click', downloadSelected);
  DOMElements.modal.addEventListener('click', (e) => {
    if (e.target === DOMElements.modal) DOMElements.modal.classList.add('hidden');
  });

  worker.addEventListener('message', handleWorkerMessage);

  await fetchImages();
  onResize(); 
}

/**
 * Fetch images — tries IndexedDB first, then network.
 * Implements a stale-while-revalidate pattern.
 */
async function fetchImages() {
  try {
    // 1. Try loading from IndexedDB cache first
    const cachedImages = await getAllImageMeta();

    if (cachedImages && cachedImages.length > 0) {
      // Use cached data immediately (strip thumbnailBlob from state data)
      state.images = cachedImages.map(({ thumbnailBlob, cachedAt, ...meta }) => meta);
      state.fromCache = true;
      showCacheBadge(true);
      console.log(`[Cache] Loaded ${cachedImages.length} images from IndexedDB`);

      // Trigger initial render with cached data
      onResize();
    }

    // 2. Always fetch from network in background to stay fresh
    const res = await fetch('https://picsum.photos/v2/list?page=1&limit=100');
    const data = await res.json();

    // Update state with fresh data
    state.images = data;
    onResize();

    // 3. Store fresh metadata to IndexedDB (fire-and-forget)
    for (const img of data) {
      storeImageMeta(img.id, {
        author: img.author,
        width: img.width,
        height: img.height,
        url: img.url,
        download_url: img.download_url,
      }).catch(() => {}); // silent fail
    }

    // If this is a first visit (no cache), hide badge
    if (!state.fromCache) {
      showCacheBadge(false);
    }

  } catch (error) {
    console.error('Error fetching images:', error);
    // If network fails but we have cache, that's fine — we already rendered
    if (state.images.length === 0) {
      console.warn('[Cache] No cached data and network failed.');
    }
  }
}

/**
 * Show or hide the cache badge in the header.
 */
function showCacheBadge(show) {
  if (DOMElements.cacheBadge) {
    DOMElements.cacheBadge.classList.toggle('hidden', !show);
  }
}

function onResize() {
  state.containerWidth = DOMElements.container.clientWidth;
  
  if (state.containerWidth >= 1200) state.cols = 5;
  else if (state.containerWidth >= 900) state.cols = 4;
  else if (state.containerWidth >= 600) state.cols = 3;
  else state.cols = 2; // For mobile

  state.itemWidth = Math.floor(state.containerWidth / state.cols);
  state.itemHeight = state.itemWidth; 
  
  state.rows = Math.ceil(state.images.length / state.cols);
  DOMElements.scroller.style.height = `${state.rows * state.itemHeight}px`;
  
  renderVirtual();
}

let scrollTimeout = null;
function onScroll() {
  state.scrollTop = DOMElements.container.scrollTop;
  if (!scrollTimeout) {
    scrollTimeout = requestAnimationFrame(() => {
      renderVirtual();
      scrollTimeout = null;
    });
  }
}

let currentStartRow = -1;
let currentEndRow = -1;

function renderVirtual(force = false) {
  if (state.images.length === 0) return;

  const viewportHeight = DOMElements.container.clientHeight;
  const startRow = Math.max(0, Math.floor(state.scrollTop / state.itemHeight) - state.buffer);
  const endRow = Math.min(state.rows - 1, Math.floor((state.scrollTop + viewportHeight) / state.itemHeight) + state.buffer);

  if (!force && startRow === currentStartRow && endRow === currentEndRow) {
    return; // No layout change needed
  }
  
  currentStartRow = startRow;
  currentEndRow = endRow;

  const visibleImages = [];
  for (let r = startRow; r <= endRow; r++) {
    for (let c = 0; c < state.cols; c++) {
      const index = r * state.cols + c;
      if (index < state.images.length) {
        visibleImages.push({
          item: state.images[index],
          index,
          left: c * state.itemWidth,
          top: r * state.itemHeight
        });
      }
    }
  }

  DOMElements.scroller.innerHTML = '';
  const fragment = document.createDocumentFragment();

  visibleImages.forEach(({ item, left, top }) => {
    const isSelected = state.selectedIds.has(item.id);
    const card = document.createElement('div');
    card.className = `image-card ${isSelected ? 'selected' : ''}`;
    // Use translate3d for GPU acceleration
    card.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    card.style.width = `${state.itemWidth}px`;
    card.style.height = `${state.itemHeight}px`;

    const thumbnailUrl = `https://picsum.photos/id/${item.id}/400/400`;

    // Check in-memory cache first, then IndexedDB, then network
    let imgSrc = thumbnailUrl;
    let fromMemory = false;

    if (imageCache.has(item.id)) {
      imgSrc = imageCache.get(item.id);
      fromMemory = true;
    }

    card.innerHTML = `
      <img src="${imgSrc}" alt="by ${item.author}" class="${fromMemory ? 'loaded' : ''}" />
      ${fromMemory ? '<span class="from-cache-dot" title="From memory cache">⚡</span>' : ''}
      <div class="overlay">
        <div class="overlay-top">
          <label class="checkbox-wrap">
            <input type="checkbox" class="card-checkbox" data-id="${item.id}" ${isSelected ? 'checked' : ''} />
          </label>
        </div>
        <div class="overlay-bottom">
          <button class="download-btn" data-id="${item.id}" data-url="${item.download_url}">
             Download
          </button>
        </div>
      </div>
    `;

    const img = card.querySelector('img');

    if (!fromMemory) {
      // Try loading from IndexedDB blob cache
      getImageBlob(item.id).then(blob => {
        if (blob) {
          const blobUrl = URL.createObjectURL(blob);
          img.src = blobUrl;
          imageCache.set(item.id, blobUrl);
          img.classList.add('loaded');
        }
      }).catch(() => {});

      // When image loads from network, cache the blob
      img.addEventListener('load', function onLoad() {
        img.removeEventListener('load', onLoad);
        img.classList.add('loaded');

        // Only cache if loaded from network (not already a blob URL)
        if (!imageCache.has(item.id) && img.src.startsWith('http')) {
          fetch(img.src)
            .then(r => r.blob())
            .then(blob => {
              const blobUrl = URL.createObjectURL(blob);
              imageCache.set(item.id, blobUrl);
              // Also persist to IndexedDB for next visit
              storeImageBlob(item.id, blob).catch(() => {});
            })
            .catch(() => {});
        }
      });

      img.addEventListener('error', () => {
        // If IndexedDB blob failed, fall back to network URL
        if (!img.src.startsWith('http')) {
          img.src = thumbnailUrl;
        }
      });
    }

    card.addEventListener('click', (e) => {
      if (e.target.closest('.overlay-top') || e.target.closest('.overlay-bottom')) return;
      openPreview(item.download_url); 
    });

    const checkbox = card.querySelector('.card-checkbox');
    checkbox.addEventListener('change', (e) => toggleSelection(item.id, e.target.checked));

    const dlBtn = card.querySelector('.download-btn');
    dlBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadSingle(item.id, item.download_url, dlBtn);
    });

    fragment.appendChild(card);
  });

  DOMElements.scroller.appendChild(fragment);
}

function toggleSelection(id, checked) {
  if (checked) {
    state.selectedIds.add(id);
  } else {
    state.selectedIds.delete(id);
  }
  updateTray();
  renderVirtual(true); 
}

function toggleSelectAll(e) {
  const checked = e.target.checked;
  if (checked) {
    state.images.forEach(img => state.selectedIds.add(img.id));
  } else {
    state.selectedIds.clear();
  }
  updateTray();
  renderVirtual(true);
}

function updateTray() {
  const count = state.selectedIds.size;
  DOMElements.selectionCount.textContent = `${count} item${count > 1 ? 's' : ''} selected`;
  if (count > 0) {
    DOMElements.tray.classList.remove('hidden');
    DOMElements.selectAllBtn.checked = count === state.images.length;
  } else {
    DOMElements.tray.classList.add('hidden');
    DOMElements.selectAllBtn.checked = false;
  }
}

/**
 * Open a full-size preview — checks previewImageCache first.
 */
function openPreview(url) {
  if (previewImageCache.has(url)) {
    DOMElements.previewImage.src = previewImageCache.get(url);
  } else {
    DOMElements.previewImage.src = url;

    // Cache the preview image blob for subsequent opens
    fetch(url)
      .then(r => r.blob())
      .then(blob => {
        const blobUrl = URL.createObjectURL(blob);
        previewImageCache.set(url, blobUrl);
      })
      .catch(() => {});
  }
  DOMElements.modal.classList.remove('hidden');
}

/* Download State Management */
const activeDownloads = new Map();

function displayLoadingState(btn) {
  const originalText = btn.innerHTML;
  btn.innerHTML = `<span class="spinner"></span> Working`;
  btn.disabled = true;
  return () => {
    btn.innerHTML = originalText;
    btn.disabled = false;
  };
}

function downloadSingle(id, url, btn) {
  if (activeDownloads.has(id)) return; // Already processing
  const restoreBtn = displayLoadingState(btn);
  
  worker.postMessage({
    type: 'PROCESS_IMAGE',
    payload: { id, url, text: 'Celebrare' }
  });

  activeDownloads.set(id, restoreBtn);
}

function downloadSelected() {
  const btn = DOMElements.downloadBtn;
  if (activeDownloads.has('BATCH')) return;
  const restoreBtn = displayLoadingState(btn);
  
  const urlsToDownload = state.images
    .filter(img => state.selectedIds.has(img.id))
    .map(img => ({ id: img.id, url: img.download_url, text: 'Celebrare' }));

  if (urlsToDownload.length === 0) {
    restoreBtn();
    return;
  }

  worker.postMessage({
    type: 'PROCESS_BATCH',
    payload: urlsToDownload
  });

  activeDownloads.set('BATCH', restoreBtn);
}

function handleWorkerMessage(e) {
  const { type, id, blob, success, message } = e.data;
  
  if (type === 'PROCESS_COMPLETE' && success) {
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `celebration_${id}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 100);

    const restoreFn = activeDownloads.get(id);
    if (restoreFn) {
      restoreFn();
      activeDownloads.delete(id);
    }
    
    // Unselect since we downloaded it
    if (state.selectedIds.has(id)) {
      state.selectedIds.delete(id);
      updateTray();
      renderVirtual();
    }
  } else if (type === 'PROCESS_ERROR') {
    console.error('Worker error processing image:', id, message);
    const restoreFn = activeDownloads.get(id);
    if (restoreFn) {
      restoreFn();
      activeDownloads.delete(id);
    }
  } else if (type === 'BATCH_COMPLETE') {
    const restoreFn = activeDownloads.get('BATCH');
    if (restoreFn) {
      restoreFn();
      activeDownloads.delete('BATCH');
    }
  }
}

init();

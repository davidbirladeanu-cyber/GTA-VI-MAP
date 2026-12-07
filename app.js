const STORAGE_KEY = 'gta6_leonida_state_v4';
const GH_CFG_KEY = 'gta6_gh_sync_cfg_v1';

const els = {
  sidebar: document.getElementById('sidebar'),
  openBtn: document.getElementById('sidebar-open-btn'),
  closeBtn: document.getElementById('sidebar-close-btn'),
  syncBtn: document.getElementById('sync-btn'),
  themeToggle: document.getElementById('theme-toggle'),
  iconSun: document.getElementById('icon-sun'),
  iconMoon: document.getElementById('icon-moon'),
  regionsToggle: document.getElementById('regions-toggle'),
  statsSummary: document.getElementById('stats-summary'),
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  searchResults: document.getElementById('search-results'),
  quickActions: document.getElementById('quick-actions'),
  btnShowAll: document.getElementById('btn-show-all'),
  btnHideAll: document.getElementById('btn-hide-all'),
  btnToggleCompleted: document.getElementById('btn-toggle-completed'),
  tabs: [...document.querySelectorAll('.tab')],
  tabPanels: {
    categories: document.getElementById('tab-categories'),
    missions: document.getElementById('tab-missions'),
    regions: document.getElementById('tab-regions'),
    progress: document.getElementById('tab-progress'),
  },
  hudRegion: document.getElementById('hud-region'),
  hudCoords: document.getElementById('hud-coords'),
  hudZoom: document.getElementById('hud-zoom'),
  zoomIn: document.getElementById('zoom-in'),
  zoomOut: document.getElementById('zoom-out'),
  resetView: document.getElementById('reset-view'),
  toast: document.getElementById('toast'),
};

let dataset = null;
let atlas = null;
let missionData = null;
let enterableData = null;
let map = null;
let activePopup = null;
let allLeafSlugs = [];
let ghSyncTimer = null;

const typeBySlug = new Map();
const regionById = new Map();
const markerById = new Map();
const missionById = new Map();
const enterableById = new Map();

// Logical category reorganization
const CATEGORY_OVERRIDES = [
  {
    section: '8',
    groups: [
      { slug: '27128', name: 'Points of Interest', children: ['29021', '29030', '29031', '29041'] },
      { slug: '__transport__', name: 'Transport', children: ['29036', '29038', '29039', '29040'] },
      {
        slug: '27130',
        name: 'Vehicles & Service',
        children: ['29029', '29032', '29033', '29034', '29035', '29062', '29063', '29095', '29096', '29097', '29186'],
      },
      {
        slug: '27132',
        name: 'Food & Drink',
        children: ['29052', '29053', '29055', '29056', '29051', '29054'],
      },
      {
        slug: '27129',
        name: 'Robberies',
        children: ['29022', '29023', '29024', '29025', '29026', '29027', '29037', '29082', '29083', '29216'],
      },
      {
        slug: '27131',
        name: 'Style',
        children: ['29042', '29043', '29044', '29045', '29046', '29047', '29048', '29049', '29050', '29183', '29244', '29246', '29245', '29185'],
      },
    ],
  },
];

// Default state: all items enabled, all accordion menus collapsed cleanly
const state = {
  updatedAt: 0,
  enabledTypes: new Set(),
  showEnterable: true,
  showStoryMissions: true,
  showSideMissions: true,
  enabledChapters: new Set([0, 1, 2, 3, 4, 5]),
  missionFilter: 'all',
  expandedChapters: new Set(),
  completedIds: new Set(),
  completionCounts: {},
  expandedParents: new Set(),
  hideCompleted: false,
  showRegions: true,
  showRegionBorders: true,
  fogOcean: true,
  hiddenRegions: new Set(),
  tileset: 'day',
  activeTab: 'categories',
  sidebarOpen: window.innerWidth > 720,
};

const ghConfig = {
  repo: 'davidbirladeanu-cyber/GTA-VI-MAP',
  branch: 'main',
  token: '',
  autoSync: true,
  status: 'idle', // 'idle' | 'busy' | 'ok' | 'err'
  statusText: 'Local',
};

function loadGhConfig() {
  try {
    const raw = localStorage.getItem(GH_CFG_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.repo) ghConfig.repo = saved.repo;
    if (saved.branch) ghConfig.branch = saved.branch;
    if (typeof saved.token === 'string') ghConfig.token = saved.token;
    if (typeof saved.autoSync === 'boolean') ghConfig.autoSync = saved.autoSync;
    if (ghConfig.token) ghConfig.statusText = 'Conectat';
  } catch {
    // ignore
  }
}

function saveGhConfig() {
  try {
    localStorage.setItem(GH_CFG_KEY, JSON.stringify({
      repo: ghConfig.repo,
      branch: ghConfig.branch,
      token: ghConfig.token,
      autoSync: ghConfig.autoSync,
    }));
  } catch {
    // ignore
  }
}

function setSyncStatus(status, text) {
  ghConfig.status = status;
  ghConfig.statusText = text;
  if (els.syncBtn) {
    els.syncBtn.classList.remove('sync-ok', 'sync-busy', 'sync-err');
    if (status === 'ok') els.syncBtn.classList.add('sync-ok');
    if (status === 'busy') els.syncBtn.classList.add('sync-busy');
    if (status === 'err') els.syncBtn.classList.add('sync-err');
    els.syncBtn.title = `Sincronizare GitHub: ${text}`;
  }
  const el = document.getElementById('gh-sync-status');
  if (el) {
    el.className = `sync-status ${status === 'idle' ? '' : status}`;
    el.textContent = text;
  }
}

function serializeUserState() {
  const allOn = allLeafSlugs.length > 0 && state.enabledTypes.size === allLeafSlugs.length;
  return {
    version: 1,
    updatedAt: state.updatedAt,
    completedIds: [...state.completedIds],
    completionCounts: state.completionCounts,
    enabledTypes: allOn ? null : [...state.enabledTypes],
    showEnterable: state.showEnterable,
    showStoryMissions: state.showStoryMissions,
    showSideMissions: state.showSideMissions,
    enabledChapters: [...state.enabledChapters],
    hideCompleted: state.hideCompleted,
    showRegions: state.showRegions,
    showRegionBorders: state.showRegionBorders,
    fogOcean: state.fogOcean,
    hiddenRegions: [...state.hiddenRegions],
    tileset: state.tileset,
  };
}

function applySerializedState(saved) {
  if (!saved || typeof saved !== 'object') return;
  if (typeof saved.updatedAt === 'number') state.updatedAt = saved.updatedAt;
  if (Array.isArray(saved.enabledTypes)) state.enabledTypes = new Set(saved.enabledTypes);
  else if (saved.enabledTypes === null) state.enabledTypes = new Set(allLeafSlugs);

  if (Array.isArray(saved.completedIds)) state.completedIds = new Set(saved.completedIds);
  if (saved.completionCounts && typeof saved.completionCounts === 'object') {
    state.completionCounts = { ...saved.completionCounts };
  }
  if (Array.isArray(saved.hiddenRegions)) state.hiddenRegions = new Set(saved.hiddenRegions);
  if (Array.isArray(saved.enabledChapters)) state.enabledChapters = new Set(saved.enabledChapters);
  if (typeof saved.showEnterable === 'boolean') state.showEnterable = saved.showEnterable;
  if (typeof saved.showStoryMissions === 'boolean') state.showStoryMissions = saved.showStoryMissions;
  if (typeof saved.showSideMissions === 'boolean') state.showSideMissions = saved.showSideMissions;
  if (typeof saved.hideCompleted === 'boolean') state.hideCompleted = saved.hideCompleted;
  if (typeof saved.showRegions === 'boolean') state.showRegions = saved.showRegions;
  if (typeof saved.showRegionBorders === 'boolean') state.showRegionBorders = saved.showRegionBorders;
  if (typeof saved.fogOcean === 'boolean') state.fogOcean = saved.fogOcean;
  if (saved.tileset === 'night' || saved.tileset === 'day') state.tileset = saved.tileset;
}

function loadLocalState() {
  state.enabledTypes = new Set(allLeafSlugs);
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('gta6_leonida_state_v3');
    if (!raw) return;
    const saved = JSON.parse(raw);
    applySerializedState(saved);
  } catch {
    state.enabledTypes = new Set(allLeafSlugs);
  }
}

function persistLocalOnly() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeUserState()));
  } catch {
    // ignore quota
  }
}

async function fetchRemoteGithubState() {
  if (!ghConfig.repo) return null;
  const headers = { Accept: 'application/vnd.github+json' };
  if (ghConfig.token) headers.Authorization = `Bearer ${ghConfig.token}`;
  const url = `https://api.github.com/repos/${ghConfig.repo}/contents/data/user-state.json?ref=${encodeURIComponent(ghConfig.branch)}&t=${Date.now()}`;
  const res = await fetch(url, { headers, cache: 'no-store' });
  if (!res.ok) return null;
  const meta = await res.json();
  if (!meta.content) return null;
  const decoded = decodeURIComponent(escape(atob(meta.content.replace(/\n/g, ''))));
  return { sha: meta.sha, data: JSON.parse(decoded) };
}

async function pushStateToGithub(silent = false) {
  if (!ghConfig.token || !ghConfig.repo) {
    if (!silent) showToast('Introdu un GitHub Token în tab-ul Progres');
    return false;
  }
  setSyncStatus('busy', 'Se salvează…');
  try {
    const apiUrl = `https://api.github.com/repos/${ghConfig.repo}/contents/data/user-state.json`;
    const headers = {
      Authorization: `Bearer ${ghConfig.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };

    // Get latest SHA so PUT never fails on stale SHA
    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(ghConfig.branch)}&t=${Date.now()}`, {
      headers,
      cache: 'no-store',
    });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const payload = JSON.stringify(serializeUserState(), null, 2);
    const contentB64 = btoa(unescape(encodeURIComponent(payload)));

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'Update GTA VI Map progress & settings',
        content: contentB64,
        branch: ghConfig.branch,
        ...(sha ? { sha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errData = await putRes.json().catch(() => ({}));
      throw new Error(errData.message || `HTTP ${putRes.status}`);
    }

    const timeStr = new Date().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
    setSyncStatus('ok', `Salvat ${timeStr}`);
    if (!silent) showToast('Salvat pe GitHub');
    return true;
  } catch (err) {
    console.error('GitHub sync error:', err);
    setSyncStatus('err', `Eroare: ${err.message}`);
    if (!silent) showToast(`Eroare GitHub: ${err.message}`);
    return false;
  }
}

async function pullStateFromGithub(silent = false) {
  setSyncStatus('busy', 'Se încarcă…');
  try {
    const remote = await fetchRemoteGithubState();
    if (!remote || !remote.data) throw new Error('Fișier indisponibil');
    applySerializedState(remote.data);
    persistLocalOnly();
    refreshMarkersSource();
    refreshRegionsSource();
    updateRegionVisibility();
    updateTileset(state.tileset, true);
    renderCategoriesTab();
    renderMissionsTab();
    renderRegionsTab();
    renderProgressTab();
    setSyncStatus('ok', 'Sincronizat');
    if (!silent) showToast('Date încărcate din GitHub');
    return true;
  } catch (err) {
    setSyncStatus('err', `Eroare: ${err.message}`);
    if (!silent) showToast(`Eroare încărcare: ${err.message}`);
    return false;
  }
}

function saveState() {
  state.updatedAt = Date.now();
  persistLocalOnly();

  // If running on local server.js, mirror to disk data/user-state.json quietly
  if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
    fetch('./api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(serializeUserState()),
    }).catch(() => {});
  }

  // Debounced auto-sync to GitHub repository
  if (ghConfig.token && ghConfig.autoSync) {
    setSyncStatus('busy', 'Pregătesc sync…');
    clearTimeout(ghSyncTimer);
    ghSyncTimer = setTimeout(() => {
      pushStateToGithub(true);
    }, 1800);
  }
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2200);
}

function spriteStyle(iconKey, size = 20) {
  if (!iconKey || !atlas || !atlas[iconKey] || !dataset) return '';
  const entry = atlas[iconKey];
  const scale = size / entry.width;
  const bgW = (1344 * scale).toFixed(2);
  const bgH = (1356 * scale).toFixed(2);
  const x = (-entry.x * scale).toFixed(2);
  const y = (-entry.y * scale).toFixed(2);
  return `background-image:url('${dataset.meta.markerSpriteUrl}');background-size:${bgW}px ${bgH}px;background-position:${x}px ${y}px;width:${size}px;height:${size}px;`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getRegionDepth(region) {
  let depth = 0;
  let cur = region;
  while (cur && cur.parentId && regionById.has(cur.parentId)) {
    depth++;
    cur = regionById.get(cur.parentId);
  }
  return depth;
}

function isRegionEffectivelyHidden(region) {
  let cur = region;
  while (cur) {
    if (state.hiddenRegions.has(cur.id)) return true;
    cur = cur.parentId ? regionById.get(cur.parentId) : null;
  }
  return false;
}

function normalizePolygonGeometry(geom) {
  if (!geom || !geom.coordinates || !geom.coordinates.length) return geom;
  if (geom.type === 'Polygon' && typeof geom.coordinates[0][0] === 'number') {
    return { type: 'Polygon', coordinates: [geom.coordinates] };
  }
  return geom;
}

let leonidaRing = null;
let regionSpatial = [];

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildRegionIndex() {
  regionSpatial = [];
  leonidaRing = null;
  for (const r of dataset.regions) {
    if (!r.geometry || !r.geometry.coordinates || !r.geometry.coordinates.length) continue;
    const ring = typeof r.geometry.coordinates[0][0] === 'number'
      ? r.geometry.coordinates
      : r.geometry.coordinates[0];
    const depth = getRegionDepth(r);
    if (depth === 0) {
      leonidaRing = ring;
      continue;
    }
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    regionSpatial.push({ id: r.id, depth, ring, minLng, maxLng, minLat, maxLat });
  }

  const annotate = (item, fallbackRid) => {
    const ids = new Set();
    let cur = fallbackRid ? regionById.get(fallbackRid) : null;
    while (cur && getRegionDepth(cur) > 0) {
      ids.add(cur.id);
      cur = cur.parentId ? regionById.get(cur.parentId) : null;
    }
    let inLeonida = leonidaRing ? pointInRing(item.lng, item.lat, leonidaRing) : true;
    for (const rs of regionSpatial) {
      if (item.lng >= rs.minLng && item.lng <= rs.maxLng && item.lat >= rs.minLat && item.lat <= rs.maxLat) {
        if (pointInRing(item.lng, item.lat, rs.ring)) {
          ids.add(rs.id);
          if (rs.depth === 1) inLeonida = true;
        }
      }
    }
    item._inLeonida = inLeonida;
    item._regionIds = [...ids];
  };

  for (const m of dataset.markers) annotate(m, m.r);
  for (const m of missionData.missions) annotate(m, m.regionId);
  for (const b of enterableData.buildings) annotate(b, b.regionId);
}

function isPointExplored(item) {
  if (!item._inLeonida && state.fogOcean) return false;
  if (item._regionIds) {
    for (const rid of item._regionIds) {
      if (state.hiddenRegions.has(rid)) return false;
    }
  }
  return true;
}

function buildMarkersGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: dataset.markers.map(m => ({
      type: 'Feature',
      id: Number(m.id) || undefined,
      geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
      properties: {
        id: m.id,
        name: m.n,
        typeSlug: m.t,
        icon: m.k || '',
        regionId: m.r || 0,
        completed: state.completedIds.has(m.id) ? 1 : 0,
        explored: isPointExplored(m) ? 1 : 0,
      },
    })),
  };
}

function buildMissionsGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: missionData.missions.map(m => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [m.lng, m.lat] },
      properties: {
        id: m.id,
        title: m.title,
        kind: m.kind,
        chapterIndex: m.chapterIndex,
        storyNumber: m.storyNumber || 0,
        label: m.storyNumber ? `#${m.storyNumber}` : 'SIDE',
        icon: m.pointOfNoReturn
          ? 'mission-ponr'
          : m.kind === 'story'
            ? 'mission-story'
            : m.missable
              ? 'mission-missable'
              : 'mission-side',
        completed: state.completedIds.has(m.id) ? 1 : 0,
        explored: isPointExplored(m) ? 1 : 0,
      },
    })),
  };
}

function buildEnterableGeoJSON() {
  return {
    type: 'FeatureCollection',
    features: enterableData.buildings.map(b => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [b.lng, b.lat] },
      properties: {
        id: b.id,
        region: b.region,
        near: b.near || '',
        px: b.px,
        completed: state.completedIds.has(b.id) ? 1 : 0,
        explored: isPointExplored(b) ? 1 : 0,
      },
    })),
  };
}

function buildOceanFogGeoJSON() {
  if (!state.fogOcean || !leonidaRing) {
    return { type: 'FeatureCollection', features: [] };
  }
  // Outer world bbox (CCW) minus Leonida outer boundary (reversed to CW hole)
  const outer = [[-3, -2], [2, -2], [2, 3], [-3, 3], [-3, -2]];
  const hole = [...leonidaRing].reverse();
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [outer, hole] },
      properties: {},
    }],
  };
}

function buildRegionsGeoJSON() {
  const polygons = [];
  const labels = [];
  const childrenByCounty = new Map();
  for (const r of dataset.regions) {
    if (getRegionDepth(r) === 2 && r.parentId) {
      if (!childrenByCounty.has(r.parentId)) childrenByCounty.set(r.parentId, []);
      childrenByCounty.get(r.parentId).push(r);
    }
  }

  for (const r of dataset.regions) {
    const depth = getRegionDepth(r);
    if (depth === 0) continue;
    const hidden = isRegionEffectivelyHidden(r) ? 1 : 0;
    let anyChildHidden = 0;
    let allChildrenHidden = 0;
    if (depth === 1) {
      const subs = childrenByCounty.get(r.id) || [];
      if (subs.length > 0) {
        anyChildHidden = subs.some(s => isRegionEffectivelyHidden(s)) ? 1 : 0;
        allChildrenHidden = subs.every(s => isRegionEffectivelyHidden(s)) ? 1 : 0;
      }
    }
    if (r.geometry) {
      polygons.push({
        type: 'Feature',
        geometry: normalizePolygonGeometry(r.geometry),
        properties: { id: r.id, title: r.title, depth, hidden, anyChildHidden, allChildrenHidden },
      });
    }
    labels.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r.lng, r.lat] },
      properties: { id: r.id, title: depth === 1 ? r.title.toUpperCase() : r.title, depth, hidden, anyChildHidden, allChildrenHidden },
    });
  }
  return {
    polygons: { type: 'FeatureCollection', features: polygons },
    labels: { type: 'FeatureCollection', features: labels },
    oceanFog: buildOceanFogGeoJSON(),
  };
}

function updateStatsSummary() {
  const totalMarkers = dataset.markers.length;
  const totalMissions = missionData.missions.length;
  const totalEnterable = enterableData.buildings.length;

  const visibleMarkers = dataset.markers.filter(m =>
    isPointExplored(m) && state.enabledTypes.has(m.t) && (!state.hideCompleted || !state.completedIds.has(m.id))
  ).length;
  const visibleMissions = missionData.missions.filter(m =>
    isPointExplored(m) &&
    state.enabledChapters.has(m.chapterIndex) &&
    ((m.kind === 'story' && state.showStoryMissions) || (m.kind === 'side' && state.showSideMissions)) &&
    (!state.hideCompleted || !state.completedIds.has(m.id))
  ).length;
  const visibleEnterable = state.showEnterable
    ? enterableData.buildings.filter(b => isPointExplored(b) && (!state.hideCompleted || !state.completedIds.has(b.id))).length
    : 0;

  const done = state.completedIds.size;
  const totalAll = totalMarkers + totalMissions + totalEnterable;
  const visibleAll = visibleMarkers + visibleMissions + visibleEnterable;
  els.statsSummary.textContent = `${visibleAll.toLocaleString('ro-RO')} / ${totalAll.toLocaleString('ro-RO')} · ${done} bifate`;
}

function applyMarkerFilters() {
  if (!map) return;

  if (map.getLayer('markers-layer')) {
    const enabled = [...state.enabledTypes];
    const typeFilter = enabled.length > 0
      ? ['in', ['get', 'typeSlug'], ['literal', enabled]]
      : ['==', ['get', 'typeSlug'], '__none__'];

    const parts = [typeFilter, ['==', ['get', 'explored'], 1]];
    if (state.hideCompleted) parts.push(['==', ['get', 'completed'], 0]);
    map.setFilter('markers-layer', ['all', ...parts]);
  }

  if (map.getLayer('missions-layer')) {
    const kinds = [];
    if (state.showStoryMissions) kinds.push('story');
    if (state.showSideMissions) kinds.push('side');
    const chapters = [...state.enabledChapters];

    const kindFilter = kinds.length > 0
      ? ['in', ['get', 'kind'], ['literal', kinds]]
      : ['==', ['get', 'kind'], '__none__'];
    const chFilter = chapters.length > 0
      ? ['in', ['get', 'chapterIndex'], ['literal', chapters]]
      : ['==', ['get', 'chapterIndex'], -1];

    const parts = [kindFilter, chFilter, ['==', ['get', 'explored'], 1]];
    if (state.hideCompleted) parts.push(['==', ['get', 'completed'], 0]);
    map.setFilter('missions-layer', ['all', ...parts]);
  }

  if (map.getLayer('enterable-layer')) {
    if (!state.showEnterable) {
      map.setLayoutProperty('enterable-layer', 'visibility', 'none');
    } else {
      map.setLayoutProperty('enterable-layer', 'visibility', 'visible');
      const parts = [['==', ['get', 'explored'], 1]];
      if (state.hideCompleted) parts.push(['==', ['get', 'completed'], 0]);
      map.setFilter('enterable-layer', ['all', ...parts]);
    }
  }

  updateStatsSummary();
}

function refreshMarkersSource() {
  if (!map) return;
  const src = map.getSource('markers');
  if (src) src.setData(buildMarkersGeoJSON());
  const mSrc = map.getSource('missions');
  if (mSrc) mSrc.setData(buildMissionsGeoJSON());
  const eSrc = map.getSource('enterable');
  if (eSrc) eSrc.setData(buildEnterableGeoJSON());
  applyMarkerFilters();
}

function refreshRegionsSource() {
  if (!map) return;
  const regionGeo = buildRegionsGeoJSON();
  const polySrc = map.getSource('regions-polygons');
  const lblSrc = map.getSource('regions-labels');
  const oceanSrc = map.getSource('fog-ocean');
  if (polySrc) polySrc.setData(regionGeo.polygons);
  if (lblSrc) lblSrc.setData(regionGeo.labels);
  if (oceanSrc) oceanSrc.setData(regionGeo.oceanFog);
}

function updateRegionVisibility() {
  if (!map) return;
  const showLabels = state.showRegions ? 'visible' : 'none';
  const showBorders = state.showRegionBorders ? 'visible' : 'none';

  for (const id of ['regions-label-county', 'regions-label-area', 'regions-label-district']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', showLabels);
  }
  for (const id of ['regions-line-county', 'regions-line-area', 'regions-line-district']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', showBorders);
  }
  els.regionsToggle.classList.toggle('active', state.showRegions || state.showRegionBorders);
}

function updateTileset(mode, skipSave = false) {
  state.tileset = mode;
  els.iconSun.classList.toggle('hidden', mode === 'night');
  els.iconMoon.classList.toggle('hidden', mode === 'day');
  if (!skipSave) saveState();
  if (!map) return;
  if (map.getLayer('tiles-day')) map.setLayoutProperty('tiles-day', 'visibility', mode === 'day' ? 'visible' : 'none');
  if (map.getLayer('tiles-night')) map.setLayoutProperty('tiles-night', 'visibility', mode === 'night' ? 'visible' : 'none');
}

function createBadgeImage(bgColor, ringColor, symbol, shape = 'circle') {
  const size = 44;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  if (shape === 'square') {
    ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 32, 32, 8);
    ctx.fill();

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(9, 9, 26, 26, 6);
    ctx.fill();

    if (ringColor) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = ringColor;
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.85)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fillStyle = bgColor;
    ctx.fill();

    if (ringColor) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = ringColor;
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#0b0e14';
  ctx.font = 'bold 15px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(symbol, cx, cy + 0.5);

  return ctx.getImageData(0, 0, size, size);
}

function renderCategoriesTab() {
  const container = els.tabPanels.categories;

  const missionsOpen = state.expandedParents.has('__missions__');
  const chaptersOpen = state.expandedParents.has('__chapters__');
  const buildingsOpen = state.expandedParents.has('__buildings__');

  const mToggleClass = !state.showStoryMissions && !state.showSideMissions
    ? ''
    : (state.showStoryMissions && state.showSideMissions ? 'on' : 'partial');

  const chCount = state.enabledChapters.size;
  const chToggleClass = chCount === 0 ? '' : (chCount === missionData.chapters.length ? 'on' : 'partial');

  let html = `
    <div class="section-block">
      <div class="section-label">Campanie & Misiuni</div>
      <div class="parent-group ${missionsOpen ? 'open' : ''}" data-parent="__missions__">
        <div class="parent-row">
          <span class="chevron">›</span>
          <span class="parent-title">Misiuni (Story & Side)</span>
          <span class="badge badge-100">100%</span>
          <span class="parent-count">${missionData.total}</span>
          <button class="parent-toggle ${mToggleClass}" type="button" data-toggle-missions-all="1" title="Comută toate misiunile"></button>
        </div>
        <div class="children-list">
          <div class="type-row ${state.showStoryMissions ? '' : 'disabled'}" data-mission-layer="story">
            <span class="mission-dot story">★</span>
            <span class="type-name">Story Missions</span>
            <span class="badge badge-100">100%</span>
            <button class="isolate-btn" type="button" data-isolate-mission="story" title="Afișează doar Story Missions">Doar</button>
            <span class="type-count">${missionData.storyCount}</span>
          </div>
          <div class="type-row ${state.showSideMissions ? '' : 'disabled'}" data-mission-layer="side">
            <span class="mission-dot side">◆</span>
            <span class="type-name">Side Missions / Opționale</span>
            <span class="badge badge-100">100%</span>
            <button class="isolate-btn" type="button" data-isolate-mission="side" title="Afișează doar Side Missions">Doar</button>
            <span class="type-count">${missionData.sideCount}</span>
          </div>
        </div>
      </div>

      <div class="parent-group ${chaptersOpen ? 'open' : ''}" data-parent="__chapters__">
        <div class="parent-row">
          <span class="chevron">›</span>
          <span class="parent-title">Capitole pe hartă</span>
          <span class="parent-count">${chCount}/${missionData.chapters.length}</span>
          <button class="parent-toggle ${chToggleClass}" type="button" data-toggle-chapters-all="1" title="Comută toate capitolele"></button>
        </div>
        <div class="children-list">
          ${missionData.chapters.map(ch => {
            const active = state.enabledChapters.has(ch.index);
            const shortTitle = ch.title.replace(/:\s*/, ' · ');
            return `
              <div class="type-row ${active ? '' : 'disabled'}" data-chapter-filter="${ch.index}">
                <span class="chapter-pill-dot">${ch.index === 0 ? 'P' : ch.index}</span>
                <span class="type-name">${escapeHtml(shortTitle)}</span>
                <button class="isolate-btn" type="button" data-isolate-chapter="${ch.index}" title="Afișează doar acest capitol">Doar</button>
                <span class="type-count">${ch.count}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="parent-group ${buildingsOpen ? 'open' : ''}" data-parent="__buildings__">
        <div class="parent-row">
          <span class="chevron">›</span>
          <span class="parent-title">Clădiri Enterable</span>
          <span class="parent-count">${enterableData.total}</span>
          <button class="parent-toggle ${state.showEnterable ? 'on' : ''}" type="button" data-toggle-enterable="1" title="Comută clădirile enterable"></button>
        </div>
        <div class="children-list">
          <div class="type-row ${state.showEnterable ? '' : 'disabled'}" data-toggle-enterable-row="1">
            <span class="mission-dot enterable">⌂</span>
            <span class="type-name">Clădire Enterable (#97a7be / #8798b4)</span>
            <button class="isolate-btn" type="button" data-isolate-enterable="1" title="Afișează doar clădirile enterable">Doar</button>
            <span class="type-count">${enterableData.total}</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const overrideMap = new Map(CATEGORY_OVERRIDES.map(o => [o.section, o.groups]));

  for (const sec of dataset.meta.sections) {
    html += `<div class="section-block"><div class="section-label">${escapeHtml(sec.name)}</div>`;
    let groups = [];
    if (overrideMap.has(sec.slug)) {
      groups = overrideMap.get(sec.slug).map(g => ({
        slug: g.slug,
        name: g.name,
        children: g.children.map(cid => typeBySlug.get(cid)).filter(Boolean),
      }));
    } else {
      const parents = dataset.types.filter(t => !t.parent && t.section === sec.slug);
      groups = parents.map(p => ({
        slug: p.slug,
        name: p.name,
        children: dataset.types.filter(t => t.parent === p.slug),
      }));
    }

    for (const g of groups) {
      const children = g.children;
      const totalCount = children.reduce((acc, c) => acc + c.count, 0);
      const enabledCount = children.filter(c => state.enabledTypes.has(c.slug)).length;
      const toggleClass = enabledCount === 0 ? '' : (enabledCount === children.length ? 'on' : 'partial');
      const isOpen = state.expandedParents.has(g.slug);
      const groupHas100 = children.some(c => isType100Required(c.slug));

      html += `
        <div class="parent-group ${isOpen ? 'open' : ''}" data-parent="${g.slug}">
          <div class="parent-row">
            <span class="chevron">›</span>
            <span class="parent-title">${escapeHtml(g.name)}</span>
            ${groupHas100 ? '<span class="badge badge-100">100%</span>' : ''}
            <span class="parent-count">${totalCount}</span>
            <button class="parent-toggle ${toggleClass}" type="button" data-toggle-group="${g.slug}" data-group-children="${children.map(c => c.slug).join(',')}" title="Comută categoria"></button>
          </div>
          <div class="children-list">
            ${children.map(c => {
              const active = state.enabledTypes.has(c.slug);
              const req100 = isType100Required(c.slug);
              return `
                <div class="type-row ${active ? '' : 'disabled'}" data-type="${c.slug}">
                  <span class="sprite-icon" style="${spriteStyle(c.iconKey, 20)}"></span>
                  <span class="type-name">${escapeHtml(c.name)}</span>
                  ${req100 ? '<span class="badge badge-100">100%</span>' : ''}
                  <button class="isolate-btn" type="button" data-isolate="${c.slug}" title="Afișează doar această categorie">Doar</button>
                  <span class="type-count">${c.count}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
    html += `</div>`;
  }
  container.innerHTML = html;
}

function renderMissionsTab() {
  const container = els.tabPanels.missions;
  const f = state.missionFilter;

  const filtered = missionData.missions.filter(m => {
    if (f === 'story') return m.kind === 'story';
    if (f === 'side') return m.kind === 'side';
    if (f === 'missable') return m.missable;
    return true;
  });

  const byChapter = new Map();
  for (const ch of missionData.chapters) byChapter.set(ch.index, []);
  for (const m of filtered) byChapter.get(m.chapterIndex)?.push(m);

  const missCount = missionData.missions.filter(m => m.missable).length;

  let html = `
    <div class="panel-toolbar">
      <button class="chip-btn ${f === 'all' ? 'active' : ''}" data-mfilter="all" type="button">Toate (${missionData.total})</button>
      <button class="chip-btn ${f === 'story' ? 'active-amber' : ''}" data-mfilter="story" type="button">Story (${missionData.storyCount})</button>
      <button class="chip-btn ${f === 'side' ? 'active-cyan' : ''}" data-mfilter="side" type="button">Side (${missionData.sideCount})</button>
      <button class="chip-btn ${f === 'missable' ? 'active' : ''}" data-mfilter="missable" type="button">Missable (${missCount})</button>
    </div>
  `;

  for (const ch of missionData.chapters) {
    const items = byChapter.get(ch.index) || [];
    if (items.length === 0) continue;
    const isOpen = state.expandedChapters.has(ch.index);
    const doneInCh = items.filter(m => state.completedIds.has(m.id)).length;

    html += `
      <div class="chapter-group ${isOpen ? 'open' : ''}" data-chapter="${ch.index}">
        <button class="chapter-header" type="button" data-toggle-chapter="${ch.index}">
          <span class="chevron">›</span>
          <span style="flex:1">${escapeHtml(ch.title)}</span>
          <span class="parent-count">${doneInCh}/${items.length}</span>
        </button>
        <div class="chapter-list">
          ${items.map(m => {
            const done = state.completedIds.has(m.id);
            const orderLabel = m.storyNumber ? `#${m.storyNumber}` : 'SIDE';
            const subParts = [m.protagonist, m.giver ? `from ${m.giver}` : '', m.place].filter(Boolean);
            return `
              <div class="mission-row ${done ? 'done' : ''}" data-open-mission="${m.id}">
                <button class="mission-check ${done ? 'checked' : ''}" type="button" data-toggle-mission-done="${m.id}" title="Marchează completată">${done ? '✓' : ''}</button>
                <span class="mission-order ${m.kind === 'side' ? 'side' : ''}">${orderLabel}</span>
                <div class="mission-body">
                  <div class="mission-title-line">
                    <span class="mission-title-text">${escapeHtml(m.title)}</span>
                    ${isMission100Required(m) ? '<span class="badge badge-100">100%</span>' : ''}
                    ${m.optional ? '<span class="badge badge-opt">Optional</span>' : ''}
                    ${m.missable ? '<span class="badge badge-miss">Missable</span>' : ''}
                    ${m.pointOfNoReturn ? '<span class="badge badge-ponr">PONR</span>' : ''}
                  </div>
                  <div class="mission-sub">${escapeHtml(subParts.join(' · '))}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}

function renderRegionsTab() {
  const counties = dataset.regions.filter(r => getRegionDepth(r) === 1);
  const childrenMap = new Map();
  for (const r of dataset.regions) {
    if (getRegionDepth(r) === 2) {
      if (!childrenMap.has(r.parentId)) childrenMap.set(r.parentId, []);
      childrenMap.get(r.parentId).push(r);
    }
  }

  const eyeSvg = (hidden) => hidden
    ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
    : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;

  const toolbar = `
    <div class="panel-toolbar">
      <button id="reg-toggle-master" class="chip-btn ${state.showRegions ? 'active-cyan' : ''}" type="button">Etichete regiuni</button>
      <button id="reg-toggle-borders" class="chip-btn ${state.showRegionBorders ? 'active' : ''}" type="button">Granițe</button>
      <button id="reg-toggle-ocean" class="chip-btn ${state.fogOcean ? 'active-cyan' : ''}" type="button">Ocean neexplorat</button>
      <button id="reg-show-all" class="chip-btn" type="button">Arată toate</button>
      <button id="reg-hide-all" class="chip-btn" type="button">Ascunde toate</button>
    </div>
  `;

  const body = counties.map(c => {
    const subs = (childrenMap.get(c.id) || []).sort((a, b) => a.title.localeCompare(b.title));
    const countyHidden = state.hiddenRegions.has(c.id);
    return `
      <div class="region-county">
        <div class="region-county-head">
          <button class="region-btn ${countyHidden ? 'hidden-reg' : ''}" type="button" data-fly-region="${c.id}">
            <span>${escapeHtml(c.title)}</span>
            <span class="parent-count">${subs.length} zone</span>
          </button>
          <button class="eye-btn ${countyHidden ? 'off' : ''}" type="button" data-toggle-region="${c.id}" title="${countyHidden ? 'Arată comitatul' : 'Ascunde comitatul'}">
            ${eyeSvg(countyHidden)}
          </button>
        </div>
        <div class="region-sub-grid">
          ${subs.map(s => {
            const subHidden = isRegionEffectivelyHidden(s);
            return `
              <div class="region-chip ${subHidden ? 'hidden-reg' : ''}">
                <button class="region-pill-fly" type="button" data-fly-region="${s.id}">${escapeHtml(s.title)}</button>
                <button class="region-pill-eye" type="button" data-toggle-region="${s.id}" title="${subHidden ? 'Arată regiunea' : 'Ascunde regiunea'}">${subHidden ? '✕' : '◉'}</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  els.tabPanels.regions.innerHTML = toolbar + body;
}

const COMPLETION_100_SECTIONS = [
  {
    id: 'story_tasks',
    title: 'Story & Tasks (77%)',
    items: [
      { id: 'story', name: 'Story Completion', target: 109, weight: 50, autoKind: 'story', desc: 'Complete all 109 main story missions' },
      { id: 'optional', name: 'Optional Missions', target: 79, weight: 6, autoKind: 'side', desc: 'Complete all Optional / Side Missions' },
      { id: 'illegal_ops', name: 'Illegal Operations', target: 39, weight: 3, autoTypes: ['29133', '29134', '29135', '29136', '29137', '29138', '29139', '29140', '29141'] },
      { id: 'bank_rob', name: 'Bank Robberies', target: 22, weight: 2, autoTypes: ['29022', '29023'] },
      { id: 'payday', name: 'Payday Loan Jobs', target: 7, weight: 2, autoTypes: ['29024'] },
      { id: 'smash_grab', name: "Smash 'n' Grabs", target: 34, weight: 2, autoTypes: ['29025', '29026', '29027'] },
      { id: 'stick_ups', name: 'Stick Ups', target: 100, weight: 2, autoTypes: ['29051', '29052', '29054'] },
      { id: 'narcotics_fenced', name: 'Narcotics Fenced', target: 100000, weight: 2, isCurrency: true, step: 10000 },
      { id: 'jewelry_fenced', name: 'Jewelry Fenced', target: 100000, weight: 2, isCurrency: true, step: 10000 },
      { id: 'bills_fenced', name: 'Marked Bills Fenced', target: 100000, weight: 2, isCurrency: true, step: 10000 },
      { id: 'vaults', name: 'Vaults Hit', target: 8, weight: 2, autoTypes: ['29023'] },
      { id: 'vehicles_fenced', name: 'Vehicles Fenced', target: 200000, weight: 2, isCurrency: true, step: 20000 },
    ],
  },
  {
    id: 'exploration_activities',
    title: 'Exploration & Activities (20%)',
    items: [
      { id: 'kenton_sets', name: 'Kenton Sets', target: 5, weight: 1, autoTypes: ['29148'], step: 1 },
      { id: 'card_sets', name: 'Collectible Card Sets', target: 15, weight: 1, autoCardSets: ['29167', '29168', '29169', '29170', '29171', '29172', '29173', '29174', '29175', '29176', '29177', '29178', '29112', '29113', '29114', '29179', '29180', '29181'], step: 1 },
      { id: 'waink', name: 'WAiNK Locations Scanned', target: 100, weight: 1, autoTypes: ['29065', '29066', '29067', '29152', '29153'], step: 5 },
      { id: 'underwater', name: 'Underwater Discoveries', target: 33, weight: 1, autoTypes: ['29150'], step: 1 },
      { id: 'magazines', name: 'Magazines', target: 30, weight: 1, autoTypes: ['29120'], step: 1 },
      { id: 'meditation', name: 'Meditation Spots', target: 15, weight: 1, autoTypes: ['29196'], step: 1 },
      { id: 'flamingos', name: 'Cocaine Flamingos Destroyed', target: 100, weight: 1, autoTypes: ['29182'], step: 5 },
      { id: 'playlists', name: 'Unique Playlists', target: 2, weight: 1, autoTypes: ['29143'], step: 1 },
      { id: 'styles', name: 'Discovered Styles', target: 70, weight: 1, autoTypes: ['29042', '29043', '29044', '29045', '29046', '29047', '29048', '29049', '29050', '29183', '29244', '29245', '29246', '29185'], step: 5 },
      { id: 'races_won', name: 'Unique Races Won', target: 30, weight: 1, autoTypes: ['29086', '29087', '29088', '29089', '29090', '29091'], step: 1 },
      { id: 'race_gold', name: 'Race Challenge Gold Medals', target: 10, weight: 1, autoTypes: ['29085'], step: 1 },
      { id: 'shooting_gold', name: 'Shooting Range Gold Medals', target: 42, weight: 1, autoTypes: ['29017'], step: 2 },
      { id: 'arcade', name: 'Arcade Games Completed', target: 4, weight: 1, autoTypes: ['29028'], step: 1 },
      { id: 'pool', name: 'Pool Opponents Defeated', target: 5, weight: 1, autoTypes: ['29061'], step: 1 },
      { id: 'golf', name: 'Golf Locations Played', target: 2, weight: 1, autoTypes: ['29013'], step: 1 },
      { id: 'basketball', name: 'Basketball Hoops', target: 90, weight: 1, autoTypes: ['29011'], step: 5 },
      { id: 'topfun', name: 'Top Fun Drone Time Trials', target: 42, weight: 1, autoTypes: ['29142'], step: 2 },
      { id: 'stunts', name: 'Stunts', target: 300, weight: 1, autoTypes: ['29019', '29057', '29059', '29060'], step: 10 },
      { id: 'challenges', name: 'Challenges', target: 70, weight: 1, step: 5 },
      { id: 'bret_decks', name: "Bret's Target Decks", target: 15, weight: 1, step: 1 },
    ],
  },
  {
    id: 'discoveries',
    title: 'Discoveries (3%)',
    items: [
      { id: 'vehicles_disc', name: 'Vehicles Discovered', target: 200, weight: 1, step: 10 },
      { id: 'weapons_disc', name: 'Weapons Discovered', target: 50, weight: 1, step: 5 },
      { id: 'animals_disc', name: 'Animals Discovered', target: 100, weight: 1, step: 10 },
    ],
  },
];

const COMPLETION_100_MAP = new Map(
  COMPLETION_100_SECTIONS.flatMap(sec => sec.items.map(item => [item.id, item]))
);

const REQUIRED_100_SLUGS = new Set(
  COMPLETION_100_SECTIONS.flatMap(sec =>
    sec.items.flatMap(item => [...(item.autoTypes || []), ...(item.autoCardSets || [])])
  )
);

function isType100Required(slug) {
  return REQUIRED_100_SLUGS.has(slug);
}

function isMission100Required(m) {
  return Boolean(m && (m.kind === 'story' || m.kind === 'side' || m.optional));
}

function getAuto100ItemCount(item, byType, doneStory, doneSide) {
  if (item.autoKind === 'story') return doneStory;
  if (item.autoKind === 'side') return doneSide;
  if (item.autoCardSets) {
    let setsDone = 0;
    for (const slug of item.autoCardSets) {
      const t = typeBySlug.get(slug);
      if (t && t.count > 0 && (byType.get(slug) || 0) >= t.count) setsDone++;
    }
    return setsDone;
  }
  if (item.autoTypes) {
    let sum = 0;
    for (const slug of item.autoTypes) sum += (byType.get(slug) || 0);
    return sum;
  }
  return 0;
}

function format100Value(item, val) {
  if (item.isCurrency) return `$${val.toLocaleString('en-US')}`;
  return val.toLocaleString('ro-RO');
}

function compute100Summary() {
  const byType = new Map();
  for (const m of dataset.markers) {
    if (state.completedIds.has(m.id)) {
      byType.set(m.t, (byType.get(m.t) || 0) + 1);
    }
  }
  const doneStory = missionData.missions.filter(m => m.storyNumber && state.completedIds.has(m.id)).length;
  const doneSide = missionData.missions.filter(m => m.kind === 'side' && state.completedIds.has(m.id)).length;

  let totalPct = 0;
  let completedCount = 0;
  const sections = COMPLETION_100_SECTIONS.map(sec => {
    let secPct = 0;
    const rows = sec.items.map(item => {
      const autoVal = getAuto100ItemCount(item, byType, doneStory, doneSide);
      const hasManual = Object.prototype.hasOwnProperty.call(state.completionCounts, item.id);
      const rawVal = hasManual ? Number(state.completionCounts[item.id]) || 0 : autoVal;
      const val = Math.max(0, Math.min(item.target, rawVal));
      const ratio = item.target > 0 ? Math.min(1, val / item.target) : 0;
      const earnedPct = ratio * item.weight;
      secPct += earnedPct;
      totalPct += earnedPct;
      const isComplete = val >= item.target;
      if (isComplete) completedCount++;
      return { item, val, autoVal, ratio, earnedPct, isComplete };
    });
    return { ...sec, secPct, rows };
  });

  return { totalPct, completedCount, totalItems: COMPLETION_100_MAP.size, byType, doneStory, doneSide, sections };
}

function renderProgressTab() {
  const totalMarkers = dataset.markers.length;
  const totalMissions = missionData.missions.length;
  const totalEnterable = enterableData.buildings.length;
  const total = totalMarkers + totalMissions + totalEnterable;
  const done = state.completedIds.size;
  const doneMissions = missionData.missions.filter(m => state.completedIds.has(m.id)).length;
  const doneBuildings = enterableData.buildings.filter(b => state.completedIds.has(b.id)).length;
  const pct = total ? ((done / total) * 100).toFixed(1) : '0.0';
  const mPct = totalMissions ? ((doneMissions / totalMissions) * 100).toFixed(1) : '0.0';
  const bPct = totalEnterable ? ((doneBuildings / totalEnterable) * 100).toFixed(1) : '0.0';

  const summary100 = compute100Summary();
  const pct100 = summary100.totalPct.toFixed(1);

  els.tabPanels.progress.innerHTML = `
    <div class="progress-card">
      <div class="progress-header">
        <strong>GTA VI · 100% Completion</strong>
        <span class="mono" style="color:var(--green);font-size:14px;font-weight:700">${pct100}%</span>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width:${Math.min(100, summary100.totalPct).toFixed(2)}%;background:linear-gradient(90deg,var(--teal),var(--green))"></div>
      </div>
      <div class="progress-header" style="margin-top:8px;margin-bottom:0;">
        <span style="font-size:11px;color:var(--text-muted)">${summary100.completedCount} / ${summary100.totalItems} cerințe IGN completate</span>
        <span class="mono" style="font-size:10.5px;color:var(--text-dim)">Story + Side auto-tracked</span>
      </div>
    </div>

    ${summary100.sections.map(sec => `
      <div class="pct-section">
        <div class="section-label">${escapeHtml(sec.title)} · ${sec.secPct.toFixed(1)}%</div>
        ${sec.rows.map(({ item, val, ratio, isComplete }) => `
          <div class="pct-row ${isComplete ? 'complete' : ''}" data-pct-row="${item.id}">
            <div class="pct-row-top">
              <span class="pct-name">${isComplete ? '✓ ' : ''}${escapeHtml(item.name)}</span>
              <span class="pct-weight">+${item.weight}%</span>
              <span class="pct-val">${format100Value(item, val)} / ${format100Value(item, item.target)}</span>
            </div>
            <div class="pct-row-bottom">
              <div class="pct-mini-bar">
                <div class="pct-mini-fill" style="width:${(ratio * 100).toFixed(1)}%"></div>
              </div>
              <button class="pct-ctrl-btn" type="button" data-pct-id="${item.id}" data-pct-delta="${-(item.step || 1)}" title="Scade">−</button>
              <button class="pct-ctrl-btn" type="button" data-pct-id="${item.id}" data-pct-delta="${item.step || 1}" title="Adaugă">+</button>
              <button class="pct-ctrl-btn ${isComplete ? 'done' : ''}" type="button" data-pct-id="${item.id}" data-pct-max="1" title="${isComplete ? 'Resetează la 0' : 'Marchează 100%'}">${isComplete ? '0' : 'Max'}</button>
            </div>
          </div>
        `).join('')}
      </div>
    `).join('')}

    <div class="progress-card">
      <div class="progress-header">
        <strong>Hartă total: ${done.toLocaleString('ro-RO')} / ${total.toLocaleString('ro-RO')}</strong>
        <span class="mono" style="color:var(--cyan)">${pct}%</span>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width:${pct}%"></div>
      </div>
      <div class="progress-header" style="margin-top:10px;margin-bottom:6px;">
        <span style="font-size:12px;color:var(--text-muted)">Misiuni: ${doneMissions} / ${totalMissions}</span>
        <span class="mono" style="font-size:11px;color:var(--amber)">${mPct}%</span>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width:${mPct}%;background:linear-gradient(90deg,var(--amber),var(--accent))"></div>
      </div>
      <div class="progress-header" style="margin-top:10px;margin-bottom:6px;">
        <span style="font-size:12px;color:var(--text-muted)">Clădiri Enterable verificate: ${doneBuildings} / ${totalEnterable}</span>
        <span class="mono" style="font-size:11px;color:var(--teal)">${bPct}%</span>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width:${bPct}%;background:linear-gradient(90deg,var(--teal),var(--green))"></div>
      </div>
      <div class="progress-actions">
        <button id="btn-export-progress" class="popup-btn" type="button">Copiază backup JSON</button>
        <button id="btn-reset-progress" class="popup-btn" type="button">Resetează</button>
      </div>
    </div>

    <div class="sync-card">
      <div class="sync-head">
        <strong>Sincronizare GitHub</strong>
        <span id="gh-sync-status" class="sync-status ${ghConfig.status === 'idle' ? '' : ghConfig.status}">${escapeHtml(ghConfig.statusText)}</span>
      </div>
      <div class="sync-row-inline">
        <div class="sync-field">
          <label for="gh-repo">Repository</label>
          <input id="gh-repo" class="sync-input" type="text" value="${escapeHtml(ghConfig.repo)}" />
        </div>
        <div class="sync-field">
          <label for="gh-branch">Branch</label>
          <input id="gh-branch" class="sync-input" type="text" value="${escapeHtml(ghConfig.branch)}" />
        </div>
      </div>
      <div class="sync-field">
        <label for="gh-token">GitHub Token (PAT · salvat doar în browserul tău)</label>
        <input id="gh-token" class="sync-input" type="password" placeholder="github_pat_…" value="${escapeHtml(ghConfig.token)}" autocomplete="off" />
      </div>
      <label class="sync-check-label">
        <input id="gh-auto" type="checkbox" ${ghConfig.autoSync ? 'checked' : ''} />
        <span>Salvează automat pe GitHub la fiecare modificare</span>
      </label>
      <div class="progress-actions">
        <button id="btn-gh-push" class="popup-btn" type="button">Salvează pe GitHub</button>
        <button id="btn-gh-pull" class="popup-btn" type="button">Încarcă din GitHub</button>
      </div>
    </div>
  `;
}

function copyDeepLink(paramName, paramValue) {
  const url = `${location.origin}${location.pathname}?${paramName}=${encodeURIComponent(paramValue)}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url)
      .then(() => showToast('Link copiat în clipboard'))
      .catch(() => showToast('Nu s-a putut copia linkul'));
  } else {
    showToast('Clipboard indisponibil');
  }
}

function openMarkerPopup(marker, fly = false) {
  if (!map || !marker) return;
  if (fly) {
    map.flyTo({ center: [marker.lng, marker.lat], zoom: Math.max(map.getZoom(), 15), speed: 1.4 });
  }
  if (activePopup) activePopup.remove();

  const t = typeBySlug.get(marker.t);
  const region = marker.r ? regionById.get(marker.r) : null;
  const isDone = state.completedIds.has(marker.id);
  const req100 = isType100Required(marker.t);

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="popup-head">
      <span class="sprite-icon" style="${spriteStyle(marker.k, 22)}"></span>
      <h3 class="popup-title">${escapeHtml(marker.n)}</h3>
    </div>
    ${req100 ? '<div class="popup-badges"><span class="badge badge-100">100%</span></div>' : ''}
    <div class="popup-meta">
      ${escapeHtml(t ? t.name : 'Locație')}${region ? ` · ${escapeHtml(region.title)}` : ''}
    </div>
    <div class="popup-coords mono">${marker.lat.toFixed(5)}, ${marker.lng.toFixed(5)}</div>
    <div class="popup-links">
      <a href="https://www.ign.com/maps/gta-6/leonida" target="_blank" rel="noopener">IGN Leonida Map ↗</a>
    </div>
    <div class="popup-actions">
      <button class="popup-btn ${isDone ? 'done' : ''}" data-action="toggle-done" type="button">
        ${isDone ? '✓ Găsit' : 'Marchează găsit'}
      </button>
      <button class="popup-btn" data-action="copy-link" type="button">Copiază link</button>
    </div>
  `;

  el.querySelector('[data-action="toggle-done"]').addEventListener('click', (e) => {
    if (state.completedIds.has(marker.id)) state.completedIds.delete(marker.id);
    else state.completedIds.add(marker.id);
    saveState();
    refreshMarkersSource();
    renderProgressTab();
    const nowDone = state.completedIds.has(marker.id);
    e.currentTarget.classList.toggle('done', nowDone);
    e.currentTarget.textContent = nowDone ? '✓ Găsit' : 'Marchează găsit';
  });

  el.querySelector('[data-action="copy-link"]').addEventListener('click', () => {
    copyDeepLink('marker', marker.id);
  });

  activePopup = new maplibregl.Popup({ offset: 14, closeOnClick: true })
    .setLngLat([marker.lng, marker.lat])
    .setDOMContent(el)
    .addTo(map);
}

function openEnterablePopup(b, fly = false) {
  if (!map || !b) return;
  if (fly) {
    map.flyTo({ center: [b.lng, b.lat], zoom: Math.max(map.getZoom(), 15.5), speed: 1.4 });
  }
  if (activePopup) activePopup.remove();

  const isDone = state.completedIds.has(b.id);
  const title = b.near ? `Clădire Enterable · ${b.near}` : 'Clădire Enterable';

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="popup-head">
      <span class="mission-dot enterable">⌂</span>
      <h3 class="popup-title">${escapeHtml(title)}</h3>
    </div>
    <div class="popup-badges">
      <span class="badge badge-teal">Detectată din hartă (#97a7be / #8798b4)</span>
    </div>
    <div class="popup-meta">
      Regiune: ${escapeHtml(b.region)} · Suprafață amprentă: ${b.px} px² (Z14)
    </div>
    <div class="popup-coords mono">${b.lat.toFixed(5)}, ${b.lng.toFixed(5)}</div>
    <div class="popup-links">
      <a href="https://www.ign.com/maps/gta-6/leonida" target="_blank" rel="noopener">IGN Leonida Map ↗</a>
    </div>
    <div class="popup-actions">
      <button class="popup-btn ${isDone ? 'done' : ''}" data-action="toggle-done" type="button">
        ${isDone ? '✓ Verificată' : 'Marchează verificată'}
      </button>
      <button class="popup-btn" data-action="copy-link" type="button">Copiază link</button>
    </div>
  `;

  el.querySelector('[data-action="toggle-done"]').addEventListener('click', (e) => {
    if (state.completedIds.has(b.id)) state.completedIds.delete(b.id);
    else state.completedIds.add(b.id);
    saveState();
    refreshMarkersSource();
    renderProgressTab();
    const nowDone = state.completedIds.has(b.id);
    e.currentTarget.classList.toggle('done', nowDone);
    e.currentTarget.textContent = nowDone ? '✓ Verificată' : 'Marchează verificată';
  });

  el.querySelector('[data-action="copy-link"]').addEventListener('click', () => {
    copyDeepLink('building', b.id);
  });

  activePopup = new maplibregl.Popup({ offset: 14, closeOnClick: true })
    .setLngLat([b.lng, b.lat])
    .setDOMContent(el)
    .addTo(map);
}

function openMissionPopup(m, fly = false) {
  if (!map || !m) return;
  if (fly) {
    map.flyTo({ center: [m.lng, m.lat], zoom: Math.max(map.getZoom(), 14.5), speed: 1.4 });
  }
  if (activePopup) activePopup.remove();

  const isDone = state.completedIds.has(m.id);
  const dotClass = m.pointOfNoReturn ? 'ponr' : (m.kind === 'story' ? 'story' : (m.missable ? 'missable' : 'side'));
  const dotSym = m.kind === 'story' ? '★' : '◆';
  const orderText = m.storyNumber ? `Misiunea #${m.storyNumber}` : 'Side Mission';

  const links = [];
  if (m.gtabaseUrl) links.push(`<a href="${escapeHtml(m.gtabaseUrl)}" target="_blank" rel="noopener">GTABase ↗</a>`);
  if (m.gta6bugsUrl) links.push(`<a href="${escapeHtml(m.gta6bugsUrl)}" target="_blank" rel="noopener">GTA6Bugs ↗</a>`);

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="popup-head">
      <span class="mission-dot ${dotClass}">${dotSym}</span>
      <h3 class="popup-title">${escapeHtml(m.title)}</h3>
    </div>
    <div class="popup-badges">
      <span class="badge ${m.kind === 'story' ? 'badge-ponr' : 'badge-opt'}" style="${m.kind === 'story' ? 'background:var(--amber-soft);color:var(--amber);border-color:rgba(251,191,36,0.35)' : ''}">${orderText}</span>
      ${isMission100Required(m) ? '<span class="badge badge-100">100%</span>' : ''}
      ${m.optional ? '<span class="badge badge-opt">Optional</span>' : ''}
      ${m.missable ? '<span class="badge badge-miss">Missable</span>' : ''}
      ${m.pointOfNoReturn ? '<span class="badge badge-ponr">Point of No Return</span>' : ''}
    </div>
    <div class="popup-meta">
      ${escapeHtml(m.chapter)}${m.protagonist ? ` · ${escapeHtml(m.protagonist)}` : ''}${m.giver ? ` · from ${escapeHtml(m.giver)}` : ''}
    </div>
    ${m.desc ? `<div class="popup-desc">${escapeHtml(m.desc)}</div>` : ''}
    <div class="popup-coords mono">${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}</div>
    ${links.length ? `<div class="popup-links">${links.join('')}</div>` : ''}
    <div class="popup-actions">
      <button class="popup-btn ${isDone ? 'done' : ''}" data-action="toggle-done" type="button">
        ${isDone ? '✓ Completată' : 'Marchează completată'}
      </button>
      <button class="popup-btn" data-action="copy-link" type="button">Copiază link</button>
    </div>
  `;

  el.querySelector('[data-action="toggle-done"]').addEventListener('click', (e) => {
    if (state.completedIds.has(m.id)) state.completedIds.delete(m.id);
    else state.completedIds.add(m.id);
    saveState();
    refreshMarkersSource();
    renderMissionsTab();
    renderProgressTab();
    const nowDone = state.completedIds.has(m.id);
    e.currentTarget.classList.toggle('done', nowDone);
    e.currentTarget.textContent = nowDone ? '✓ Completată' : 'Marchează completată';
  });

  el.querySelector('[data-action="copy-link"]').addEventListener('click', () => {
    copyDeepLink('mission', m.id);
  });

  activePopup = new maplibregl.Popup({ offset: 14, closeOnClick: true })
    .setLngLat([m.lng, m.lat])
    .setDOMContent(el)
    .addTo(map);
}

function handleSearch(query) {
  const q = query.trim().toLowerCase();
  els.searchClear.classList.toggle('hidden', q.length === 0);

  if (!q) {
    els.searchResults.classList.add('hidden');
    els.quickActions.classList.toggle('hidden', state.activeTab !== 'categories');
    document.querySelector('.tabs').classList.remove('hidden');
    els.tabPanels[state.activeTab].classList.remove('hidden');
    return;
  }

  els.searchResults.classList.remove('hidden');
  els.quickActions.classList.add('hidden');
  document.querySelector('.tabs').classList.add('hidden');
  Object.values(els.tabPanels).forEach(p => p.classList.add('hidden'));

  const missionMatches = [];
  for (const m of missionData.missions) {
    if (
      m.title.toLowerCase().includes(q) ||
      m.chapter.toLowerCase().includes(q) ||
      (m.giver && m.giver.toLowerCase().includes(q)) ||
      (m.place && m.place.toLowerCase().includes(q))
    ) {
      missionMatches.push(m);
      if (missionMatches.length >= 20) break;
    }
  }

  const buildingMatches = [];
  if ('enterable'.includes(q) || 'cladire'.includes(q) || 'clădire'.includes(q) || q.length >= 3) {
    for (const b of enterableData.buildings) {
      if (
        'enterable cladire clădire'.includes(q) ||
        b.region.toLowerCase().includes(q) ||
        (b.near && b.near.toLowerCase().includes(q))
      ) {
        buildingMatches.push(b);
        if (buildingMatches.length >= 20) break;
      }
    }
  }

  const regionMatches = dataset.regions
    .filter(r => r.title.toLowerCase().includes(q) && getRegionDepth(r) > 0)
    .slice(0, 6);

  const markerMatches = [];
  for (const m of dataset.markers) {
    const t = typeBySlug.get(m.t);
    const r = m.r ? regionById.get(m.r) : null;
    if (
      m.n.toLowerCase().includes(q) ||
      (t && t.name.toLowerCase().includes(q)) ||
      (r && r.title.toLowerCase().includes(q))
    ) {
      markerMatches.push(m);
      if (markerMatches.length >= 50) break;
    }
  }

  let html = `<div class="search-count">${missionMatches.length} misiuni · ${buildingMatches.length} clădiri · ${markerMatches.length}${markerMatches.length === 50 ? '+' : ''} locații</div>`;

  for (const m of missionMatches) {
    const dotClass = m.pointOfNoReturn ? 'ponr' : (m.kind === 'story' ? 'story' : 'side');
    html += `
      <button class="search-item" type="button" data-open-mission="${m.id}">
        <span class="mission-dot ${dotClass}">${m.kind === 'story' ? '★' : '◆'}</span>
        <span class="search-item-meta">
          <div class="search-item-title">${m.storyNumber ? `#${m.storyNumber} ` : ''}${escapeHtml(m.title)} ${isMission100Required(m) ? '<span class="badge badge-100">100%</span>' : ''}</div>
          <div class="search-item-sub">${escapeHtml(m.chapter)} · ${escapeHtml(m.place)}</div>
        </span>
      </button>
    `;
  }

  for (const b of buildingMatches) {
    html += `
      <button class="search-item" type="button" data-open-building="${b.id}">
        <span class="mission-dot enterable">⌂</span>
        <span class="search-item-meta">
          <div class="search-item-title">Clădire Enterable${b.near ? ` · ${escapeHtml(b.near)}` : ''}</div>
          <div class="search-item-sub">${escapeHtml(b.region)} · ${b.px} px²</div>
        </span>
      </button>
    `;
  }

  for (const r of regionMatches) {
    html += `
      <button class="search-item" type="button" data-fly-region="${r.id}">
        <span style="width:20px;text-align:center;color:var(--cyan);">⌖</span>
        <span class="search-item-meta">
          <div class="search-item-title">${escapeHtml(r.title)}</div>
          <div class="search-item-sub">Regiune</div>
        </span>
      </button>
    `;
  }

  for (const m of markerMatches) {
    const t = typeBySlug.get(m.t);
    const r = m.r ? regionById.get(m.r) : null;
    html += `
      <button class="search-item" type="button" data-open-marker="${m.id}">
        <span class="sprite-icon" style="${spriteStyle(m.k, 20)}"></span>
        <span class="search-item-meta">
          <div class="search-item-title">${escapeHtml(m.n)} ${isType100Required(m.t) ? '<span class="badge badge-100">100%</span>' : ''}</div>
          <div class="search-item-sub">${escapeHtml(t ? t.name : '')}${r ? ` · ${escapeHtml(r.title)}` : ''}</div>
        </span>
      </button>
    `;
  }

  if (missionMatches.length === 0 && buildingMatches.length === 0 && regionMatches.length === 0 && markerMatches.length === 0) {
    html += `<div class="search-count">Niciun rezultat pentru „${escapeHtml(query)}”.</div>`;
  }

  els.searchResults.innerHTML = html;
}

function toggleSidebar(force) {
  state.sidebarOpen = typeof force === 'boolean' ? force : !state.sidebarOpen;
  els.sidebar.classList.toggle('collapsed', !state.sidebarOpen);
  els.openBtn.classList.toggle('hidden', state.sidebarOpen);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  els.tabs.forEach(t => {
    const match = t.dataset.tab === tabName;
    t.classList.toggle('active', match);
    t.setAttribute('aria-selected', match ? 'true' : 'false');
  });
  els.quickActions.classList.toggle('hidden', tabName !== 'categories');
  for (const [key, panel] of Object.entries(els.tabPanels)) {
    panel.classList.toggle('hidden', key !== tabName);
  }
}

function unhideRegionCleanly(id) {
  const r = regionById.get(id);
  if (!r) return;
  const depth = getRegionDepth(r);
  state.hiddenRegions.delete(id);
  if (depth === 1) {
    for (const sub of dataset.regions) {
      if (sub.parentId === id) state.hiddenRegions.delete(sub.id);
    }
  } else if (depth >= 2 && r.parentId && state.hiddenRegions.has(r.parentId)) {
    const parentId = r.parentId;
    state.hiddenRegions.delete(parentId);
    for (const sib of dataset.regions) {
      if (sib.parentId === parentId && sib.id !== id) {
        state.hiddenRegions.add(sib.id);
      }
    }
  }
}

function focusRegionOnMap(regionId) {
  const r = regionById.get(regionId);
  if (!r || !map) return;
  if (isRegionEffectivelyHidden(r)) {
    unhideRegionCleanly(r.id);
    saveState();
    refreshRegionsSource();
    refreshMarkersSource();
    updateRegionVisibility();
    renderRegionsTab();
  }
  map.flyTo({ center: [r.lng, r.lat], zoom: getRegionDepth(r) <= 1 ? 11.5 : 13.8, speed: 1.4 });
  if (window.innerWidth <= 720) toggleSidebar(false);
}

function bindEvents() {
  els.closeBtn.addEventListener('click', () => toggleSidebar(false));
  els.openBtn.addEventListener('click', () => toggleSidebar(true));
  toggleSidebar(state.sidebarOpen);

  els.syncBtn.addEventListener('click', () => {
    toggleSidebar(true);
    switchTab('progress');
  });

  els.themeToggle.addEventListener('click', () => {
    updateTileset(state.tileset === 'day' ? 'night' : 'day');
  });

  els.regionsToggle.addEventListener('click', () => {
    const anyOn = state.showRegions || state.showRegionBorders;
    state.showRegions = !anyOn;
    state.showRegionBorders = !anyOn;
    saveState();
    updateRegionVisibility();
    renderRegionsTab();
  });

  els.searchInput.addEventListener('input', (e) => handleSearch(e.target.value));
  els.searchClear.addEventListener('click', () => {
    els.searchInput.value = '';
    handleSearch('');
    els.searchInput.focus();
  });

  els.searchResults.addEventListener('click', (e) => {
    const misBtn = e.target.closest('[data-open-mission]');
    if (misBtn) {
      const m = missionById.get(misBtn.dataset.openMission);
      if (m) {
        if (m.kind === 'story') state.showStoryMissions = true;
        else state.showSideMissions = true;
        state.enabledChapters.add(m.chapterIndex);
        saveState();
        applyMarkerFilters();
        renderCategoriesTab();
        openMissionPopup(m, true);
        if (window.innerWidth <= 720) toggleSidebar(false);
      }
      return;
    }

    const bldBtn = e.target.closest('[data-open-building]');
    if (bldBtn) {
      const b = enterableById.get(bldBtn.dataset.openBuilding);
      if (b) {
        state.showEnterable = true;
        saveState();
        applyMarkerFilters();
        renderCategoriesTab();
        openEnterablePopup(b, true);
        if (window.innerWidth <= 720) toggleSidebar(false);
      }
      return;
    }

    const regBtn = e.target.closest('[data-fly-region]');
    if (regBtn) {
      focusRegionOnMap(Number(regBtn.dataset.flyRegion));
      return;
    }

    const mBtn = e.target.closest('[data-open-marker]');
    if (mBtn) {
      const m = markerById.get(mBtn.dataset.openMarker);
      if (m) {
        if (!state.enabledTypes.has(m.t)) {
          state.enabledTypes.add(m.t);
          saveState();
          applyMarkerFilters();
          renderCategoriesTab();
        }
        openMarkerPopup(m, true);
        if (window.innerWidth <= 720) toggleSidebar(false);
      }
    }
  });

  els.tabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });

  els.btnShowAll.addEventListener('click', () => {
    for (const t of dataset.types) if (t.parent) state.enabledTypes.add(t.slug);
    state.showEnterable = true;
    state.showStoryMissions = true;
    state.showSideMissions = true;
    state.enabledChapters = new Set(missionData.chapters.map(c => c.index));
    saveState();
    applyMarkerFilters();
    renderCategoriesTab();
  });

  els.btnHideAll.addEventListener('click', () => {
    state.enabledTypes.clear();
    state.showEnterable = false;
    state.showStoryMissions = false;
    state.showSideMissions = false;
    saveState();
    applyMarkerFilters();
    renderCategoriesTab();
  });

  els.btnToggleCompleted.addEventListener('click', () => {
    state.hideCompleted = !state.hideCompleted;
    els.btnToggleCompleted.classList.toggle('active', state.hideCompleted);
    saveState();
    applyMarkerFilters();
  });
  els.btnToggleCompleted.classList.toggle('active', state.hideCompleted);

  // Categories panel events
  els.tabPanels.categories.addEventListener('click', (e) => {
    const isoMission = e.target.closest('[data-isolate-mission]');
    if (isoMission) {
      e.stopPropagation();
      const kind = isoMission.dataset.isolateMission;
      state.enabledTypes.clear();
      state.showEnterable = false;
      state.showStoryMissions = kind === 'story';
      state.showSideMissions = kind === 'side';
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const missionToggleAll = e.target.closest('[data-toggle-missions-all]');
    if (missionToggleAll) {
      e.stopPropagation();
      const bothOn = state.showStoryMissions && state.showSideMissions;
      state.showStoryMissions = !bothOn;
      state.showSideMissions = !bothOn;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const missionRow = e.target.closest('[data-mission-layer]');
    if (missionRow) {
      const kind = missionRow.dataset.missionLayer;
      if (kind === 'story') state.showStoryMissions = !state.showStoryMissions;
      else state.showSideMissions = !state.showSideMissions;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const isoChapter = e.target.closest('[data-isolate-chapter]');
    if (isoChapter) {
      e.stopPropagation();
      const idx = Number(isoChapter.dataset.isolateChapter);
      state.enabledTypes.clear();
      state.showEnterable = false;
      state.showStoryMissions = true;
      state.showSideMissions = true;
      state.enabledChapters = new Set([idx]);
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const chToggleAll = e.target.closest('[data-toggle-chapters-all]');
    if (chToggleAll) {
      e.stopPropagation();
      if (state.enabledChapters.size === missionData.chapters.length) {
        state.enabledChapters.clear();
      } else {
        state.enabledChapters = new Set(missionData.chapters.map(c => c.index));
      }
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const chRow = e.target.closest('[data-chapter-filter]');
    if (chRow) {
      const idx = Number(chRow.dataset.chapterFilter);
      if (state.enabledChapters.has(idx)) state.enabledChapters.delete(idx);
      else state.enabledChapters.add(idx);
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const isoEnt = e.target.closest('[data-isolate-enterable]');
    if (isoEnt) {
      e.stopPropagation();
      state.enabledTypes.clear();
      state.showStoryMissions = false;
      state.showSideMissions = false;
      state.showEnterable = true;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const entToggle = e.target.closest('[data-toggle-enterable], [data-toggle-enterable-row]');
    if (entToggle) {
      e.stopPropagation();
      state.showEnterable = !state.showEnterable;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const isoBtn = e.target.closest('[data-isolate]');
    if (isoBtn) {
      e.stopPropagation();
      state.enabledTypes = new Set([isoBtn.dataset.isolate]);
      state.showEnterable = false;
      state.showStoryMissions = false;
      state.showSideMissions = false;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const groupToggle = e.target.closest('[data-toggle-group]');
    if (groupToggle) {
      e.stopPropagation();
      const kids = (groupToggle.dataset.groupChildren || '').split(',').filter(Boolean);
      const allOn = kids.every(k => state.enabledTypes.has(k));
      if (allOn) kids.forEach(k => state.enabledTypes.delete(k));
      else kids.forEach(k => state.enabledTypes.add(k));
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      return;
    }

    const parentRow = e.target.closest('.parent-row');
    if (parentRow) {
      const group = parentRow.closest('.parent-group');
      const pSlug = group.dataset.parent;
      if (state.expandedParents.has(pSlug)) state.expandedParents.delete(pSlug);
      else state.expandedParents.add(pSlug);
      group.classList.toggle('open');
      return;
    }

    const typeRow = e.target.closest('[data-type]');
    if (typeRow) {
      const slug = typeRow.dataset.type;
      if (state.enabledTypes.has(slug)) state.enabledTypes.delete(slug);
      else state.enabledTypes.add(slug);
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
    }
  });

  // Missions panel events
  els.tabPanels.missions.addEventListener('click', (e) => {
    const fBtn = e.target.closest('[data-mfilter]');
    if (fBtn) {
      state.missionFilter = fBtn.dataset.mfilter;
      renderMissionsTab();
      return;
    }

    const chBtn = e.target.closest('[data-toggle-chapter]');
    if (chBtn) {
      const idx = Number(chBtn.dataset.toggleChapter);
      if (state.expandedChapters.has(idx)) state.expandedChapters.delete(idx);
      else state.expandedChapters.add(idx);
      chBtn.closest('.chapter-group').classList.toggle('open');
      return;
    }

    const chk = e.target.closest('[data-toggle-mission-done]');
    if (chk) {
      e.stopPropagation();
      const id = chk.dataset.toggleMissionDone;
      if (state.completedIds.has(id)) state.completedIds.delete(id);
      else state.completedIds.add(id);
      saveState();
      refreshMarkersSource();
      renderMissionsTab();
      renderProgressTab();
      return;
    }

    const row = e.target.closest('[data-open-mission]');
    if (row) {
      const m = missionById.get(row.dataset.openMission);
      if (!m) return;
      if (m.kind === 'story') state.showStoryMissions = true;
      else state.showSideMissions = true;
      state.enabledChapters.add(m.chapterIndex);
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
      openMissionPopup(m, true);
      if (window.innerWidth <= 720) toggleSidebar(false);
    }
  });

  // Regions panel events
  els.tabPanels.regions.addEventListener('click', (e) => {
    if (e.target.id === 'reg-toggle-master') {
      state.showRegions = !state.showRegions;
      saveState();
      updateRegionVisibility();
      renderRegionsTab();
      return;
    }
    if (e.target.id === 'reg-toggle-borders') {
      state.showRegionBorders = !state.showRegionBorders;
      saveState();
      updateRegionVisibility();
      renderRegionsTab();
      return;
    }
    if (e.target.id === 'reg-toggle-ocean') {
      state.fogOcean = !state.fogOcean;
      saveState();
      refreshRegionsSource();
      refreshMarkersSource();
      renderRegionsTab();
      return;
    }
    if (e.target.id === 'reg-show-all') {
      state.hiddenRegions.clear();
      state.showRegions = true;
      state.showRegionBorders = true;
      saveState();
      refreshRegionsSource();
      refreshMarkersSource();
      updateRegionVisibility();
      renderRegionsTab();
      return;
    }
    if (e.target.id === 'reg-hide-all') {
      state.hiddenRegions.clear();
      for (const r of dataset.regions) {
        if (getRegionDepth(r) === 1) state.hiddenRegions.add(r.id);
      }
      saveState();
      refreshRegionsSource();
      refreshMarkersSource();
      updateRegionVisibility();
      renderRegionsTab();
      return;
    }

    const toggleReg = e.target.closest('[data-toggle-region]');
    if (toggleReg) {
      e.stopPropagation();
      const id = Number(toggleReg.dataset.toggleRegion);
      const r = regionById.get(id);
      if (r && isRegionEffectivelyHidden(r)) unhideRegionCleanly(id);
      else state.hiddenRegions.add(id);
      saveState();
      refreshRegionsSource();
      refreshMarkersSource();
      updateRegionVisibility();
      renderRegionsTab();
      return;
    }

    const flyReg = e.target.closest('[data-fly-region]');
    if (flyReg) {
      focusRegionOnMap(Number(flyReg.dataset.flyRegion));
    }
  });

  // Progress & GitHub Sync panel events
  els.tabPanels.progress.addEventListener('input', (e) => {
    if (e.target.id === 'gh-repo') {
      ghConfig.repo = e.target.value.trim();
      saveGhConfig();
    } else if (e.target.id === 'gh-branch') {
      ghConfig.branch = e.target.value.trim() || 'main';
      saveGhConfig();
    } else if (e.target.id === 'gh-token') {
      ghConfig.token = e.target.value.trim();
      saveGhConfig();
      setSyncStatus(ghConfig.token ? 'ok' : 'idle', ghConfig.token ? 'Conectat' : 'Local');
    }
  });

  els.tabPanels.progress.addEventListener('change', (e) => {
    if (e.target.id === 'gh-auto') {
      ghConfig.autoSync = e.target.checked;
      saveGhConfig();
    }
  });

  els.tabPanels.progress.addEventListener('click', async (e) => {
    if (e.target.id === 'btn-gh-push') {
      await pushStateToGithub(false);
      return;
    }
    if (e.target.id === 'btn-gh-pull') {
      await pullStateFromGithub(false);
      return;
    }
    if (e.target.id === 'btn-reset-progress') {
      if (state.completedIds.size === 0 && Object.keys(state.completionCounts).length === 0) return;
      state.completedIds.clear();
      state.completionCounts = {};
      saveState();
      refreshMarkersSource();
      renderMissionsTab();
      renderProgressTab();
      showToast('Progresul a fost resetat');
      return;
    }
    const pctCtrl = e.target.closest('.pct-ctrl-btn');
    if (pctCtrl) {
      const id = pctCtrl.dataset.pctId;
      const item = COMPLETION_100_MAP.get(id);
      if (!item) return;
      const summary = compute100Summary();
      const autoVal = getAuto100ItemCount(item, summary.byType, summary.doneStory, summary.doneSide);
      const curVal = Object.prototype.hasOwnProperty.call(state.completionCounts, id)
        ? Math.max(0, Math.min(item.target, Number(state.completionCounts[id]) || 0))
        : Math.max(0, Math.min(item.target, autoVal));
      let nextVal = curVal;
      if (pctCtrl.dataset.pctMax) {
        nextVal = curVal >= item.target ? 0 : item.target;
      } else {
        const delta = Number(pctCtrl.dataset.pctDelta) || 0;
        nextVal = Math.max(0, Math.min(item.target, curVal + delta));
      }
      if (nextVal === autoVal) delete state.completionCounts[id];
      else state.completionCounts[id] = nextVal;
      saveState();
      renderProgressTab();
      return;
    }
    const pctRow = e.target.closest('[data-pct-row]');
    if (pctRow && !e.target.closest('button')) {
      const item = COMPLETION_100_MAP.get(pctRow.dataset.pctRow);
      if (item && (item.autoTypes || item.autoCardSets)) {
        const slugs = item.autoTypes || item.autoCardSets;
        state.enabledTypes = new Set(slugs);
        state.showEnterable = false;
        state.showStoryMissions = false;
        state.showSideMissions = false;
        saveState();
        applyMarkerFilters();
        renderCategoriesTab();
        showToast(`Filtrat pe hartă: ${item.name}`);
        return;
      }
    }
    if (e.target.id === 'btn-export-progress') {
      const text = JSON.stringify(serializeUserState(), null, 2);
      try {
        await navigator.clipboard.writeText(text);
        showToast('Backup JSON copiat în clipboard');
      } catch {
        showToast('Nu s-a putut copia în clipboard');
      }
      return;
    }
    const iso = e.target.closest('[data-isolate]');
    if (iso) {
      state.enabledTypes = new Set([iso.dataset.isolate]);
      state.showEnterable = false;
      state.showStoryMissions = false;
      state.showSideMissions = false;
      saveState();
      applyMarkerFilters();
      renderCategoriesTab();
    }
  });

  els.zoomIn.addEventListener('click', () => map && map.zoomIn());
  els.zoomOut.addEventListener('click', () => map && map.zoomOut());
  els.resetView.addEventListener('click', () => {
    if (!map || !dataset) return;
    map.flyTo({
      center: [dataset.meta.initialLng, dataset.meta.initialLat],
      zoom: dataset.meta.initialZoom,
      speed: 1.3,
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== els.searchInput) {
      e.preventDefault();
      toggleSidebar(true);
      els.searchInput.focus();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleSidebar(true);
      els.searchInput.focus();
    } else if (e.key === 'Escape') {
      if (els.searchInput.value) {
        els.searchInput.value = '';
        handleSearch('');
      } else if (activePopup) {
        activePopup.remove();
        activePopup = null;
      }
    } else if (document.activeElement !== els.searchInput && document.activeElement?.tagName !== 'INPUT') {
      if (e.key.toLowerCase() === 'b') toggleSidebar();
      if (e.key.toLowerCase() === 'n') updateTileset(state.tileset === 'day' ? 'night' : 'day');
    }
  });
}

async function init() {
  loadGhConfig();

  const [dataRes, atlasRes, missionRes, entRes, stateRes] = await Promise.all([
    fetch('./data/leonida.json'),
    fetch('./data/atlas.json'),
    fetch('./data/missions.json'),
    fetch('./data/enterable.json'),
    fetch('./data/user-state.json', { cache: 'no-store' }).catch(() => null),
  ]);
  dataset = await dataRes.json();
  atlas = await atlasRes.json();
  missionData = await missionRes.json();
  enterableData = await entRes.json();

  for (const t of dataset.types) typeBySlug.set(t.slug, t);
  for (const r of dataset.regions) regionById.set(r.id, r);
  for (const m of dataset.markers) markerById.set(m.id, m);
  for (const m of missionData.missions) missionById.set(m.id, m);
  for (const b of enterableData.buildings) enterableById.set(b.id, b);

  allLeafSlugs = dataset.types.filter(t => t.parent !== null).map(t => t.slug);
  buildRegionIndex();
  loadLocalState();

  // Hydrate from repo data/user-state.json if newer than localStorage
  if (stateRes && stateRes.ok) {
    const repoState = await stateRes.json().catch(() => null);
    if (repoState && typeof repoState.updatedAt === 'number' && repoState.updatedAt > state.updatedAt) {
      applySerializedState(repoState);
      persistLocalOnly();
    }
  }

  // Also check live GitHub API if PAT is configured (bypasses GitHub Pages cache)
  if (ghConfig.token) {
    fetchRemoteGithubState().then(remote => {
      if (remote && remote.data && typeof remote.data.updatedAt === 'number' && remote.data.updatedAt > state.updatedAt) {
        applySerializedState(remote.data);
        persistLocalOnly();
        refreshMarkersSource();
        refreshRegionsSource();
        updateRegionVisibility();
        updateTileset(state.tileset, true);
        renderCategoriesTab();
        renderMissionsTab();
        renderRegionsTab();
        renderProgressTab();
        setSyncStatus('ok', 'Sincronizat');
      }
    }).catch(() => {});
  }

  renderCategoriesTab();
  renderMissionsTab();
  renderRegionsTab();
  renderProgressTab();
  updateStatsSummary();
  bindEvents();

  const regionGeo = buildRegionsGeoJSON();

  map = new maplibregl.Map({
    container: 'map',
    center: [dataset.meta.initialLng, dataset.meta.initialLat],
    zoom: dataset.meta.initialZoom,
    minZoom: dataset.meta.minZoom,
    maxZoom: dataset.meta.maxZoom,
    maxBounds: [[-1.55, -0.15], [0.15, 1.55]],
    renderWorldCopies: false,
    attributionControl: false,
    style: {
      version: 8,
      sprite: dataset.meta.spriteUrl,
      glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
      sources: {
        'tiles-day-src': {
          type: 'raster',
          scheme: 'xyz',
          tiles: [dataset.meta.tilesets[0]],
          tileSize: 256,
          bounds: dataset.meta.bounds,
        },
        'tiles-night-src': {
          type: 'raster',
          scheme: 'xyz',
          tiles: [dataset.meta.tilesets[1]],
          tileSize: 256,
          bounds: dataset.meta.bounds,
        },
        'regions-polygons': {
          type: 'geojson',
          data: regionGeo.polygons,
        },
        'regions-labels': {
          type: 'geojson',
          data: regionGeo.labels,
        },
        'fog-ocean': {
          type: 'geojson',
          data: regionGeo.oceanFog,
        },
        enterable: {
          type: 'geojson',
          data: buildEnterableGeoJSON(),
        },
        markers: {
          type: 'geojson',
          data: buildMarkersGeoJSON(),
        },
        missions: {
          type: 'geojson',
          data: buildMissionsGeoJSON(),
        },
      },
      layers: [
        {
          id: 'tiles-day',
          type: 'raster',
          source: 'tiles-day-src',
          layout: { visibility: state.tileset === 'day' ? 'visible' : 'none' },
        },
        {
          id: 'tiles-night',
          type: 'raster',
          source: 'tiles-night-src',
          layout: { visibility: state.tileset === 'night' ? 'visible' : 'none' },
        },
        {
          id: 'fog-ocean',
          type: 'fill',
          source: 'fog-ocean',
          paint: {
            'fill-color': '#2e91b0',
            'fill-opacity': 1,
          },
        },
        {
          id: 'fog-regions',
          type: 'fill',
          source: 'regions-polygons',
          filter: ['==', ['get', 'hidden'], 1],
          paint: {
            'fill-color': '#2e91b0',
            'fill-opacity': 1,
          },
        },
        {
          id: 'regions-line-county',
          type: 'line',
          source: 'regions-polygons',
          filter: ['all', ['==', ['get', 'depth'], 1], ['==', ['get', 'hidden'], 0], ['==', ['get', 'anyChildHidden'], 0]],
          paint: {
            'line-color': 'rgba(255, 255, 255, 0.65)',
            'line-width': 1.8,
            'line-dasharray': [4, 3],
          },
        },
        {
          id: 'regions-line-area',
          type: 'line',
          source: 'regions-polygons',
          filter: ['all', ['==', ['get', 'depth'], 2], ['==', ['get', 'hidden'], 0]],
          minzoom: 9.5,
          paint: {
            'line-color': 'rgba(148, 163, 184, 0.5)',
            'line-width': 1.2,
          },
        },
        {
          id: 'regions-line-district',
          type: 'line',
          source: 'regions-polygons',
          filter: ['all', ['>=', ['get', 'depth'], 3], ['==', ['get', 'hidden'], 0]],
          minzoom: 12.2,
          paint: {
            'line-color': 'rgba(148, 163, 184, 0.3)',
            'line-width': 0.9,
            'line-dasharray': [2, 2],
          },
        },
        {
          id: 'regions-label-county',
          type: 'symbol',
          source: 'regions-labels',
          filter: ['all', ['==', ['get', 'depth'], 1], ['==', ['get', 'hidden'], 0], ['==', ['get', 'allChildrenHidden'], 0]],
          maxzoom: 13.5,
          layout: {
            'text-field': ['get', 'title'],
            'text-font': ['Open Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 12, 16],
            'text-letter-spacing': 0.14,
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': 'rgba(255, 255, 255, 0.78)',
            'text-halo-color': 'rgba(0, 0, 0, 0.85)',
            'text-halo-width': 1.5,
          },
        },
        {
          id: 'regions-label-area',
          type: 'symbol',
          source: 'regions-labels',
          filter: ['all', ['==', ['get', 'depth'], 2], ['==', ['get', 'hidden'], 0]],
          minzoom: 10.5,
          maxzoom: 15,
          layout: {
            'text-field': ['get', 'title'],
            'text-font': ['Open Sans Semibold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 10, 14, 13],
            'text-max-width': 10,
          },
          paint: {
            'text-color': 'rgba(255, 255, 255, 0.86)',
            'text-halo-color': 'rgba(11, 14, 20, 0.85)',
            'text-halo-width': 1.4,
          },
        },
        {
          id: 'regions-label-district',
          type: 'symbol',
          source: 'regions-labels',
          filter: ['all', ['>=', ['get', 'depth'], 3], ['==', ['get', 'hidden'], 0]],
          minzoom: 13.2,
          layout: {
            'text-field': ['get', 'title'],
            'text-font': ['Open Sans Regular'],
            'text-size': 11,
            'text-max-width': 10,
          },
          paint: {
            'text-color': 'rgba(226, 232, 240, 0.74)',
            'text-halo-color': 'rgba(11, 14, 20, 0.85)',
            'text-halo-width': 1.2,
          },
        },
        {
          id: 'enterable-layer',
          type: 'symbol',
          source: 'enterable',
          layout: {
            'icon-image': 'ent-building',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.35, 12, 0.55, 15, 0.82],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: {
            'icon-opacity': ['case', ['==', ['get', 'completed'], 1], 0.3, 0.92],
          },
        },
        {
          id: 'markers-layer',
          type: 'symbol',
          source: 'markers',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 13, 0.82, 17, 1.05],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: {
            'icon-opacity': ['case', ['==', ['get', 'completed'], 1], 0.32, 1],
          },
        },
        {
          id: 'missions-layer',
          type: 'symbol',
          source: 'missions',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.52, 13, 0.78, 17, 1.0],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'text-field': ['step', ['zoom'], '', 11.8, ['get', 'label']],
            'text-font': ['Open Sans Bold'],
            'text-size': 10,
            'text-offset': [0, 1.45],
            'text-optional': true,
          },
          paint: {
            'icon-opacity': ['case', ['==', ['get', 'completed'], 1], 0.32, 1],
            'text-color': '#f8fafc',
            'text-halo-color': 'rgba(11, 14, 20, 0.92)',
            'text-halo-width': 1.4,
            'text-opacity': ['case', ['==', ['get', 'completed'], 1], 0.35, 1],
          },
        },
      ],
    },
  });

  map.on('load', () => {
    map.addImage('mission-story', createBadgeImage('#fbbf24', '#fffbeb', '★'), { pixelRatio: 2 });
    map.addImage('mission-ponr', createBadgeImage('#ff4d8d', '#ffffff', '!'), { pixelRatio: 2 });
    map.addImage('mission-side', createBadgeImage('#38bdf8', '#e0f2fe', '◆'), { pixelRatio: 2 });
    map.addImage('mission-missable', createBadgeImage('#c084fc', '#38bdf8', '◆'), { pixelRatio: 2 });
    map.addImage('ent-building', createBadgeImage('#2dd4bf', '#ccfbf1', '⌂', 'square'), { pixelRatio: 2 });

    updateTileset(state.tileset, true);
    updateRegionVisibility();
    applyMarkerFilters();

    const params = new URLSearchParams(location.search);
    const targetMission = params.get('mission');
    const targetMarker = params.get('marker');
    const targetBuilding = params.get('building');
    if (targetMission && missionById.has(targetMission)) {
      const m = missionById.get(targetMission);
      if (m.kind === 'story') state.showStoryMissions = true;
      else state.showSideMissions = true;
      state.enabledChapters.add(m.chapterIndex);
      applyMarkerFilters();
      renderCategoriesTab();
      openMissionPopup(m, true);
    } else if (targetBuilding && enterableById.has(targetBuilding)) {
      state.showEnterable = true;
      applyMarkerFilters();
      renderCategoriesTab();
      openEnterablePopup(enterableById.get(targetBuilding), true);
    } else if (targetMarker && markerById.has(targetMarker)) {
      const m = markerById.get(targetMarker);
      if (!state.enabledTypes.has(m.t)) {
        state.enabledTypes.add(m.t);
        applyMarkerFilters();
        renderCategoriesTab();
      }
      openMarkerPopup(m, true);
    }
  });

  map.on('click', 'missions-layer', (e) => {
    if (!e.features || !e.features.length) return;
    e.originalEvent._handledLayer = true;
    const m = missionById.get(String(e.features[0].properties.id));
    if (m) openMissionPopup(m, false);
  });

  map.on('click', 'markers-layer', (e) => {
    if (e.originalEvent._handledLayer) return;
    if (!e.features || !e.features.length) return;
    e.originalEvent._handledLayer = true;
    const m = markerById.get(String(e.features[0].properties.id));
    if (m) openMarkerPopup(m, false);
  });

  map.on('click', 'enterable-layer', (e) => {
    if (e.originalEvent._handledLayer) return;
    if (!e.features || !e.features.length) return;
    const b = enterableById.get(String(e.features[0].properties.id));
    if (b) openEnterablePopup(b, false);
  });

  for (const layerId of ['missions-layer', 'markers-layer', 'enterable-layer']) {
    map.on('mouseenter', layerId, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layerId, () => {
      map.getCanvas().style.cursor = '';
    });
  }

  map.on('mousemove', (e) => {
    els.hudCoords.textContent = `${e.lngLat.lat.toFixed(3)}, ${e.lngLat.lng.toFixed(3)}`;
  });

  map.on('zoom', () => {
    els.hudZoom.textContent = `Z${map.getZoom().toFixed(1)}`;
  });

  map.on('moveend', () => {
    const center = map.getCenter();
    let closest = null;
    let bestD = Infinity;
    for (const r of dataset.regions) {
      const d = getRegionDepth(r);
      if (d < 1 || d > 2 || isRegionEffectivelyHidden(r)) continue;
      const dist = Math.hypot(r.lng - center.lng, r.lat - center.lat);
      if (dist < bestD) {
        bestD = dist;
        closest = r;
      }
    }
    if (closest) els.hudRegion.textContent = closest.title;
  });
}

init().catch((err) => {
  console.error(err);
  els.statsSummary.textContent = 'Eroare la încărcarea datelor';
});

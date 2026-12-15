/**
 * SafeMe: Offline Rescue — Live Tactical Emergency Facilities Map & Offline Radar
 * - Auto-triggers on Earthquake Warning ("Simulasi Peringatan Gempa")
 * - Fetches live Hospital, Police, Fire, and SAR/Field coordinates via Overpass API (6000m)
 * - Caches POIs in localStorage (safeme_cached_pois) with Tamalanrea Makassar offline defaults
 * - Renders color-coded pins on Leaflet.js (online) and <canvas> Tactical Radar (offline)
 * - Computes nearest 4 facilities + draws guidance line ("Tarik Garis Arah") & copies coords
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});

  const CATEGORY_META = {
    hospital: { label: 'Rumah Sakit', icon: '🏥', color: '#EF4444' },
    police: { label: 'Polisi', icon: '🚓', color: '#3B82F6' },
    fire: { label: 'Damkar', icon: '🚒', color: '#F97316' },
    sar: { label: 'Tim SAR / Lapangan', icon: '⛺', color: '#22C55E' }
  };

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function toDeg(rad) {
    return (rad * 180) / Math.PI;
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function bearingDegrees(lat1, lng1, lat2, lng2) {
    const phi1 = toRad(lat1);
    const phi2 = toRad(lat2);
    const dLambda = toRad(lng2 - lng1);
    const y = Math.sin(dLambda) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function formatDistance(meters) {
    if (meters < 1000) return Math.round(meters) + ' m';
    return (meters / 1000).toFixed(2) + ' km';
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function classifyElement(tags) {
    if (!tags) return null;
    if (tags.amenity === 'hospital') return 'hospital';
    if (tags.amenity === 'police') return 'police';
    if (tags.amenity === 'fire_station') return 'fire';
    if (tags.emergency === 'assembly_point' || tags.leisure === 'pitch') return 'sar';
    return null;
  }

  function defaultNameFor(category) {
    if (category === 'hospital') return 'Fasilitas Kesehatan / Rumah Sakit';
    if (category === 'police') return 'Kantor / Pos Polisi';
    if (category === 'fire') return 'Pos Pemadam Kebakaran';
    return 'Titik Kumpul Terbuka / Lapangan Evakuasi';
  }

  async function fetchOverpassPois(lat, lng) {
    const query =
      '[out:json][timeout:10];(' +
      'nwr["amenity"="hospital"](around:6000,' + lat + ',' + lng + ');' +
      'nwr["amenity"="police"](around:6000,' + lat + ',' + lng + ');' +
      'nwr["amenity"="fire_station"](around:6000,' + lat + ',' + lng + ');' +
      'nwr["emergency"="assembly_point"](around:6000,' + lat + ',' + lng + ');' +
      'nwr["leisure"="pitch"](around:6000,' + lat + ',' + lng + ');' +
      ');out center 80;';

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? global.setTimeout(function () { controller.abort(); }, 10000) : null;

    try {
      const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller ? controller.signal : undefined
      });
      if (timer) global.clearTimeout(timer);
      if (!response.ok) throw new Error('Overpass HTTP ' + response.status);

      const json = await response.json();
      const elements = Array.isArray(json.elements) ? json.elements : [];
      const seen = new Set();
      const parsed = [];

      elements.forEach(function (el) {
        const category = classifyElement(el.tags);
        if (!category) return;
        const pLat = typeof el.lat === 'number' ? el.lat : el.center && el.center.lat;
        const pLng = typeof el.lon === 'number' ? el.lon : el.center && el.center.lon;
        if (typeof pLat !== 'number' || typeof pLng !== 'number') return;

        const rawName = (el.tags && (el.tags.name || el.tags['name:id'] || el.tags.operator)) || defaultNameFor(category);
        const dedupeKey = category + '|' + rawName.toLowerCase() + '|' + pLat.toFixed(3) + ',' + pLng.toFixed(3);
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);

        parsed.push({
          id: 'osm-' + el.type + '-' + el.id,
          name: rawName,
          category: category,
          categoryLabel: CATEGORY_META[category].label,
          lat: Number(pLat.toFixed(5)),
          lng: Number(pLng.toFixed(5)),
          source: 'OpenStreetMap Overpass API'
        });
      });

      if (!parsed.length) {
        throw new Error('Overpass returned zero facilities for this area.');
      }

      // Sort by nearest distance and cap at 60 items for fast offline caching
      parsed.sort(function (a, b) {
        return haversineMeters(lat, lng, a.lat, a.lng) - haversineMeters(lat, lng, b.lat, b.lng);
      });

      const trimmed = parsed.slice(0, 60);
      const cachePayload = {
        fetchedAt: new Date().toISOString(),
        centerLat: lat,
        centerLng: lng,
        source: 'Live Overpass API (Radius 6 km)',
        items: trimmed
      };
      SafeMe.storage.saveCachedPois(cachePayload);
      return { ok: true, payload: cachePayload };
    } catch (err) {
      if (timer) global.clearTimeout(timer);
      return { ok: false, error: err && err.message ? err.message : 'Overpass unavailable' };
    }
  }

  function computeNearestByCategory(userLat, userLng, items) {
    const categories = ['hospital', 'police', 'fire', 'sar'];
    const nearest = {};

    categories.forEach(function (cat) {
      let best = null;
      let bestDist = Infinity;
      items.forEach(function (poi) {
        if (poi.category !== cat) return;
        const d = haversineMeters(userLat, userLng, poi.lat, poi.lng);
        if (d < bestDist) {
          bestDist = d;
          best = Object.assign({}, poi, { distanceMeters: d });
        }
      });
      if (best) nearest[cat] = best;
    });

    return nearest;
  }

  function initEmergencyMap(options) {
    const opts = options || {};
    const sectionEl = document.getElementById('emergency-map-section');
    const alertBannerEl = document.getElementById('quake-alert-banner');
    const alertBannerMsgEl = document.getElementById('quake-alert-msg');
    const alertDismissBtn = document.getElementById('quake-alert-dismiss');
    const heroQuakeBtn = document.getElementById('hero-quake-btn');

    const mapStatusEl = document.getElementById('map-source-status');
    const userGpsLabelEl = document.getElementById('map-user-gps');
    const refreshOverpassBtn = document.getElementById('map-refresh-btn');
    const viewModeToggleBtn = document.getElementById('map-view-toggle');
    const filterButtons = document.querySelectorAll('[data-map-filter]');

    const leafletWrap = document.getElementById('tactical-leaflet-map');
    const radarWrap = document.getElementById('offline-radar-wrap');
    const radarCanvas = document.getElementById('offline-radar-canvas');

    const nearestGridEl = document.getElementById('nearest-facilities-grid');
    const detailCardEl = document.getElementById('selected-facility-card');
    const detailFeedbackEl = document.getElementById('map-feedback');

    if (!sectionEl) return null;

    const cached = SafeMe.storage.getCachedPois();
    const state = {
      userLat: cached.centerLat || -5.1342,
      userLng: cached.centerLng || 119.4895,
      coordSource: 'Tamalanrea Makassar (Default Offline)',
      pois: cached.items || SafeMe.storage.DEFAULT_EMERGENCY_POIS,
      dataSourceLabel: cached.source || 'Offline Preloaded (Tamalanrea Indah, Makassar)',
      filter: 'all',
      selectedPoi: null,
      guidancePoi: null,
      forceOfflineRadar: false,
      leafletMap: null,
      leafletMarkersLayer: null,
      leafletUserLayer: null,
      leafletLineLayer: null,
      radarPoints: []
    };

    function showMapFeedback(msg, kind) {
      if (!detailFeedbackEl) return;
      detailFeedbackEl.textContent = msg;
      detailFeedbackEl.className = 'status-banner is-visible is-' + (kind || 'warn');
    }

    function canUseLeaflet() {
      return !state.forceOfflineRadar && navigator.onLine !== false && typeof global.L !== 'undefined' && leafletWrap;
    }

    function ensureLeafletInitialized() {
      if (!canUseLeaflet() || state.leafletMap) return;
      state.leafletMap = global.L.map(leafletWrap, { zoomControl: true }).setView(
        [state.userLat, state.userLng],
        14
      );
      global.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(state.leafletMap);

      state.leafletMarkersLayer = global.L.layerGroup().addTo(state.leafletMap);
      state.leafletUserLayer = global.L.layerGroup().addTo(state.leafletMap);
      state.leafletLineLayer = global.L.layerGroup().addTo(state.leafletMap);
    }

    function filteredPois() {
      return state.pois
        .filter(function (p) {
          return state.filter === 'all' || p.category === state.filter;
        })
        .map(function (p) {
          return Object.assign({}, p, {
            distanceMeters: haversineMeters(state.userLat, state.userLng, p.lat, p.lng),
            bearingDeg: bearingDegrees(state.userLat, state.userLng, p.lat, p.lng)
          });
        })
        .sort(function (a, b) {
          return a.distanceMeters - b.distanceMeters;
        });
    }

    function copyCoordinates(poi) {
      const text = poi.lat.toFixed(5) + ', ' + poi.lng.toFixed(5);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          function () {
            showMapFeedback('Koordinat ' + poi.name + ' (' + text + ') disalin ke clipboard.', 'success');
          },
          function () {
            showMapFeedback('Koordinat: ' + text + ' (salin manual).', 'warn');
          }
        );
      } else {
        showMapFeedback('Koordinat: ' + text, 'warn');
      }
    }

    function drawGuidanceLineTo(poi) {
      state.selectedPoi = poi;
      state.guidancePoi = poi;
      renderSelectedCard();
      renderMapAndRadar();

      if (state.leafletMap && canUseLeaflet()) {
        const bounds = global.L.latLngBounds([
          [state.userLat, state.userLng],
          [poi.lat, poi.lng]
        ]);
        state.leafletMap.fitBounds(bounds, { padding: [45, 45] });
      }

      if (typeof opts.onSelectDestination === 'function') {
        opts.onSelectDestination(poi);
      }
      showMapFeedback(
        'Garis arah ditarik ke ' + poi.name + ' (' + formatDistance(haversineMeters(state.userLat, state.userLng, poi.lat, poi.lng)) + ', ' + Math.round(bearingDegrees(state.userLat, state.userLng, poi.lat, poi.lng)) + '°).',
        'success'
      );
    }

    function renderSelectedCard() {
      if (!detailCardEl) return;
      const poi = state.selectedPoi;
      if (!poi) {
        detailCardEl.innerHTML =
          '<div class="gps-meta">Klik pin fasilitas di peta/radar atau pilih kartu di "Akses Darurat Terdekat" untuk melihat koordinat akurat dan menarik garis arah.</div>';
        return;
      }

      const meta = CATEGORY_META[poi.category] || CATEGORY_META.sar;
      const dist = haversineMeters(state.userLat, state.userLng, poi.lat, poi.lng);
      const brg = Math.round(bearingDegrees(state.userLat, state.userLng, poi.lat, poi.lng));
      const isGuiding = state.guidancePoi && state.guidancePoi.id === poi.id;

      detailCardEl.innerHTML =
        '<div style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:12px; align-items:flex-start;">' +
        '<div>' +
        '<span class="tag" style="border-color:' + meta.color + '; color:#F8FAFC;">' + meta.icon + ' ' + escapeHtml(meta.label) + '</span>' +
        '<h3 style="margin:8px 0 4px; font-size:1.18rem;">' + escapeHtml(poi.name) + '</h3>' +
        '<div class="gps-coords">' + poi.lat.toFixed(5) + ', ' + poi.lng.toFixed(5) + '</div>' +
        '<div class="gps-meta">Jarak: <strong>' + formatDistance(dist) + '</strong> • Bearing: <strong>' + brg + '°</strong> • ' + escapeHtml(poi.source || 'Cached') + '</div>' +
        '</div>' +
        '<div style="display:flex; flex-wrap:wrap; gap:8px;">' +
        '<button type="button" id="selected-guide-btn" class="btn btn-primary btn-sm">' +
        (isGuiding ? 'Garis Arah Aktif ✓' : 'Tarik Garis Arah') +
        '</button>' +
        '<button type="button" id="selected-copy-btn" class="btn btn-secondary btn-sm">Salin Koordinat</button>' +
        '</div>' +
        '</div>';

      detailCardEl.querySelector('#selected-guide-btn').addEventListener('click', function () {
        drawGuidanceLineTo(poi);
      });
      detailCardEl.querySelector('#selected-copy-btn').addEventListener('click', function () {
        copyCoordinates(poi);
      });
    }

    function renderNearestStrip() {
      if (!nearestGridEl) return;
      const nearest = computeNearestByCategory(state.userLat, state.userLng, state.pois);
      const order = ['hospital', 'police', 'fire', 'sar'];

      nearestGridEl.innerHTML = '';
      order.forEach(function (cat) {
        const meta = CATEGORY_META[cat];
        const poi = nearest[cat];
        const card = document.createElement('article');
        card.className = 'glass-subpanel nearest-card';
        card.style.borderLeft = '4px solid ' + meta.color;

        if (!poi) {
          card.innerHTML =
            '<div class="nearest-cat">' + meta.icon + ' ' + escapeHtml(meta.label) + '</div>' +
            '<div class="gps-meta">Tidak ditemukan di radius 6 km.</div>';
          nearestGridEl.appendChild(card);
          return;
        }

        card.innerHTML =
          '<div class="nearest-cat">' + meta.icon + ' ' + escapeHtml(meta.label) + '</div>' +
          '<strong class="nearest-name">' + escapeHtml(poi.name) + '</strong>' +
          '<div class="gps-coords" style="font-size:0.78rem;">' + poi.lat.toFixed(5) + ', ' + poi.lng.toFixed(5) + '</div>' +
          '<div class="nearest-foot">' +
          '<span class="tag tag-olive">' + formatDistance(poi.distanceMeters) + '</span>' +
          '<div style="display:flex; gap:6px;">' +
          '<button type="button" class="btn btn-primary btn-sm" data-near-guide="' + escapeHtml(poi.id) + '">Tarik Garis Arah</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-near-copy="' + escapeHtml(poi.id) + '">Salin</button>' +
          '</div>' +
          '</div>';

        card.querySelector('[data-near-guide]').addEventListener('click', function () {
          drawGuidanceLineTo(poi);
        });
        card.querySelector('[data-near-copy]').addEventListener('click', function () {
          copyCoordinates(poi);
        });

        nearestGridEl.appendChild(card);
      });
    }

    function renderOfflineRadar(pois) {
      if (!radarCanvas) return;
      const ctx = radarCanvas.getContext('2d');
      const w = radarCanvas.width;
      const h = radarCanvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const maxRadiusPx = Math.min(cx, cy) - 26;
      const maxRangeMeters = 6500;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#050912';
      ctx.fillRect(0, 0, w, h);

      // Range rings (2km, 4km, 6km)
      [2000, 4000, 6000].forEach(function (meters) {
        const r = (meters / maxRangeMeters) * maxRadiusPx;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(156, 163, 107, 0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#94A3B8';
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText(meters / 1000 + ' km', cx + 4, cy - r + 12);
      });

      // Crosshairs & Cardinal Labels
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.moveTo(cx, 12);
      ctx.lineTo(cx, h - 12);
      ctx.moveTo(12, cy);
      ctx.lineTo(w - 12, cy);
      ctx.stroke();

      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.fillText('N', cx - 4, 18);
      ctx.fillText('S', cx - 4, h - 8);
      ctx.fillText('E', w - 18, cy + 4);
      ctx.fillText('W', 8, cy + 4);

      state.radarPoints = [];

      function toCanvasXY(poi) {
        const dist = Math.min(maxRangeMeters, haversineMeters(state.userLat, state.userLng, poi.lat, poi.lng));
        const brgRad = toRad(bearingDegrees(state.userLat, state.userLng, poi.lat, poi.lng));
        const r = (dist / maxRangeMeters) * maxRadiusPx;
        return {
          x: cx + Math.sin(brgRad) * r,
          y: cy - Math.cos(brgRad) * r
        };
      }

      // Draw guidance line first if active
      if (state.guidancePoi) {
        const gPt = toCanvasXY(state.guidancePoi);
        ctx.save();
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = '#22D3EE';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(gPt.x, gPt.y);
        ctx.stroke();
        ctx.restore();
      }

      // Draw facility dots
      pois.forEach(function (poi) {
        const pt = toCanvasXY(poi);
        const meta = CATEGORY_META[poi.category] || CATEGORY_META.sar;
        const isSelected = state.selectedPoi && state.selectedPoi.id === poi.id;

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSelected ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = meta.color;
        ctx.fill();
        ctx.lineWidth = isSelected ? 2.5 : 1.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        ctx.fillStyle = '#F1F5F9';
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText(poi.name.slice(0, 22), pt.x + 9, pt.y + 3);

        state.radarPoints.push({ poi: poi, x: pt.x, y: pt.y });
      });

      // Pulsing Cyan User GPS Center
      ctx.beginPath();
      ctx.arc(cx, cy, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(6, 182, 212, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#06B6D4';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
    }

    function renderLeaflet(pois) {
      ensureLeafletInitialized();
      if (!state.leafletMap) return;

      state.leafletMarkersLayer.clearLayers();
      state.leafletUserLayer.clearLayers();
      state.leafletLineLayer.clearLayers();

      // Pulsing Cyan User GPS pin
      const userIcon = global.L.divIcon({
        className: 'user-gps-marker-wrap',
        html: '<span class="user-gps-pulse"></span>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      global.L.marker([state.userLat, state.userLng], { icon: userIcon })
        .bindPopup('<strong>Posisi GPS Anda</strong><br>' + state.userLat.toFixed(5) + ', ' + state.userLng.toFixed(5))
        .addTo(state.leafletUserLayer);

      // Facility color-coded markers
      pois.forEach(function (poi) {
        const meta = CATEGORY_META[poi.category] || CATEGORY_META.sar;
        const marker = global.L.circleMarker([poi.lat, poi.lng], {
          radius: 9,
          fillColor: meta.color,
          color: '#FFFFFF',
          weight: 2,
          opacity: 1,
          fillOpacity: 0.92
        });

        const popupNode = document.createElement('div');
        popupNode.style.minWidth = '200px';
        popupNode.innerHTML =
          '<strong>' + meta.icon + ' ' + escapeHtml(poi.name) + '</strong><br>' +
          '<span style="font-size:12px;">' + poi.lat.toFixed(5) + ', ' + poi.lng.toFixed(5) + '</span><br>' +
          '<span style="font-size:12px;">Jarak: <b>' + formatDistance(poi.distanceMeters) + '</b></span><br>' +
          '<div style="display:flex; gap:6px; margin-top:8px;">' +
          '<button type="button" class="popup-guide-btn" style="padding:4px 8px; border-radius:6px; border:none; background:#E86F52; color:#070B14; font-weight:700; cursor:pointer;">Tarik Garis Arah</button>' +
          '<button type="button" class="popup-copy-btn" style="padding:4px 8px; border-radius:6px; border:1px solid #94A3B8; background:#0F172A; color:#F8FAFC; font-weight:600; cursor:pointer;">Salin Koordinat</button>' +
          '</div>';

        popupNode.querySelector('.popup-guide-btn').addEventListener('click', function () {
          drawGuidanceLineTo(poi);
        });
        popupNode.querySelector('.popup-copy-btn').addEventListener('click', function () {
          copyCoordinates(poi);
        });

        marker.bindPopup(popupNode);
        marker.on('click', function () {
          state.selectedPoi = poi;
          renderSelectedCard();
        });
        marker.addTo(state.leafletMarkersLayer);
      });

      // Guidance line if active
      if (state.guidancePoi) {
        global.L.polyline(
          [
            [state.userLat, state.userLng],
            [state.guidancePoi.lat, state.guidancePoi.lng]
          ],
          {
            color: '#06B6D4',
            weight: 4,
            dashArray: '8, 6',
            opacity: 0.95
          }
        ).addTo(state.leafletLineLayer);
      }
    }

    function renderMapAndRadar() {
      const pois = filteredPois();
      const useLeaflet = canUseLeaflet();

      if (leafletWrap) leafletWrap.hidden = !useLeaflet;
      if (radarWrap) radarWrap.hidden = useLeaflet;

      if (viewModeToggleBtn) {
        viewModeToggleBtn.textContent = useLeaflet ? 'Switch to Offline Radar' : 'Switch to Online Leaflet Map';
      }

      if (mapStatusEl) {
        mapStatusEl.textContent =
          (useLeaflet ? 'Leaflet Online Map' : 'Offline Tactical Radar (<canvas>)') +
          ' • ' +
          state.dataSourceLabel +
          ' (' +
          pois.length +
          ' titik)';
      }

      if (userGpsLabelEl) {
        userGpsLabelEl.textContent =
          state.userLat.toFixed(5) + ', ' + state.userLng.toFixed(5) + ' (' + state.coordSource + ')';
      }

      if (useLeaflet) {
        renderLeaflet(pois);
        global.setTimeout(function () {
          if (state.leafletMap) state.leafletMap.invalidateSize();
        }, 60);
      } else {
        renderOfflineRadar(pois);
      }

      renderNearestStrip();
      renderSelectedCard();
    }

    async function refreshPoisFromOverpass() {
      if (navigator.onLine === false) {
        const fallback = SafeMe.storage.getCachedPois();
        state.pois = fallback.items;
        state.dataSourceLabel = 'Offline Cached Coordinates (No Internet)';
        renderMapAndRadar();
        showMapFeedback('Mode Offline: menggunakan koordinat fasilitas yang tersimpan di localStorage (safeme_cached_pois).', 'warn');
        return;
      }

      if (refreshOverpassBtn) {
        refreshOverpassBtn.disabled = true;
        refreshOverpassBtn.textContent = 'Mengambil Data Overpass...';
      }

      const res = await fetchOverpassPois(state.userLat, state.userLng);
      if (refreshOverpassBtn) {
        refreshOverpassBtn.disabled = false;
        refreshOverpassBtn.textContent = 'Refresh Overpass API (6 km)';
      }

      if (res.ok) {
        state.pois = res.payload.items;
        state.dataSourceLabel = res.payload.source;
        renderMapAndRadar();
        showMapFeedback('Berhasil mengambil ' + res.payload.items.length + ' koordinat asli dari OpenStreetMap Overpass API & disimpan offline.', 'success');
      } else {
        const cachedFallback = SafeMe.storage.getCachedPois();
        state.pois = cachedFallback.items;
        state.dataSourceLabel = 'Offline Fallback / Cached (' + res.error + ')';
        renderMapAndRadar();
        showMapFeedback('Overpass tidak terjangkau — memakai cache/fallback Tamalanrea Makassar di localStorage.', 'warn');
      }
    }

    function setUserPosition(lat, lng, sourceLabel) {
      state.userLat = lat;
      state.userLng = lng;
      state.coordSource = sourceLabel || 'GPS';
      if (state.leafletMap && canUseLeaflet()) {
        state.leafletMap.setView([lat, lng], 14);
      }
      renderMapAndRadar();
    }

    function triggerEarthquakeWarning(customMessage) {
      sectionEl.hidden = false;
      sectionEl.classList.add('is-alert-active');

      if (alertBannerEl) {
        alertBannerEl.hidden = false;
      }
      if (alertBannerMsgEl) {
        alertBannerMsgEl.textContent =
          customMessage ||
          'PERINGATAN GEMPA AKTIF: Mengunci koordinat GPS akurasi tinggi, membuka Peta Fasilitas Darurat terdekat, dan menyiapkan Last-Second Beacon!';
      }

      sectionEl.scrollIntoView({ behavior: 'smooth', block: 'start' });

      if (navigator.geolocation) {
        showMapFeedback('Mengunci posisi GPS presisi tinggi (navigator.geolocation)...', 'warn');
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            const acc = pos.coords.accuracy ? '±' + Math.round(pos.coords.accuracy) + 'm' : 'high-acc';
            setUserPosition(lat, lng, 'Hardware GNSS (' + acc + ')');
            if (typeof opts.onGpsLocked === 'function') {
              opts.onGpsLocked(lat, lng, 'Hardware GNSS (' + acc + ')');
            }
            refreshPoisFromOverpass();
          },
          function () {
            setUserPosition(-5.1342, 119.4895, 'Fallback Tamalanrea Indah, Makassar');
            if (typeof opts.onGpsLocked === 'function') {
              opts.onGpsLocked(-5.1342, 119.4895, 'Fallback Tamalanrea Indah, Makassar');
            }
            refreshPoisFromOverpass();
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
        );
      } else {
        setUserPosition(-5.1342, 119.4895, 'Fallback Tamalanrea Indah, Makassar');
        refreshPoisFromOverpass();
      }
    }

    // Filter pills
    filterButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.filter = btn.getAttribute('data-map-filter') || 'all';
        filterButtons.forEach(function (b) {
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        renderMapAndRadar();
      });
    });

    if (viewModeToggleBtn) {
      viewModeToggleBtn.addEventListener('click', function () {
        state.forceOfflineRadar = !state.forceOfflineRadar;
        renderMapAndRadar();
      });
    }

    if (refreshOverpassBtn) {
      refreshOverpassBtn.addEventListener('click', refreshPoisFromOverpass);
    }

    if (alertDismissBtn && alertBannerEl) {
      alertDismissBtn.addEventListener('click', function () {
        alertBannerEl.hidden = true;
      });
    }

    if (heroQuakeBtn) {
      heroQuakeBtn.addEventListener('click', function () {
        triggerEarthquakeWarning();
        if (typeof opts.onEarthquakeTriggered === 'function') {
          opts.onEarthquakeTriggered();
        }
      });
    }

    // Click handler on Offline Radar canvas to select nearest dot
    if (radarCanvas) {
      radarCanvas.addEventListener('click', function (e) {
        const rect = radarCanvas.getBoundingClientRect();
        const scaleX = radarCanvas.width / Math.max(1, rect.width);
        const scaleY = radarCanvas.height / Math.max(1, rect.height);
        const clickX = (e.clientX - rect.left) * scaleX;
        const clickY = (e.clientY - rect.top) * scaleY;

        let closest = null;
        let closestDist = 18;
        state.radarPoints.forEach(function (pt) {
          const d = Math.hypot(pt.x - clickX, pt.y - clickY);
          if (d < closestDist) {
            closestDist = d;
            closest = pt.poi;
          }
        });

        if (closest) {
          state.selectedPoi = closest;
          renderSelectedCard();
          renderOfflineRadar(filteredPois());
        }
      });
    }

    // Initial render of pre-loaded / cached POIs
    renderMapAndRadar();

    return {
      triggerEarthquakeWarning,
      setUserPosition,
      refreshPoisFromOverpass,
      computeNearestByCategory
    };
  }

  SafeMe.emergencyMap = {
    initEmergencyMap,
    haversineMeters,
    bearingDegrees,
    computeNearestByCategory,
    CATEGORY_META
  };
})(window);

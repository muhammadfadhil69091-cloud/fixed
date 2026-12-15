/**
 * SafeMe: Offline Rescue — Versioned localStorage Data Layer
 * Persists Unified Emergency Profile, Safe Zones, Cached Emergency POIs,
 * Products/SDK Tiers, Microblog Updates, and Incoming SOS Packets.
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});

  const KEYS = Object.freeze({
    PRODUCTS: 'safeme_products_v1',
    POSTS: 'safeme_posts_v1',
    SOS_QUEUE: 'safeme_sos_queue_v1',
    ADMIN_SESSION: 'safeme_admin_session_v1',
    PROFILE: 'safeme_profile_v2',
    SAFE_ZONES: 'safeme_safe_zones_v1',
    OLED_MODE: 'safeme_oled_mode_v1',
    CACHED_POIS: 'safeme_cached_pois'
  });

  const DEFAULT_PROFILE = {
    victimCount: '1 Orang',
    emergencyNeeds: 'Terjebak Reruntuhan',
    bloodType: 'O+',
    medicalNotes: 'Tidak ada alergi obat',
    familyContact: '112'
  };

  // Accurate pre-loaded offline fallback coordinates around Tamalanrea Indah, Makassar
  const DEFAULT_EMERGENCY_POIS = [
    {
      id: 'poi-wahidin',
      name: 'RSUP Dr. Wahidin Sudirohusodo',
      category: 'hospital',
      categoryLabel: 'Rumah Sakit',
      lat: -5.1342,
      lng: 119.4939,
      source: 'Offline Preloaded (Makassar)'
    },
    {
      id: 'poi-polsek-tamalanrea',
      name: 'Polsek Tamalanrea',
      category: 'police',
      categoryLabel: 'Polisi',
      lat: -5.1408,
      lng: 119.5037,
      source: 'Offline Preloaded (Makassar)'
    },
    {
      id: 'poi-damkar-unhas',
      name: 'Posko Damkar Unhas',
      category: 'fire',
      categoryLabel: 'Damkar',
      lat: -5.1332,
      lng: 119.4866,
      source: 'Offline Preloaded (Makassar)'
    },
    {
      id: 'poi-basarnas-mks',
      name: 'Kantor SAR Makassar',
      category: 'sar',
      categoryLabel: 'Tim SAR / Lapangan',
      lat: -5.0721,
      lng: 119.5435,
      source: 'Offline Preloaded (Makassar)'
    },
    {
      id: 'poi-lapangan-unhas',
      name: 'Lapangan Upacara Unhas (Titik Kumpul Terbuka)',
      category: 'sar',
      categoryLabel: 'Tim SAR / Lapangan',
      lat: -5.1325,
      lng: 119.4882,
      source: 'Offline Preloaded (Makassar)'
    }
  ];

  const DEFAULT_SAFE_ZONES = [
    {
      id: 'zone-lapangan-unhas',
      name: 'Lapangan Upacara Unhas (Titik Kumpul Terbuka)',
      category: 'Titik Kumpul Terbuka',
      lat: -5.1325,
      lng: 119.4882,
      custom: false
    },
    {
      id: 'zone-wahidin',
      name: 'RSUP Dr. Wahidin Sudirohusodo',
      category: 'Rumah Sakit Rujukan',
      lat: -5.1342,
      lng: 119.4939,
      custom: false
    },
    {
      id: 'zone-karebosi',
      name: 'Lapangan Karebosi - Titik Kumpul Utama',
      category: 'Titik Kumpul Terbuka',
      lat: -5.1336,
      lng: 119.4124,
      custom: false
    },
    {
      id: 'zone-bpbd',
      name: 'Posko Induk BPBD Makassar',
      category: 'Komando SAR & Logistik',
      lat: -5.1469,
      lng: 119.4335,
      custom: false
    }
  ];

  const DEFAULT_PRODUCTS = [
    {
      id: 'prod-citizen-free',
      name: 'SafeMe Citizen App — Free',
      tier: 'B2C Public',
      priceLabel: 'Free Forever',
      summary: 'Offline Emergency Blackbox with auto-triggered nearest facilities map, 1-tap SMS fallback, offline safe-zone compass, 3200 Hz whistle, and medical QR.',
      features: [
        'Auto-open nearest Hospitals, Police, Damkar & SAR coordinates on quake alert',
        '1-tap SMS Darurat URI over basic 2G signal without mobile data',
        'Offline GPS & compass navigator with cached Overpass coordinates'
      ],
      specs: 'iOS 14+ & Android 8+ | Works offline via local cache | Zero tracking',
      highlighted: false
    },
    {
      id: 'prod-partner-sdk',
      name: 'SafeMe Partner SDK — Institutions',
      tier: 'Partner Embed (< 2MB)',
      priceLabel: 'Institutional License',
      summary: 'Embeds into weather, local news, campus, and municipal apps to fire a last-second seismic beacon before cell towers fail.',
      features: [
        'Under 2MB binary footprint with near-zero idle battery drain',
        'Captures GPS & custom rescue profile in 5–15s P-wave window',
        'Signed offline advisory verification to prevent evacuation hoaxes'
      ],
      specs: 'Android AAR & iOS XCFramework | < 1.8 MB | Offline SQLite queue',
      highlighted: true
    },
    {
      id: 'prod-enterprise-command',
      name: 'SafeMe Enterprise Command — B2B',
      tier: 'SAR, Mining & Insurers',
      priceLabel: 'Custom Deployment',
      summary: 'Operational Safety & Incident Command table for SAR/BPBD teams, mining sites, high-rises, and emergency dispatchers.',
      features: [
        'Tactical queue of custom victim counts, medical IDs & needs',
        'Coordinate pin verification & incident resolution tracking',
        'Post-blackout compliance logs and zero-backend resilience'
      ],
      specs: 'Browser Command Console | Real-time localStorage & relay sync',
      highlighted: false
    }
  ];

  const DEFAULT_POSTS = [
    {
      id: 'post-last-second-beacon',
      title: 'Why the 5–15 Second Window Before Tower Failure Decides Survival',
      category: 'SDK Release',
      publishedAt: '2026-12-10',
      author: 'SafeMe Field Engineering',
      summary: 'SafeMe Partner SDK (< 2MB) transmits GPS, victim count, and medical needs before overloaded base stations drop.',
      body: 'During major earthquakes, cellular base stations rarely fail instantaneously—they saturate or lose grid power 5 to 30 seconds after the first shock. SafeMe pre-caches the user’s medical profile and nearest emergency coordinates locally so the SDK fires a tiny burst packet automatically before falling back to 2G SMS and offline radar/compass modes.'
    },
    {
      id: 'post-offline-compass-evac',
      title: 'Cached Overpass Coordinates + Haversine Radar in Total Blackouts',
      category: 'Field Protocol',
      publishedAt: '2026-12-01',
      author: 'SAR Navigation Unit',
      summary: 'Real hospital, police, fire station, and open-field coordinates are cached locally so guidance lines still work when internet dies.',
      body: 'Online tile maps fail the moment data networks go down. SafeMe fetches real OpenStreetMap Overpass facility coordinates while online and caches them under safeme_cached_pois, allowing instant Haversine nearest-facility calculation and an offline Tactical Radar guidance vector with zero tile downloads.'
    },
    {
      id: 'post-rubble-acoustic-qr',
      title: '3200 Hz Rubble Whistle & Medical QR Cards for Silent Rescue',
      category: 'Preparedness',
      publishedAt: '2026-11-18',
      author: 'Community Resilience Desk',
      summary: 'Combining human-audible 3200 Hz acoustic beacons with offline QR medical cards helps SAR triage trapped groups faster.',
      body: 'Shouting under debris exhausts oxygen rapidly. A synthesized 3200 Hz rescue whistle cuts through ambient rubble noise, while a high-contrast offline QR & Identity Card displays exact headcount, blood type, allergies, and specific needs to first responders on scene.'
    }
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function safeRead(key) {
    try {
      const raw = global.localStorage.getItem(key);
      if (raw === null) {
        return { ok: true, missing: true, data: null };
      }
      return { ok: true, missing: false, data: JSON.parse(raw) };
    } catch (err) {
      return { ok: false, missing: false, data: null, error: err && err.message ? err.message : 'Unable to read localStorage.' };
    }
  }

  function safeWrite(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Unable to write to localStorage.' };
    }
  }

  function ensureSeeded() {
    const seeds = [
      [KEYS.PRODUCTS, DEFAULT_PRODUCTS],
      [KEYS.POSTS, DEFAULT_POSTS],
      [KEYS.SOS_QUEUE, []],
      [KEYS.SAFE_ZONES, DEFAULT_SAFE_ZONES]
    ];

    for (let i = 0; i < seeds.length; i++) {
      const key = seeds[i][0];
      const fallback = seeds[i][1];
      const res = safeRead(key);
      if (!res.ok) return res;
      if (res.missing || !Array.isArray(res.data)) {
        const wr = safeWrite(key, clone(fallback));
        if (!wr.ok) return wr;
      }
    }

    const profRes = safeRead(KEYS.PROFILE);
    if (!profRes.ok) return profRes;
    if (profRes.missing || !profRes.data || typeof profRes.data !== 'object') {
      const wrProf = safeWrite(KEYS.PROFILE, clone(DEFAULT_PROFILE));
      if (!wrProf.ok) return wrProf;
    }

    const poiRes = safeRead(KEYS.CACHED_POIS);
    if (!poiRes.ok) return poiRes;
    if (poiRes.missing || !poiRes.data || !Array.isArray(poiRes.data.items) || !poiRes.data.items.length) {
      const wrPois = safeWrite(KEYS.CACHED_POIS, {
        fetchedAt: null,
        centerLat: -5.1342,
        centerLng: 119.4895,
        source: 'Offline Preloaded (Tamalanrea Indah, Makassar)',
        items: clone(DEFAULT_EMERGENCY_POIS)
      });
      if (!wrPois.ok) return wrPois;
    }

    return { ok: true };
  }

  function getCachedPois() {
    const seed = ensureSeeded();
    if (!seed.ok) {
      return {
        ok: false,
        centerLat: -5.1342,
        centerLng: 119.4895,
        source: 'Offline Preloaded (Makassar)',
        items: clone(DEFAULT_EMERGENCY_POIS)
      };
    }
    const res = safeRead(KEYS.CACHED_POIS);
    if (!res.ok || !res.data || !Array.isArray(res.data.items)) {
      return {
        ok: false,
        centerLat: -5.1342,
        centerLng: 119.4895,
        source: 'Offline Preloaded (Makassar)',
        items: clone(DEFAULT_EMERGENCY_POIS)
      };
    }
    return Object.assign({ ok: true }, res.data);
  }

  function saveCachedPois(payload) {
    return safeWrite(KEYS.CACHED_POIS, payload);
  }

  function getProfile() {
    const seed = ensureSeeded();
    if (!seed.ok) return clone(DEFAULT_PROFILE);
    const res = safeRead(KEYS.PROFILE);
    if (!res.ok || !res.data) return clone(DEFAULT_PROFILE);
    return Object.assign({}, DEFAULT_PROFILE, res.data);
  }

  function saveProfile(profile) {
    return safeWrite(KEYS.PROFILE, Object.assign({}, DEFAULT_PROFILE, profile));
  }

  function getSafeZones() {
    const seed = ensureSeeded();
    if (!seed.ok) return { ok: false, items: clone(DEFAULT_SAFE_ZONES), error: seed.error };
    const res = safeRead(KEYS.SAFE_ZONES);
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, items: clone(DEFAULT_SAFE_ZONES), error: res.error || 'Corrupt safe zones.' };
    }
    return { ok: true, items: res.data };
  }

  function saveSafeZones(items) {
    return safeWrite(KEYS.SAFE_ZONES, items);
  }

  function getProducts() {
    const seed = ensureSeeded();
    if (!seed.ok) return { ok: false, items: [], error: seed.error };
    const res = safeRead(KEYS.PRODUCTS);
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, items: [], error: res.error || 'Corrupt products data.' };
    }
    return { ok: true, items: res.data };
  }

  function saveProducts(items) {
    return safeWrite(KEYS.PRODUCTS, items);
  }

  function getPosts() {
    const seed = ensureSeeded();
    if (!seed.ok) return { ok: false, items: [], error: seed.error };
    const res = safeRead(KEYS.POSTS);
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, items: [], error: res.error || 'Corrupt updates data.' };
    }
    return { ok: true, items: res.data };
  }

  function savePosts(items) {
    return safeWrite(KEYS.POSTS, items);
  }

  function getSosQueue() {
    const seed = ensureSeeded();
    if (!seed.ok) return { ok: false, items: [], error: seed.error };
    const res = safeRead(KEYS.SOS_QUEUE);
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, items: [], error: res.error || 'Corrupt SOS queue data.' };
    }
    return { ok: true, items: res.data };
  }

  function saveSosQueue(items) {
    return safeWrite(KEYS.SOS_QUEUE, items);
  }

  function addSosPacket(packet) {
    const res = getSosQueue();
    if (!res.ok) return res;
    const next = [packet, ...res.items].slice(0, 60);
    const write = saveSosQueue(next);
    return write.ok ? { ok: true, item: packet } : write;
  }

  function resetDemoData() {
    const p = safeWrite(KEYS.PRODUCTS, clone(DEFAULT_PRODUCTS));
    if (!p.ok) return p;
    const m = safeWrite(KEYS.POSTS, clone(DEFAULT_POSTS));
    if (!m.ok) return m;
    const z = safeWrite(KEYS.SAFE_ZONES, clone(DEFAULT_SAFE_ZONES));
    if (!z.ok) return z;
    const pois = safeWrite(KEYS.CACHED_POIS, {
      fetchedAt: null,
      centerLat: -5.1342,
      centerLng: 119.4895,
      source: 'Offline Preloaded (Tamalanrea Indah, Makassar)',
      items: clone(DEFAULT_EMERGENCY_POIS)
    });
    if (!pois.ok) return pois;
    return { ok: true };
  }

  function getOledMode() {
    const res = safeRead(KEYS.OLED_MODE);
    return Boolean(res.ok && res.data === true);
  }

  function setOledMode(enabled) {
    return safeWrite(KEYS.OLED_MODE, Boolean(enabled));
  }

  function getAdminSession() {
    const res = safeRead(KEYS.ADMIN_SESSION);
    if (!res.ok || !res.data) return null;
    return res.data;
  }

  function setAdminSession(session) {
    if (!session) {
      try {
        global.localStorage.removeItem(KEYS.ADMIN_SESSION);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    return safeWrite(KEYS.ADMIN_SESSION, session);
  }

  function generateId(prefix) {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  SafeMe.storage = {
    KEYS,
    DEFAULT_PROFILE,
    DEFAULT_EMERGENCY_POIS,
    DEFAULT_SAFE_ZONES,
    DEFAULT_PRODUCTS,
    DEFAULT_POSTS,
    ensureSeeded,
    getCachedPois,
    saveCachedPois,
    getProfile,
    saveProfile,
    getSafeZones,
    saveSafeZones,
    getProducts,
    saveProducts,
    getPosts,
    savePosts,
    getSosQueue,
    saveSosQueue,
    addSosPacket,
    resetDemoData,
    getOledMode,
    setOledMode,
    getAdminSession,
    setAdminSession,
    generateId
  };
})(window);

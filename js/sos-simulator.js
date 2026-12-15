/**
 * SafeMe: Offline Rescue — Offline Emergency Blackbox & Self-Evacuation Engine
 *   - Unified Emergency Profile (two-way synced across Modules 1 & 3)
 *   - ISO/IEC 18004 QR Code Generator (Byte Mode, EC Level M, Versions 1-9)
 *   - Module 1: Last-Second SDK Quake Beacon + 1-Tap Offline SMS Fallback
 *   - Module 2: 100% Offline Haversine Safe-Zone Compass + Manual Slider
 *   - Module 3: 3200 Hz Continuous/Morse Whistle + Screen-Flash Strobe + Rescue ID Card
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});

  /* ========================================================================
     ISO/IEC 18004 QR Code Encoder (Byte Mode, EC Level M, Versions 1-9)
     ======================================================================== */
  const QR = (function () {
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    let val = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = val;
      LOG[val] = i;
      val <<= 1;
      if (val & 0x100) val ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      EXP[i] = EXP[i - 255];
    }

    function gfMul(a, b) {
      if (a === 0 || b === 0) return 0;
      return EXP[LOG[a] + LOG[b]];
    }

    function rsGenerator(ecCount) {
      let poly = [1];
      for (let i = 0; i < ecCount; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = EXP[i];
        for (let j = 0; j < poly.length; j++) {
          next[j] ^= poly[j];
          next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
      }
      return poly;
    }

    function rsEncode(data, ecCount) {
      const gen = rsGenerator(ecCount);
      const res = new Array(data.length + ecCount).fill(0);
      for (let i = 0; i < data.length; i++) res[i] = data[i];
      for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
          for (let j = 0; j < gen.length; j++) {
            res[i + j] ^= gfMul(gen[j], coef);
          }
        }
      }
      return res.slice(data.length);
    }

    const SPECS = [
      null,
      { version: 1, size: 21, totalData: 16, groups: [[1, 16]], ec: 10, align: [] },
      { version: 2, size: 25, totalData: 28, groups: [[1, 28]], ec: 16, align: [6, 18] },
      { version: 3, size: 29, totalData: 44, groups: [[1, 44]], ec: 26, align: [6, 22] },
      { version: 4, size: 33, totalData: 64, groups: [[2, 32]], ec: 18, align: [6, 26] },
      { version: 5, size: 37, totalData: 86, groups: [[2, 43]], ec: 24, align: [6, 30] },
      { version: 6, size: 41, totalData: 108, groups: [[4, 27]], ec: 16, align: [6, 34] },
      { version: 7, size: 45, totalData: 124, groups: [[4, 31]], ec: 18, align: [6, 22, 38] },
      { version: 8, size: 49, totalData: 154, groups: [[2, 38], [2, 39]], ec: 22, align: [6, 24, 42] },
      { version: 9, size: 53, totalData: 182, groups: [[3, 36], [2, 37]], ec: 22, align: [6, 26, 46] }
    ];

    function utf8Bytes(str) {
      if (typeof TextEncoder !== 'undefined') {
        return Array.from(new TextEncoder().encode(str));
      }
      const bytes = [];
      for (let i = 0; i < str.length; i++) {
        bytes.push(str.charCodeAt(i) & 0xff);
      }
      return bytes;
    }

    function chooseVersion(byteLen) {
      for (let v = 1; v < SPECS.length; v++) {
        if (byteLen <= SPECS[v].totalData - 2) return v;
      }
      return 9;
    }

    function buildCodewords(bytes, spec) {
      const bits = [];
      function pushBits(num, count) {
        for (let i = count - 1; i >= 0; i--) {
          bits.push((num >> i) & 1);
        }
      }

      const maxBytes = spec.totalData - 2;
      const payload = bytes.slice(0, maxBytes);

      pushBits(0b0100, 4);
      pushBits(payload.length, 8);
      for (let i = 0; i < payload.length; i++) {
        pushBits(payload[i], 8);
      }

      const maxBits = spec.totalData * 8;
      const termLen = Math.min(4, maxBits - bits.length);
      pushBits(0, termLen);
      while (bits.length % 8 !== 0) bits.push(0);

      const dataCodewords = [];
      for (let i = 0; i < bits.length; i += 8) {
        let b = 0;
        for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
        dataCodewords.push(b);
      }

      const padBytes = [0xec, 0x11];
      let p = 0;
      while (dataCodewords.length < spec.totalData) {
        dataCodewords.push(padBytes[p % 2]);
        p++;
      }

      const dataBlocks = [];
      const ecBlocks = [];
      let offset = 0;
      let maxBlockLen = 0;

      for (let g = 0; g < spec.groups.length; g++) {
        const count = spec.groups[g][0];
        const blockLen = spec.groups[g][1];
        if (blockLen > maxBlockLen) maxBlockLen = blockLen;
        for (let b = 0; b < count; b++) {
          const slice = dataCodewords.slice(offset, offset + blockLen);
          offset += blockLen;
          dataBlocks.push(slice);
          ecBlocks.push(rsEncode(slice, spec.ec));
        }
      }

      const finalBytes = [];
      for (let i = 0; i < maxBlockLen; i++) {
        for (let b = 0; b < dataBlocks.length; b++) {
          if (i < dataBlocks[b].length) {
            finalBytes.push(dataBlocks[b][i]);
          }
        }
      }
      for (let i = 0; i < spec.ec; i++) {
        for (let b = 0; b < ecBlocks.length; b++) {
          finalBytes.push(ecBlocks[b][i]);
        }
      }

      const outBits = [];
      for (let i = 0; i < finalBytes.length; i++) {
        for (let bit = 7; bit >= 0; bit--) {
          outBits.push((finalBytes[i] >> bit) & 1);
        }
      }
      return outBits;
    }

    function createMatrix(size) {
      const modules = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
      const reserved = Array.from({ length: size }, () => new Uint8Array(size));
      return { size, modules, reserved };
    }

    function setFunction(mat, r, c, dark) {
      if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) return;
      mat.modules[r][c] = dark ? 1 : 0;
      mat.reserved[r][c] = 1;
    }

    function drawFinder(mat, top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunction(mat, r, c, inOuter && (onBorder || inCore));
        }
      }
    }

    function drawAlignment(mat, cr, cc) {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFunction(mat, cr + dr, cc + dc, dark);
        }
      }
    }

    function versionInfoBits(version) {
      let d = version << 12;
      const poly = 0x1f25;
      for (let i = 5; i >= 0; i--) {
        if (d & (1 << (i + 12))) {
          d ^= poly << i;
        }
      }
      return (version << 12) | d;
    }

    function setupPatterns(mat, spec) {
      const s = mat.size;
      drawFinder(mat, 0, 0);
      drawFinder(mat, 0, s - 7);
      drawFinder(mat, s - 7, 0);

      for (let i = 8; i < s - 8; i++) {
        const dark = i % 2 === 0;
        setFunction(mat, 6, i, dark);
        setFunction(mat, i, 6, dark);
      }

      for (let i = 0; i < spec.align.length; i++) {
        for (let j = 0; j < spec.align.length; j++) {
          const r = spec.align[i];
          const c = spec.align[j];
          if (mat.reserved[r][c]) continue;
          drawAlignment(mat, r, c);
        }
      }

      setFunction(mat, s - 8, 8, true);

      for (let i = 0; i < 9; i++) {
        if (!mat.reserved[8][i]) mat.reserved[8][i] = 1;
        if (!mat.reserved[i][8]) mat.reserved[i][8] = 1;
      }
      for (let i = 0; i < 8; i++) {
        if (!mat.reserved[8][s - 1 - i]) mat.reserved[8][s - 1 - i] = 1;
        if (!mat.reserved[s - 1 - i][8]) mat.reserved[s - 1 - i][8] = 1;
      }

      if (spec.version >= 7) {
        const vBits = versionInfoBits(spec.version);
        for (let i = 0; i < 18; i++) {
          const bit = (vBits >> i) & 1;
          const r = Math.floor(i / 3);
          const c = s - 11 + (i % 3);
          setFunction(mat, r, c, bit === 1);
          setFunction(mat, c, r, bit === 1);
        }
      }
    }

    function formatInfoBits(maskId) {
      const data = maskId & 0x07;
      let valBits = data << 10;
      const poly = 0x537;
      for (let i = 4; i >= 0; i--) {
        if (valBits & (1 << (i + 10))) {
          valBits ^= poly << i;
        }
      }
      return ((data << 10) | valBits) ^ 0x5412;
    }

    function applyFormat(mat, maskId) {
      const s = mat.size;
      const fmt = formatInfoBits(maskId);
      for (let i = 0; i < 15; i++) {
        const bit = (fmt >> i) & 1;
        if (i < 6) mat.modules[i][8] = bit;
        else if (i < 8) mat.modules[i + 1][8] = bit;
        else mat.modules[s - 15 + i][8] = bit;

        if (i < 8) mat.modules[8][s - 1 - i] = bit;
        else if (i < 9) mat.modules[8][7] = bit;
        else mat.modules[8][14 - i] = bit;
      }
    }

    function placeDataAndMask(mat, bits, maskId) {
      const s = mat.size;
      let bitIdx = 0;
      let upward = true;

      function maskFn(r, c) {
        switch (maskId) {
          case 0: return (r + c) % 2 === 0;
          case 1: return r % 2 === 0;
          case 2: return c % 3 === 0;
          case 3: return (r + c) % 3 === 0;
          case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
          case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
          default: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
        }
      }

      for (let right = s - 1; right > 0; right -= 2) {
        if (right === 6) right--;
        for (let step = 0; step < s; step++) {
          const r = upward ? s - 1 - step : step;
          for (let offset = 0; offset < 2; offset++) {
            const c = right - offset;
            if (!mat.reserved[r][c]) {
              const bit = bitIdx < bits.length ? bits[bitIdx] : 0;
              bitIdx++;
              mat.modules[r][c] = bit ^ (maskFn(r, c) ? 1 : 0);
            }
          }
        }
        upward = !upward;
      }
    }

    function penaltyScore(mat) {
      const s = mat.size;
      let score = 0;
      for (let r = 0; r < s; r++) {
        let run = 1;
        for (let c = 1; c < s; c++) {
          if (mat.modules[r][c] === mat.modules[r][c - 1]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else {
            run = 1;
          }
        }
      }
      for (let c = 0; c < s; c++) {
        let run = 1;
        for (let r = 1; r < s; r++) {
          if (mat.modules[r][c] === mat.modules[r - 1][c]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else {
            run = 1;
          }
        }
      }
      for (let r = 0; r < s - 1; r++) {
        for (let c = 0; c < s - 1; c++) {
          const v = mat.modules[r][c];
          if (v === mat.modules[r][c + 1] && v === mat.modules[r + 1][c] && v === mat.modules[r + 1][c + 1]) {
            score += 3;
          }
        }
      }
      return score;
    }

    function encode(text) {
      const bytes = utf8Bytes(text);
      const version = chooseVersion(bytes.length);
      const spec = SPECS[version];
      const bits = buildCodewords(bytes, spec);

      let bestMat = null;
      let bestScore = Infinity;

      for (let mask = 0; mask < 8; mask++) {
        const mat = createMatrix(spec.size);
        setupPatterns(mat, spec);
        placeDataAndMask(mat, bits, mask);
        applyFormat(mat, mask);
        const sc = penaltyScore(mat);
        if (sc < bestScore) {
          bestScore = sc;
          bestMat = mat;
        }
      }
      return bestMat;
    }

    function renderToCanvas(canvas, text) {
      if (!canvas) return;
      const mat = encode(text);
      const quiet = 2;
      const total = mat.size + quiet * 2;
      const scale = Math.max(2, Math.floor(240 / total));
      const px = total * scale;
      canvas.width = px;
      canvas.height = px;

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, px, px);
      ctx.fillStyle = '#070B14';

      for (let r = 0; r < mat.size; r++) {
        for (let c = 0; c < mat.size; c++) {
          if (mat.modules[r][c] === 1) {
            ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
          }
        }
      }
    }

    return { encode, renderToCanvas };
  })();

  /* ========================================================================
     Haversine & Compass Geometry Helpers
     ======================================================================== */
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

  function cardinalDirection(deg) {
    const dirs = ['U (N)', 'TL (NE)', 'T (E)', 'TG (SE)', 'S (S)', 'BD (SW)', 'B (W)', 'BL (NW)'];
    return dirs[Math.round(deg / 45) % 8];
  }

  function formatDistance(meters) {
    if (meters < 1000) return Math.round(meters) + ' m';
    return (meters / 1000).toFixed(2) + ' km';
  }

  /* ========================================================================
     3200 Hz Acoustic Whistle + Morse SOS (... --- ...) + Screen Flash Strobe
     ======================================================================== */
  function createRescueBeacon() {
    let audioCtx = null;
    let continuousOsc = null;
    let continuousGain = null;
    let morseTimer = null;
    let strobeTimer = null;
    let whistleMode = null; // 'continuous' | 'morse' | null
    let strobeRunning = false;

    const MORSE_SEQ = [
      // S: . . .
      [1, 140], [0, 120], [1, 140], [0, 120], [1, 140], [0, 320],
      // O: - - -
      [1, 380], [0, 120], [1, 380], [0, 120], [1, 380], [0, 320],
      // S: . . .
      [1, 140], [0, 120], [1, 140], [0, 120], [1, 140], [0, 720]
    ];

    function ensureAudioCtx() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    }

    function stopWhistle() {
      whistleMode = null;
      if (morseTimer !== null) {
        global.clearTimeout(morseTimer);
        morseTimer = null;
      }
      if (continuousOsc) {
        try {
          continuousOsc.stop();
          continuousOsc.disconnect();
        } catch (_err) {
          // ignore
        }
        continuousOsc = null;
      }
      if (continuousGain) {
        try {
          continuousGain.disconnect();
        } catch (_err) {
          // ignore
        }
        continuousGain = null;
      }
    }

    function startContinuous() {
      stopWhistle();
      const ctx = ensureAudioCtx();
      if (!ctx) return { ok: false, error: 'Web Audio API tidak didukung di browser ini.' };
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(3200, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        continuousOsc = osc;
        continuousGain = gain;
        whistleMode = 'continuous';
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : 'Gagal memulai audio.' };
      }
    }

    function startMorseWhistle() {
      stopWhistle();
      const ctx = ensureAudioCtx();
      if (!ctx) return { ok: false, error: 'Web Audio API tidak didukung di browser ini.' };
      whistleMode = 'morse';
      let stepIdx = 0;

      function nextStep() {
        if (whistleMode !== 'morse') return;
        const step = MORSE_SEQ[stepIdx];
        const on = step[0] === 1;
        const dur = step[1];

        if (on) {
          const now = ctx.currentTime;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(3200, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.2, now + 0.02);
          gain.gain.setValueAtTime(0.2, now + Math.max(0.03, dur / 1000 - 0.02));
          gain.gain.exponentialRampToValueAtTime(0.0001, now + dur / 1000);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + dur / 1000 + 0.01);
        }

        stepIdx = (stepIdx + 1) % MORSE_SEQ.length;
        morseTimer = global.setTimeout(nextStep, dur);
      }

      nextStep();
      return { ok: true };
    }

    function startStrobe(overlayEl, labelEl) {
      stopStrobe(overlayEl);
      if (!overlayEl) return;
      strobeRunning = true;
      overlayEl.classList.add('is-open');
      overlayEl.setAttribute('aria-hidden', 'false');
      let idx = 0;

      function tick() {
        if (!strobeRunning) return;
        const step = MORSE_SEQ[idx];
        const lit = step[0] === 1;
        overlayEl.classList.toggle('is-lit', lit);
        if (labelEl) {
          labelEl.textContent = lit ? 'SOS MORSE: FLASH ON (3200 Hz Visual)' : 'SOS MORSE: ... --- ...';
        }
        idx = (idx + 1) % MORSE_SEQ.length;
        strobeTimer = global.setTimeout(tick, step[1]);
      }
      tick();
    }

    function stopStrobe(overlayEl) {
      strobeRunning = false;
      if (strobeTimer !== null) {
        global.clearTimeout(strobeTimer);
        strobeTimer = null;
      }
      if (overlayEl) {
        overlayEl.classList.remove('is-open', 'is-lit');
        overlayEl.setAttribute('aria-hidden', 'true');
      }
    }

    return {
      startContinuous,
      startMorseWhistle,
      stopWhistle,
      getWhistleMode: function () { return whistleMode; },
      startStrobe,
      stopStrobe,
      isStrobeRunning: function () { return strobeRunning; }
    };
  }

  /* ========================================================================
     Unified Emergency Blackbox Controller
     ======================================================================== */
  function initBlackbox(options) {
    const opts = options || {};
    const profileFormRoot = document.getElementById('emergency-profile');
    if (!profileFormRoot) return null;

    const savedProfile = SafeMe.storage.getProfile();
    const state = {
      victimCount: savedProfile.victimCount || '1 Orang',
      emergencyNeeds: savedProfile.emergencyNeeds || 'Terjebak Reruntuhan',
      bloodType: savedProfile.bloodType || 'O+',
      medicalNotes: savedProfile.medicalNotes || '',
      familyContact: savedProfile.familyContact || '112',
      status: 'Need Evacuation',
      statusCode: 'EVAC',
      lat: -5.1342,
      lng: 119.4895,
      coordSource: 'Fallback Tamalanrea Indah (Tap Lock GPS)',
      gpsBusy: false,
      headingDeg: 0,
      orientationLive: false,
      selectedZoneId: 'zone-lapangan-unhas'
    };

    // Unified Profile Inputs
    const victimPresetBtns = document.querySelectorAll('[data-victim-preset]');
    const needPresetBtns = document.querySelectorAll('[data-need-preset]');
    const victimInputs = [
      document.getElementById('profile-victim-input'),
      document.getElementById('m1-victim-input'),
      document.getElementById('m3-victim-input')
    ].filter(Boolean);
    const needInputs = [
      document.getElementById('profile-needs-input'),
      document.getElementById('m1-needs-input'),
      document.getElementById('m3-needs-input')
    ].filter(Boolean);

    const bloodInput = document.getElementById('profile-blood');
    const medNotesInput = document.getElementById('profile-medical');
    const familyInput = document.getElementById('profile-family');

    // Module 1 Elements
    const statusBtns = document.querySelectorAll('[data-sos-status]');
    const gpsLockBtn = document.getElementById('m1-gps-btn');
    const gpsCoordsEl = document.getElementById('m1-gps-coords');
    const gpsMetaEl = document.getElementById('m1-gps-meta');
    const quakeSimBtn = document.getElementById('m1-quake-btn');
    const smsBtn = document.getElementById('m1-sms-btn');
    const smsCopyBtn = document.getElementById('m1-sms-copy-btn');
    const savePacketBtn = document.getElementById('m1-save-btn');
    const smsPreviewEl = document.getElementById('m1-sms-preview');
    const m1FeedbackEl = document.getElementById('m1-feedback');

    // Module 2 Elements (Safe-Zone Compass)
    const zoneSelectEl = document.getElementById('m2-zone-select');
    const compassNeedleEl = document.getElementById('m2-compass-needle');
    const compassDistEl = document.getElementById('m2-distance');
    const compassBearingEl = document.getElementById('m2-bearing');
    const compassTurnEl = document.getElementById('m2-turn');
    const compassSliderEl = document.getElementById('m2-heading-slider');
    const compassHeadingLabel = document.getElementById('m2-heading-label');
    const sensorBtn = document.getElementById('m2-sensor-btn');
    const addZoneForm = document.getElementById('m2-add-zone-form');
    const zoneNameInput = document.getElementById('m2-zone-name');
    const zoneLatInput = document.getElementById('m2-zone-lat');
    const zoneLngInput = document.getElementById('m2-zone-lng');
    const zoneFeedbackEl = document.getElementById('m2-feedback');

    // Module 3 Elements (Whistle, Strobe, QR & Identity Card)
    const whistleContBtn = document.getElementById('m3-whistle-cont');
    const whistleMorseBtn = document.getElementById('m3-whistle-morse');
    const strobeBtn = document.getElementById('m3-strobe-btn');
    const strobeOverlay = document.getElementById('strobe-overlay');
    const strobeStopBtn = document.getElementById('strobe-stop-btn');
    const strobeTextEl = document.getElementById('strobe-status-text');
    const qrCanvas = document.getElementById('m3-qr-canvas');
    const qrPayloadEl = document.getElementById('m3-qr-payload');
    const m3FeedbackEl = document.getElementById('m3-feedback');

    // Readable Rescue Card Elements
    const cardStatusEl = document.getElementById('card-status');
    const cardVictimEl = document.getElementById('card-victim');
    const cardNeedsEl = document.getElementById('card-needs');
    const cardBloodEl = document.getElementById('card-blood');
    const cardMedEl = document.getElementById('card-medical');
    const cardFamilyEl = document.getElementById('card-family');
    const cardGpsEl = document.getElementById('card-gps');

    const beacon = createRescueBeacon();
    let quakeTimer = null;

    function showBanner(el, msg, kind) {
      if (!el) return;
      el.textContent = msg;
      el.className = 'status-banner is-visible is-' + (kind || 'warn');
    }

    function persistProfile() {
      SafeMe.storage.saveProfile({
        victimCount: state.victimCount,
        emergencyNeeds: state.emergencyNeeds,
        bloodType: state.bloodType,
        medicalNotes: state.medicalNotes,
        familyContact: state.familyContact
      });
    }

    function syncVictimInputs(sourceEl) {
      victimInputs.forEach(function (inp) {
        if (inp !== sourceEl && inp.value !== state.victimCount) {
          inp.value = state.victimCount;
        }
      });
      victimPresetBtns.forEach(function (btn) {
        btn.setAttribute('aria-pressed', btn.getAttribute('data-victim-preset') === state.victimCount ? 'true' : 'false');
      });
    }

    function syncNeedInputs(sourceEl) {
      needInputs.forEach(function (inp) {
        if (inp !== sourceEl && inp.value !== state.emergencyNeeds) {
          inp.value = state.emergencyNeeds;
        }
      });
      const lowerNeeds = state.emergencyNeeds.toLowerCase();
      needPresetBtns.forEach(function (btn) {
        const tag = (btn.getAttribute('data-need-preset') || '').toLowerCase();
        btn.setAttribute('aria-pressed', tag && lowerNeeds.indexOf(tag) !== -1 ? 'true' : 'false');
      });
    }

    function buildSmsBody() {
      const mapsUrl = 'https://maps.google.com/?q=' + state.lat.toFixed(5) + ',' + state.lng.toFixed(5);
      return (
        'SOS SAFEME [' + state.status + ']\n' +
        'Korban: ' + (state.victimCount || '1 Orang') + '\n' +
        'Kebutuhan: ' + (state.emergencyNeeds || 'Evakuasi segera') + '\n' +
        'Medis: Gol.' + (state.bloodType || '-') + ' | ' + (state.medicalNotes || '-') + '\n' +
        'GPS: ' + state.lat.toFixed(5) + ', ' + state.lng.toFixed(5) + '\n' +
        'Pin: ' + mapsUrl
      );
    }

    function buildQrPayload() {
      const compactTime = new Date().toISOString().slice(2, 16).replace(/[-:]/g, '') + 'Z';
      const payload = [
        'SM2',
        state.statusCode,
        (state.victimCount || '1 Orang').slice(0, 32),
        (state.emergencyNeeds || 'SOS').slice(0, 68),
        (state.bloodType || '-') + ':' + (state.medicalNotes || '-').slice(0, 24),
        state.lat.toFixed(4) + ',' + state.lng.toFixed(4),
        compactTime
      ].join('|');
      return payload.slice(0, 178);
    }

    function refreshAllOutputs() {
      // Module 1 GPS & SMS URI
      if (gpsCoordsEl) gpsCoordsEl.textContent = state.lat.toFixed(5) + ', ' + state.lng.toFixed(5);
      if (gpsMetaEl) gpsMetaEl.textContent = state.coordSource;

      const smsText = buildSmsBody();
      if (smsPreviewEl) smsPreviewEl.textContent = smsText;
      if (smsBtn) {
        const rawNumber = (state.familyContact || '').replace(/[^\d+]/g, '') || '112';
        smsBtn.setAttribute('href', 'sms:' + rawNumber + '?body=' + encodeURIComponent(smsText));
      }

      // Module 3 QR & Identity Card
      const qrText = buildQrPayload();
      if (qrPayloadEl) qrPayloadEl.textContent = qrText;
      if (qrCanvas) QR.renderToCanvas(qrCanvas, qrText);

      if (cardStatusEl) cardStatusEl.textContent = state.status;
      if (cardVictimEl) cardVictimEl.textContent = state.victimCount || '1 Orang';
      if (cardNeedsEl) cardNeedsEl.textContent = state.emergencyNeeds || 'Belum diisi';
      if (cardBloodEl) cardBloodEl.textContent = state.bloodType || '-';
      if (cardMedEl) cardMedEl.textContent = state.medicalNotes || '-';
      if (cardFamilyEl) cardFamilyEl.textContent = state.familyContact || '112';
      if (cardGpsEl) cardGpsEl.textContent = state.lat.toFixed(4) + ', ' + state.lng.toFixed(4);

      updateCompass();
    }

    function savePacketToQueue(channelLabel) {
      const qrText = buildQrPayload();
      const packet = {
        id: SafeMe.storage.generateId('sos'),
        channel: channelLabel || 'Offline Rescue Console',
        status: state.status,
        statusCode: state.statusCode,
        victimCount: state.victimCount || '1 Orang',
        emergencyNeeds: state.emergencyNeeds || 'Kebutuhan darurat umum',
        bloodType: state.bloodType || '-',
        medicalNotes: state.medicalNotes || '-',
        familyContact: state.familyContact || '112',
        lat: Number(state.lat.toFixed(5)),
        lng: Number(state.lng.toFixed(5)),
        coordSource: state.coordSource,
        payload: qrText,
        triageState: 'Active',
        createdAt: new Date().toISOString()
      };
      return SafeMe.storage.addSosPacket(packet);
    }

    function lockGps(onDone) {
      if (state.gpsBusy) return;
      if (!navigator.geolocation) {
        state.coordSource = 'Fallback Makassar (Browser tanpa Geolocation)';
        refreshAllOutputs();
        if (onDone) onDone(false, 'Geolocation API tidak tersedia; menggunakan koordinat fallback Makassar.');
        return;
      }

      state.gpsBusy = true;
      if (gpsLockBtn) {
        gpsLockBtn.disabled = true;
        gpsLockBtn.textContent = 'Mengunci GPS...';
      }

      navigator.geolocation.getCurrentPosition(
        function (pos) {
          state.gpsBusy = false;
          if (gpsLockBtn) {
            gpsLockBtn.disabled = false;
            gpsLockBtn.textContent = 'Lock GPS';
          }
          state.lat = pos.coords.latitude;
          state.lng = pos.coords.longitude;
          const acc = pos.coords.accuracy ? '±' + Math.round(pos.coords.accuracy) + 'm' : 'fix';
          state.coordSource = 'Hardware GNSS / GPS (' + acc + ')';
          refreshAllOutputs();
          if (typeof opts.onGpsChange === 'function') {
            opts.onGpsChange(state.lat, state.lng, state.coordSource);
          }
          if (onDone) onDone(true, 'Koordinat GPS terkunci (' + acc + ') dan disematkan ke SMS, Peta & QR.');
        },
        function (err) {
          state.gpsBusy = false;
          if (gpsLockBtn) {
            gpsLockBtn.disabled = false;
            gpsLockBtn.textContent = 'Retry GPS';
          }
          const reason = err && err.code === 1 ? 'Izin GPS ditolak' : 'Sinyal GPS tidak tersedia';
          state.coordSource = 'Fallback Tamalanrea (' + reason + ')';
          refreshAllOutputs();
          if (typeof opts.onGpsChange === 'function') {
            opts.onGpsChange(state.lat, state.lng, state.coordSource);
          }
          if (onDone) onDone(false, reason + ' — memakai fallback Tamalanrea Indah (-5.1342, 119.4895).');
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
      );
    }

    /* ----------------------------------------------------------------------
       Wire Unified Profile + Synced Module 1 & Module 3 Inputs
       ---------------------------------------------------------------------- */
    victimPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.victimCount = btn.getAttribute('data-victim-preset') || '1 Orang';
        syncVictimInputs(null);
        persistProfile();
        refreshAllOutputs();
      });
    });

    victimInputs.forEach(function (inp) {
      inp.value = state.victimCount;
      inp.addEventListener('input', function () {
        state.victimCount = inp.value;
        syncVictimInputs(inp);
        persistProfile();
        refreshAllOutputs();
      });
    });

    needPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tag = btn.getAttribute('data-need-preset') || '';
        const parts = state.emergencyNeeds
          .split(',')
          .map(function (s) { return s.trim(); })
          .filter(Boolean);
        const existingIdx = parts.findIndex(function (p) {
          return p.toLowerCase() === tag.toLowerCase();
        });
        if (existingIdx !== -1) {
          parts.splice(existingIdx, 1);
        } else {
          parts.push(tag);
        }
        state.emergencyNeeds = parts.join(', ');
        syncNeedInputs(null);
        persistProfile();
        refreshAllOutputs();
      });
    });

    needInputs.forEach(function (inp) {
      inp.value = state.emergencyNeeds;
      inp.addEventListener('input', function () {
        state.emergencyNeeds = inp.value;
        syncNeedInputs(inp);
        persistProfile();
        refreshAllOutputs();
      });
    });

    if (bloodInput) {
      bloodInput.value = state.bloodType;
      bloodInput.addEventListener('change', function () {
        state.bloodType = bloodInput.value;
        persistProfile();
        refreshAllOutputs();
      });
    }

    if (medNotesInput) {
      medNotesInput.value = state.medicalNotes;
      medNotesInput.addEventListener('input', function () {
        state.medicalNotes = medNotesInput.value;
        persistProfile();
        refreshAllOutputs();
      });
    }

    if (familyInput) {
      familyInput.value = state.familyContact;
      familyInput.addEventListener('input', function () {
        state.familyContact = familyInput.value;
        persistProfile();
        refreshAllOutputs();
      });
    }

    /* ----------------------------------------------------------------------
       Wire Module 1: Last-Second Quake Beacon & Offline SMS Fallback
       ---------------------------------------------------------------------- */
    statusBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        statusBtns.forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
        btn.setAttribute('aria-pressed', 'true');
        state.status = btn.getAttribute('data-sos-status') || 'Need Evacuation';
        state.statusCode = btn.getAttribute('data-status-code') || 'EVAC';
        refreshAllOutputs();
      });
    });

    if (gpsLockBtn) {
      gpsLockBtn.addEventListener('click', function () {
        lockGps(function (ok, msg) {
          showBanner(m1FeedbackEl, msg, ok ? 'success' : 'warn');
        });
      });
    }

    function startLastSecondBeacon(skipMapTrigger) {
      if (quakeTimer) {
        global.clearInterval(quakeTimer);
        quakeTimer = null;
      }
      if (!skipMapTrigger && typeof opts.onQuakeTrigger === 'function') {
        opts.onQuakeTrigger();
      }
      let secondsLeft = 5;
      if (quakeSimBtn) quakeSimBtn.disabled = true;
      showBanner(
        m1FeedbackEl,
        'P-Wave Seismic Trigger aktif: Mengunci GPS & mengirim Last-Second SDK Beacon dalam ' + secondsLeft + 's sebelum menara BTS padam...',
        'warn'
      );

      quakeTimer = global.setInterval(function () {
        secondsLeft--;
        if (secondsLeft > 0) {
          showBanner(
            m1FeedbackEl,
            'Last-Second SDK (<2MB) Burst: Mengompresi profil korban & GPS... ' + secondsLeft + 's tersisa sebelum blackout.',
            'warn'
          );
          return;
        }
        global.clearInterval(quakeTimer);
        quakeTimer = null;
        if (quakeSimBtn) quakeSimBtn.disabled = false;

        const res = savePacketToQueue('Last-Second SDK Beacon');
        if (res.ok) {
          showBanner(
            m1FeedbackEl,
            'TERKIRIM (0.4 KB): Last-Second Beacon tersimpan ke localStorage untuk SAR Command (admin.html) sebelum menara BTS mati.',
            'success'
          );
        } else {
          showBanner(m1FeedbackEl, 'Gagal menyimpan beacon: ' + res.error, 'error');
        }
      }, 1000);
    }

    if (quakeSimBtn) {
      quakeSimBtn.addEventListener('click', function () {
        startLastSecondBeacon(false);
      });
    }

    if (savePacketBtn) {
      savePacketBtn.addEventListener('click', function () {
        const res = savePacketToQueue('Manual SOS Packet');
        if (res.ok) {
          showBanner(
            m1FeedbackEl,
            'Paket SOS kustom berhasil disimpan ke antrean offline (localStorage) & siap ditinjau di admin.html.',
            'success'
          );
        } else {
          showBanner(m1FeedbackEl, 'Error localStorage: ' + res.error, 'error');
        }
      });
    }

    if (smsBtn) {
      smsBtn.addEventListener('click', function () {
        savePacketToQueue('SMS Darurat Fallback');
        showBanner(
          m1FeedbackEl,
          'Membuka aplikasi SMS perangkat (2G cellular fallback) & mencatat salinan paket ke localStorage.',
          'success'
        );
      });
    }

    if (smsCopyBtn) {
      smsCopyBtn.addEventListener('click', function () {
        const text = buildSmsBody();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            function () {
              showBanner(m1FeedbackEl, 'Teks SMS Darurat disalin ke clipboard.', 'success');
            },
            function () {
              showBanner(m1FeedbackEl, 'Salin manual dari kotak pratinjau SMS di atas.', 'warn');
            }
          );
        } else {
          showBanner(m1FeedbackEl, 'Salin manual dari kotak pratinjau SMS di atas.', 'warn');
        }
      });
    }

    /* ----------------------------------------------------------------------
       Wire Module 2: 100% Offline Safe-Zone Compass
       ---------------------------------------------------------------------- */
    function populateSafeZones() {
      if (!zoneSelectEl) return;
      const res = SafeMe.storage.getSafeZones();
      const zones = res.items || [];
      zoneSelectEl.innerHTML = '';
      zones.forEach(function (z) {
        const opt = document.createElement('option');
        opt.value = z.id;
        opt.textContent = z.name + ' (' + z.category + ')';
        zoneSelectEl.appendChild(opt);
      });
      if (zones.length && !zones.some(function (z) { return z.id === state.selectedZoneId; })) {
        state.selectedZoneId = zones[0].id;
      }
      zoneSelectEl.value = state.selectedZoneId;
    }

    function updateCompass() {
      const res = SafeMe.storage.getSafeZones();
      const zones = res.items || [];
      const target = zones.find(function (z) { return z.id === state.selectedZoneId; }) || zones[0];
      if (!target) return;

      const dist = haversineMeters(state.lat, state.lng, target.lat, target.lng);
      const bearing = bearingDegrees(state.lat, state.lng, target.lat, target.lng);
      const relAngle = (bearing - state.headingDeg + 360) % 360;

      if (compassDistEl) compassDistEl.textContent = formatDistance(dist);
      if (compassBearingEl) {
        compassBearingEl.textContent = Math.round(bearing) + '° ' + cardinalDirection(bearing);
      }
      if (compassHeadingLabel) {
        compassHeadingLabel.textContent = Math.round(state.headingDeg) + '°';
      }
      if (compassNeedleEl) {
        compassNeedleEl.setAttribute('transform', 'rotate(' + relAngle.toFixed(1) + ' 100 100)');
      }

      if (compassTurnEl) {
        if (relAngle <= 15 || relAngle >= 345) {
          compassTurnEl.textContent = 'Lurus ke Target';
        } else if (relAngle < 180) {
          compassTurnEl.textContent = 'Kanan ' + Math.round(relAngle) + '°';
        } else {
          compassTurnEl.textContent = 'Kiri ' + Math.round(360 - relAngle) + '°';
        }
      }
    }

    if (zoneSelectEl) {
      zoneSelectEl.addEventListener('change', function () {
        state.selectedZoneId = zoneSelectEl.value;
        updateCompass();
      });
    }

    if (compassSliderEl) {
      compassSliderEl.addEventListener('input', function () {
        state.orientationLive = false;
        state.headingDeg = Number(compassSliderEl.value) || 0;
        updateCompass();
      });
    }

    function handleOrientation(event) {
      let heading = null;
      if (typeof event.webkitCompassHeading === 'number') {
        heading = event.webkitCompassHeading;
      } else if (typeof event.alpha === 'number') {
        heading = (360 - event.alpha) % 360;
      }
      if (heading !== null && !Number.isNaN(heading)) {
        state.orientationLive = true;
        state.headingDeg = heading;
        if (compassSliderEl) compassSliderEl.value = String(Math.round(heading));
        updateCompass();
      }
    }

    if (sensorBtn) {
      sensorBtn.addEventListener('click', function () {
        if (typeof global.DeviceOrientationEvent === 'undefined') {
          showBanner(zoneFeedbackEl, 'Sensor kompas tidak tersedia di perangkat ini; gunakan slider Simulasi Arah Kompas.', 'warn');
          return;
        }
        if (typeof global.DeviceOrientationEvent.requestPermission === 'function') {
          global.DeviceOrientationEvent.requestPermission()
            .then(function (perm) {
              if (perm === 'granted') {
                global.addEventListener('deviceorientation', handleOrientation);
                showBanner(zoneFeedbackEl, 'Sensor magnetometer perangkat aktif.', 'success');
              } else {
                showBanner(zoneFeedbackEl, 'Izin sensor ditolak; gunakan slider manual.', 'warn');
              }
            })
            .catch(function () {
              showBanner(zoneFeedbackEl, 'Gagal meminta izin sensor; gunakan slider manual.', 'warn');
            });
        } else {
          global.addEventListener('deviceorientationabsolute', handleOrientation);
          global.addEventListener('deviceorientation', handleOrientation);
          showBanner(zoneFeedbackEl, 'Mendengarkan sensor arah perangkat (atau gerakkan slider di laptop).', 'success');
        }
      });
    }

    if (addZoneForm) {
      addZoneForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const name = (zoneNameInput && zoneNameInput.value.trim()) || '';
        const lat = zoneLatInput ? parseFloat(zoneLatInput.value) : NaN;
        const lng = zoneLngInput ? parseFloat(zoneLngInput.value) : NaN;

        if (!name || Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          showBanner(zoneFeedbackEl, 'Isi nama lokasi serta Latitude (-90..90) dan Longitude (-180..180) yang valid.', 'error');
          return;
        }

        const current = SafeMe.storage.getSafeZones();
        const newZone = {
          id: SafeMe.storage.generateId('zone'),
          name: name,
          category: 'Titik Aman Kustom',
          lat: lat,
          lng: lng,
          custom: true
        };
        SafeMe.storage.saveSafeZones([newZone].concat(current.items || []));
        state.selectedZoneId = newZone.id;
        populateSafeZones();
        updateCompass();
        addZoneForm.reset();
        showBanner(zoneFeedbackEl, 'Titik aman kustom "' + name + '" tersimpan offline di localStorage.', 'success');
      });
    }

    /* ----------------------------------------------------------------------
       Wire Module 3: 3200 Hz Whistle, Morse Strobe & QR Card
       ---------------------------------------------------------------------- */
    function updateWhistleButtons() {
      const mode = beacon.getWhistleMode();
      if (whistleContBtn) {
        whistleContBtn.setAttribute('aria-pressed', mode === 'continuous' ? 'true' : 'false');
        whistleContBtn.textContent = mode === 'continuous' ? 'Stop 3200 Hz Continuous' : '3200 Hz Continuous';
      }
      if (whistleMorseBtn) {
        whistleMorseBtn.setAttribute('aria-pressed', mode === 'morse' ? 'true' : 'false');
        whistleMorseBtn.textContent = mode === 'morse' ? 'Stop SOS Morse Audio' : '3200 Hz SOS (... --- ...)';
      }
    }

    if (whistleContBtn) {
      whistleContBtn.addEventListener('click', function () {
        if (beacon.getWhistleMode() === 'continuous') {
          beacon.stopWhistle();
          showBanner(m3FeedbackEl, 'Peluit akustik 3200 Hz dimatikan.', 'warn');
        } else {
          const res = beacon.startContinuous();
          if (!res.ok) {
            showBanner(m3FeedbackEl, res.error, 'error');
          } else {
            showBanner(m3FeedbackEl, 'Peluit 3200 Hz mode kontinu aktif — suara tajam menembus kebisingan reruntuhan.', 'success');
          }
        }
        updateWhistleButtons();
      });
    }

    if (whistleMorseBtn) {
      whistleMorseBtn.addEventListener('click', function () {
        if (beacon.getWhistleMode() === 'morse') {
          beacon.stopWhistle();
          showBanner(m3FeedbackEl, 'Peluit SOS Morse dimatikan.', 'warn');
        } else {
          const res = beacon.startMorseWhistle();
          if (!res.ok) {
            showBanner(m3FeedbackEl, res.error, 'error');
          } else {
            showBanner(m3FeedbackEl, 'Peluit 3200 Hz pola SOS Morse (... --- ...) aktif.', 'success');
          }
        }
        updateWhistleButtons();
      });
    }

    if (strobeBtn) {
      strobeBtn.addEventListener('click', function () {
        beacon.startStrobe(strobeOverlay, strobeTextEl);
      });
    }

    if (strobeStopBtn) {
      strobeStopBtn.addEventListener('click', function () {
        beacon.stopStrobe(strobeOverlay);
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && beacon.isStrobeRunning()) {
        beacon.stopStrobe(strobeOverlay);
      }
    });

    global.addEventListener('beforeunload', function () {
      beacon.stopWhistle();
      beacon.stopStrobe(strobeOverlay);
    });

    // Initial render
    syncVictimInputs(null);
    syncNeedInputs(null);
    populateSafeZones();
    refreshAllOutputs();

    return {
      setCoordinates: function (lat, lng, sourceLabel) {
        state.lat = lat;
        state.lng = lng;
        state.coordSource = sourceLabel || 'Hardware GNSS';
        refreshAllOutputs();
      },
      setCompassDestination: function (poi) {
        if (!poi) return;
        const current = SafeMe.storage.getSafeZones();
        const items = current.items || [];
        const zoneId = 'poi-target-' + String(poi.id || poi.name).replace(/[^a-z0-9]/gi, '').slice(0, 16);
        const existing = items.find(function (z) { return z.id === zoneId; });
        if (!existing) {
          const updated = [{
            id: zoneId,
            name: poi.name,
            category: poi.categoryLabel || 'Fasilitas Darurat',
            lat: poi.lat,
            lng: poi.lng,
            custom: true
          }].concat(items);
          SafeMe.storage.saveSafeZones(updated);
        }
        state.selectedZoneId = zoneId;
        populateSafeZones();
        updateCompass();
        showBanner(zoneFeedbackEl, 'Kompas diarahkan ke ' + poi.name + ' (' + poi.lat.toFixed(4) + ', ' + poi.lng.toFixed(4) + ').', 'success');
      },
      startLastSecondBeacon: startLastSecondBeacon
    };
  }

  SafeMe.simulator = {
    initBlackbox,
    QR,
    haversineMeters,
    bearingDegrees
  };
})(window);

# SafeMe: Offline Rescue — Offline Emergency Blackbox & Self-Evacuation Assistant

A lightweight, 100% software-only, offline-capable emergency response web application built with pure Vanilla HTML5, CSS3, and ES6+ JavaScript—zero frameworks, zero external backend dependencies, and offline-first persistence via `localStorage` and Service Worker (`sw.js`).

## Key Capabilities

- **Tactical Dark / Glassmorphism UI + Blackout OLED Battery-Saver Mode**: Pure `#000000` OLED toggle at the top disables backdrop blurs, gradients, and 3D canvas rendering to preserve battery during power blackouts.
- **Unified Emergency Profile (Synced to Module 1 & Module 3)**:
  - Custom Victim Count (`1 Orang`, `2–5 Orang`, `6–15 Orang` presets + free-text manual input).
  - Custom Emergency Needs (quick-select tags + live custom textarea).
  - Blood Type (`Golongan Darah`), Medical Notes/Allergies, and Distant Family Contact (`Kontak Keluarga Jauh`).
- **Module 1: Last-Second Quake Beacon & 1-Tap Offline SMS Fallback**:
  - `Simulasi Deteksi Gempa (Last-Second SDK Beacon)` simulates the 5-second pre-outage `< 2 MB` SDK burst and saves the complete custom packet to `localStorage`.
  - `Kirim SOS via SMS Darurat` locks hardware GPS (`navigator.geolocation`) and builds a valid `sms:<number>?body=...` URI pre-filled with GPS coordinates, Google Maps pin link, custom victim count, custom emergency needs, and medical ID.
- **Module 2: 100% Offline Safe-Zone Compass**:
  - Pre-loaded Makassar evacuation safe zones (*Lapangan Karebosi - Titik Kumpul Utama*, *RSUP Dr. Wahidin Sudirohusodo*, *Posko Induk BPBD*) + custom safe-zone coordinate entry saved offline.
  - Real-time Haversine distance & bearing, `DeviceOrientationEvent` support, and a manual `"Simulasi Arah Kompas"` slider for desktop/laptop testing.
- **Module 3: Close-Range Rescue Kit**:
  - Web Audio API `3200 Hz` rescue whistle (Continuous & SOS Morse `... --- ...` modes) + Screen-Flash Morse Strobe overlay.
  - Inline ISO/IEC 18004 QR generator (`Versions 1–9`, `<canvas>`) encoding GPS, custom victim count, custom needs, and medical notes alongside a readable **"Kartu Identitas & Kebutuhan Korban (Offline)"** badge.
- **Auto-Open Emergency Facilities Map (`Simulasi Peringatan Gempa`)**:
  - Automatically displays a focused Emergency Alert Banner, locks high-accuracy browser GPS, and opens `#emergency-map-section`.
  - Queries OpenStreetMap Overpass API (6,000 m radius) for Hospitals (`amenity=hospital`), Police (`amenity=police`), Fire Stations (`amenity=fire_station`), and SAR/Open Evacuation Fields (`emergency=assembly_point` / `leisure=pitch`), caching real coordinates into `localStorage` (`safeme_cached_pois`) with pre-loaded Tamalanrea Indah, Makassar fallback POIs.
  - Color-coded Leaflet.js pins + Offline `<canvas>` Tactical Radar fallback, category filters (`Semua`, `🏥 Rumah Sakit`, `🚓 Polisi`, `🚒 Damkar`, `⛺ Tim SAR / Lapangan`), **"Akses Darurat Terdekat (Koordinat Akurat)"** summary strip, **"Tarik Garis Arah"**, and **"Salin Koordinat"**.
- **SAR Command Center (`admin.html`)**:
  - Demo login (`admin@safeme.demo` / `safeme2026`), tactical SOS Queue table displaying custom victim counts & needs, plus full CRUD for Solutions & Safety Updates.

## Project Structure

```text
safeme-offline-rescue/
├── index.html
├── admin.html
├── sw.js
├── vercel.json
├── netlify.toml
├── .nojekyll
├── README.md
├── css/
│   └── style.css
└── js/
    ├── storage.js
    ├── motion.js
    ├── emergency-map.js
    ├── sos-simulator.js
    ├── app.js
    └── admin.js
```

## Run Locally

### Option 1: Open Directly in a Browser
Double-click `index.html`. All scripts load with relative paths without CORS issues.

### Option 2: Local Static Server (Recommended for Service Worker & Geolocation)
```bash
python -m http.server 8080
# or
npx serve .
```
Open `http://localhost:8080` and `http://localhost:8080/admin.html`.

## Deployment Instructions

### 1. Vercel
1. Import the project into Vercel (`Framework Preset: Other`, no build command).
2. Vercel reads `vercel.json` (`"cleanUrls": true`) and deploys immediately.

### 2. Netlify
1. Drag and drop the folder into Netlify **Deploy manually** or link your Git repo.
2. Netlify reads `netlify.toml` (`publish = "."` with security headers).

### 3. GitHub Pages
1. Push all files (including `.nojekyll` and `sw.js`) to your repository.
2. Open **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**, select your branch and `/ (root)`, then click **Save**.

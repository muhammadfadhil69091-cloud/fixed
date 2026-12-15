/**
 * SafeMe: Offline Rescue — Scroll-Responsive 3D Mesh Network Motion
 * Uses Three.js via single CDN script tag with WebGPU preference (when available)
 * and automatic WebGL fallback. Pauses on hidden tab, reduced motion, and OLED Blackout Mode.
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});
  let controller = null;

  async function createRenderer(THREE, canvas) {
    if (typeof navigator !== 'undefined' && navigator.gpu && typeof THREE.WebGPURenderer === 'function') {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          const webgpuRenderer = new THREE.WebGPURenderer({
            canvas: canvas,
            antialias: true,
            alpha: true
          });
          if (typeof webgpuRenderer.init === 'function') {
            await webgpuRenderer.init();
          }
          return { renderer: webgpuRenderer, backend: 'WebGPU' };
        }
      } catch (_err) {
        // Fallback to WebGL
      }
    }

    try {
      const webglRenderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'low-power'
      });
      return { renderer: webglRenderer, backend: 'WebGL' };
    } catch (_err) {
      return null;
    }
  }

  function buildNetworkScene(THREE) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, global.innerWidth / Math.max(1, global.innerHeight), 0.1, 100);
    camera.position.set(0, 0.2, 11.5);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const nodePositions = [];
    const nodeCount = 26;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < nodeCount; i++) {
      const y = 1 - (i / (nodeCount - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0.08, 1 - y * y));
      const theta = goldenAngle * i;
      const spread = 3.6 + (i % 3) * 0.75;
      nodePositions.push(
        new THREE.Vector3(
          Math.cos(theta) * radiusAtY * spread,
          y * 3.1,
          Math.sin(theta) * radiusAtY * spread
        )
      );
    }

    const lineVertices = [];
    const maxDistance = 3.7;
    for (let i = 0; i < nodePositions.length; i++) {
      for (let j = i + 1; j < nodePositions.length; j++) {
        if (nodePositions[i].distanceTo(nodePositions[j]) <= maxDistance) {
          lineVertices.push(
            nodePositions[i].x, nodePositions[i].y, nodePositions[i].z,
            nodePositions[j].x, nodePositions[j].y, nodePositions[j].z
          );
        }
      }
    }

    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVertices, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x9ca36b,
      transparent: true,
      opacity: 0.34
    });
    rootGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));

    const nodeGeo = new THREE.IcosahedronGeometry(0.11, 0);
    const matBeacon = new THREE.MeshBasicMaterial({ color: 0xe86f52, transparent: true, opacity: 0.9 });
    const matRelay = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.78 });
    const matAnchor = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 });

    const nodeMeshes = [];
    nodePositions.forEach(function (pos, index) {
      const material = index % 5 === 0 ? matBeacon : index % 2 === 0 ? matRelay : matAnchor;
      const mesh = new THREE.Mesh(nodeGeo, material);
      mesh.position.copy(pos);
      mesh.userData = { baseScale: index % 5 === 0 ? 1.35 : 0.9, phase: index * 0.45 };
      rootGroup.add(mesh);
      nodeMeshes.push(mesh);
    });

    const waveRings = [];
    for (let w = 0; w < 3; w++) {
      const ringGeo = new THREE.RingGeometry(1.15, 1.2, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: w === 0 ? 0xe86f52 : 0x34d399,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.24
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI * (0.35 + w * 0.14);
      ring.rotation.y = w * 0.6;
      ring.userData = { offset: w * 0.33 };
      rootGroup.add(ring);
      waveRings.push(ring);
    }

    return { scene, camera, rootGroup, nodeMeshes, waveRings };
  }

  function isPausedByMode() {
    return (
      document.hidden ||
      document.documentElement.classList.contains('oled-blackout')
    );
  }

  async function initBackgroundMotion() {
    const canvas = document.getElementById('safeme-bg-canvas');
    if (!canvas) return;

    const prefersReducedMotion =
      typeof global.matchMedia === 'function' &&
      global.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof global.THREE === 'undefined') {
      canvas.style.display = 'none';
      return;
    }

    const THREE = global.THREE;
    const ctx = await createRenderer(THREE, canvas);
    if (!ctx) {
      canvas.style.display = 'none';
      return;
    }

    const renderer = ctx.renderer;
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.5));
    renderer.setSize(global.innerWidth, global.innerHeight, false);

    const world = buildNetworkScene(THREE);
    let scrollProgress = 0;
    let rafId = null;
    let elapsed = 0;
    let lastTime = performance.now();

    function updateScrollProgress() {
      const docHeight = Math.max(1, document.documentElement.scrollHeight - global.innerHeight);
      scrollProgress = Math.min(1, Math.max(0, global.scrollY / docHeight));
    }

    function handleResize() {
      world.camera.aspect = global.innerWidth / Math.max(1, global.innerHeight);
      world.camera.updateProjectionMatrix();
      renderer.setSize(global.innerWidth, global.innerHeight, false);
    }

    function renderFrame(now) {
      if (isPausedByMode()) {
        rafId = null;
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      const targetRotY = elapsed * 0.08 + scrollProgress * Math.PI * 1.15;
      const targetRotX = Math.sin(elapsed * 0.14) * 0.12 + scrollProgress * 0.45;
      const targetScale = 1 + scrollProgress * 0.28;

      world.rootGroup.rotation.y += (targetRotY - world.rootGroup.rotation.y) * 0.08;
      world.rootGroup.rotation.x += (targetRotX - world.rootGroup.rotation.x) * 0.08;
      world.rootGroup.scale.setScalar(
        world.rootGroup.scale.x + (targetScale - world.rootGroup.scale.x) * 0.08
      );

      world.camera.position.x = Math.sin(scrollProgress * Math.PI) * 1.35;
      world.camera.position.y = 0.2 - scrollProgress * 1.1;
      world.camera.lookAt(0, -scrollProgress * 0.4, 0);

      for (let i = 0; i < world.nodeMeshes.length; i++) {
        const node = world.nodeMeshes[i];
        const pulse = 1 + Math.sin(elapsed * 2.1 + node.userData.phase) * 0.16;
        node.scale.setScalar(node.userData.baseScale * pulse);
      }

      for (let j = 0; j < world.waveRings.length; j++) {
        const ring = world.waveRings[j];
        const cycle = (elapsed * 0.26 + ring.userData.offset) % 1;
        ring.scale.setScalar(0.8 + cycle * 2.9);
        ring.material.opacity = (1 - cycle) * 0.24;
      }

      renderer.render(world.scene, world.camera);
      rafId = global.requestAnimationFrame(renderFrame);
    }

    function syncPowerState() {
      if (isPausedByMode()) {
        if (rafId !== null) {
          global.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null) {
        lastTime = performance.now();
        rafId = global.requestAnimationFrame(renderFrame);
      }
    }

    updateScrollProgress();
    global.addEventListener('scroll', updateScrollProgress, { passive: true });
    global.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('visibilitychange', syncPowerState);

    controller = { syncPowerState };
    syncPowerState();
  }

  function syncOledState() {
    if (controller) controller.syncPowerState();
  }

  SafeMe.motion = { initBackgroundMotion, syncOledState };
})(window);

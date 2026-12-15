/**
 * SafeMe: Offline Rescue — Public Application Controller
 * Manages Blackout OLED Battery-Saver toggle, Service Worker registration,
 * dynamic Products & Microblog rendering, modals, and Emergency Blackbox init.
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function initOledToggle() {
    const toggleBtn = document.getElementById('oled-toggle');
    function applyOled(enabled) {
      document.documentElement.classList.toggle('oled-blackout', enabled);
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      }
      if (SafeMe.motion && typeof SafeMe.motion.syncOledState === 'function') {
        SafeMe.motion.syncOledState();
      }
    }

    const initial = SafeMe.storage.getOledMode();
    applyOled(initial);

    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        const next = !document.documentElement.classList.contains('oled-blackout');
        SafeMe.storage.setOledMode(next);
        applyOled(next);
      });
    }
  }

  function registerOfflineServiceWorker() {
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      (global.location.protocol === 'http:' || global.location.protocol === 'https:')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(function () {
        // Ignore if registration is unavailable in restricted preview
      });
    }
  }

  function renderProducts(container, onSelect) {
    if (!container) return;
    container.innerHTML = '<div class="state-box">Loading solutions &amp; SDK tiers...</div>';

    const res = SafeMe.storage.getProducts();
    if (!res.ok) {
      container.innerHTML =
        '<div class="state-box is-error">Unable to load solutions from localStorage: ' +
        escapeHtml(res.error) +
        '</div>';
      return;
    }

    if (!res.items.length) {
      container.innerHTML =
        '<div class="state-box">No solutions configured yet. Add or restore plans in <a class="link-anchor" href="./admin.html">Command Admin</a>.</div>';
      return;
    }

    container.innerHTML = '';
    res.items.forEach(function (item) {
      const card = document.createElement('article');
      card.className = 'glass-card product-card' + (item.highlighted ? ' is-highlighted' : '');

      const featuresHtml = (item.features || [])
        .map(function (f) {
          return '<li>' + escapeHtml(f) + '</li>';
        })
        .join('');

      card.innerHTML =
        '<div>' +
        '<span class="tag ' +
        (item.highlighted ? 'tag-terracotta' : 'tag-olive') +
        '">' +
        escapeHtml(item.tier || 'SafeMe Tier') +
        '</span>' +
        '<h3 style="margin-top: 12px; margin-bottom: 4px;">' +
        escapeHtml(item.name) +
        '</h3>' +
        '<div class="product-price">' +
        escapeHtml(item.priceLabel || 'Contact Us') +
        '</div>' +
        '<p>' +
        escapeHtml(item.summary) +
        '</p>' +
        '<ul class="check-list">' +
        featuresHtml +
        '</ul>' +
        '</div>' +
        '<div style="padding-top: 10px;">' +
        '<button type="button" class="btn ' +
        (item.highlighted ? 'btn-primary' : 'btn-secondary') +
        '" data-product-id="' +
        escapeHtml(item.id) +
        '">View Technical Specs</button>' +
        '</div>';

      const btn = card.querySelector('[data-product-id]');
      if (btn) {
        btn.addEventListener('click', function () {
          onSelect(item);
        });
      }

      container.appendChild(card);
    });
  }

  function renderPosts(container, onSelect) {
    if (!container) return;
    container.innerHTML = '<div class="state-box">Loading latest safety updates...</div>';

    const res = SafeMe.storage.getPosts();
    if (!res.ok) {
      container.innerHTML =
        '<div class="state-box is-error">Unable to load safety updates: ' +
        escapeHtml(res.error) +
        '</div>';
      return;
    }

    if (!res.items.length) {
      container.innerHTML =
        '<div class="state-box">No safety updates published yet. Create updates in <a class="link-anchor" href="./admin.html">Command Admin</a>.</div>';
      return;
    }

    container.innerHTML = '';
    res.items.forEach(function (post) {
      const article = document.createElement('article');
      article.className = 'glass-card post-card';

      article.innerHTML =
        '<div>' +
        '<div class="post-meta">' +
        '<span class="tag tag-olive">' +
        escapeHtml(post.category || 'Update') +
        '</span>' +
        '<time datetime="' +
        escapeHtml(post.publishedAt || '') +
        '">' +
        escapeHtml(formatDate(post.publishedAt)) +
        '</time>' +
        '</div>' +
        '<h3 style="margin-top: 12px; margin-bottom: 10px;">' +
        escapeHtml(post.title) +
        '</h3>' +
        '<p style="margin-bottom:0;">' +
        escapeHtml(post.summary) +
        '</p>' +
        '</div>' +
        '<div class="post-meta" style="padding-top: 10px; border-top: 1px solid var(--border-glass);">' +
        '<span>By ' +
        escapeHtml(post.author || 'SafeMe Team') +
        '</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-post-id="' +
        escapeHtml(post.id) +
        '">Read Briefing</button>' +
        '</div>';

      const btn = article.querySelector('[data-post-id]');
      if (btn) {
        btn.addEventListener('click', function () {
          onSelect(post);
        });
      }

      container.appendChild(article);
    });
  }

  function initModal() {
    const backdrop = document.getElementById('detail-modal');
    const titleEl = document.getElementById('modal-title');
    const badgeEl = document.getElementById('modal-badge');
    const bodyEl = document.getElementById('modal-body');
    const closeBtn = document.getElementById('modal-close');
    let lastFocused = null;

    function close() {
      if (!backdrop) return;
      backdrop.classList.remove('is-open');
      backdrop.setAttribute('aria-hidden', 'true');
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      }
    }

    function open(config) {
      if (!backdrop) return;
      lastFocused = document.activeElement;
      if (badgeEl) badgeEl.textContent = config.badge || 'Details';
      if (titleEl) titleEl.textContent = config.title || '';
      if (bodyEl) bodyEl.innerHTML = config.html || '';
      backdrop.classList.add('is-open');
      backdrop.setAttribute('aria-hidden', 'false');
      if (closeBtn) closeBtn.focus();
    }

    if (closeBtn) closeBtn.addEventListener('click', close);
    if (backdrop) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) close();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && backdrop && backdrop.classList.contains('is-open')) {
        close();
      }
    });

    return { open, close };
  }

  function initNavigation() {
    const toggle = document.getElementById('nav-toggle');
    const mobileNav = document.getElementById('nav-mobile');
    if (toggle && mobileNav) {
      toggle.addEventListener('click', function () {
        const open = mobileNav.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });

      mobileNav.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () {
          mobileNav.classList.remove('is-open');
          toggle.setAttribute('aria-expanded', 'false');
        });
      });
    }

    document.querySelectorAll('[data-scroll-blackbox]').forEach(function (cta) {
      cta.addEventListener('click', function () {
        const target = document.getElementById('emergency-profile');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initOledToggle();
    registerOfflineServiceWorker();

    const modal = initModal();
    const productsGrid = document.getElementById('products-grid');
    const postsGrid = document.getElementById('posts-grid');

    function openProductModal(item) {
      const features = (item.features || [])
        .map(function (f) {
          return '<li>' + escapeHtml(f) + '</li>';
        })
        .join('');

      modal.open({
        badge: item.tier || 'SafeMe Solution',
        title: item.name,
        html:
          '<p style="font-weight:700; color: var(--text-primary); margin-bottom: 10px;">' +
          escapeHtml(item.priceLabel || '') +
          '</p>' +
          '<p>' +
          escapeHtml(item.summary) +
          '</p>' +
          '<h4 style="margin: 16px 0 8px; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.04em; color: #D7DCAC;">Core Capabilities</h4>' +
          '<ul class="check-list" style="margin-bottom: 18px;">' +
          features +
          '</ul>' +
          '<div class="gps-panel" style="margin-bottom: 18px;">' +
          '<div><strong>Runtime Specs</strong><div class="gps-meta">' +
          escapeHtml(item.specs || '100% Software-Only | Offline-First') +
          '</div></div></div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:10px;">' +
          '<a href="#blackbox-modules" class="btn btn-primary" onclick="document.getElementById(\'modal-close\').click()">Open Emergency Blackbox</a>' +
          '<a href="./admin.html" class="btn btn-secondary">Edit in Command Admin</a>' +
          '</div>'
      });
    }

    function openPostModal(post) {
      modal.open({
        badge: (post.category || 'Update') + ' • ' + formatDate(post.publishedAt),
        title: post.title,
        html:
          '<p class="gps-meta" style="margin-bottom: 14px;">Published by ' +
          escapeHtml(post.author || 'SafeMe Team') +
          '</p>' +
          '<p style="font-weight:600; color: var(--text-primary);">' +
          escapeHtml(post.summary) +
          '</p>' +
          '<p>' +
          escapeHtml(post.body || post.summary) +
          '</p>'
      });
    }

    initNavigation();
    let mapApi = null;
    const blackboxApi = SafeMe.simulator.initBlackbox({
      onGpsChange: function (lat, lng, sourceLabel) {
        if (mapApi) mapApi.setUserPosition(lat, lng, sourceLabel);
      },
      onQuakeTrigger: function () {
        if (mapApi) mapApi.triggerEarthquakeWarning();
      }
    });

    if (SafeMe.emergencyMap && typeof SafeMe.emergencyMap.initEmergencyMap === 'function') {
      mapApi = SafeMe.emergencyMap.initEmergencyMap({
        onGpsLocked: function (lat, lng, sourceLabel) {
          if (blackboxApi) blackboxApi.setCoordinates(lat, lng, sourceLabel);
        },
        onSelectDestination: function (poi) {
          if (blackboxApi) blackboxApi.setCompassDestination(poi);
        },
        onEarthquakeTriggered: function () {
          if (blackboxApi) blackboxApi.startLastSecondBeacon(true);
        }
      });
    }

    renderProducts(productsGrid, openProductModal);
    renderPosts(postsGrid, openPostModal);
    SafeMe.motion.initBackgroundMotion();

    global.addEventListener('storage', function (e) {
      if (e.key === SafeMe.storage.KEYS.PRODUCTS) {
        renderProducts(productsGrid, openProductModal);
      } else if (e.key === SafeMe.storage.KEYS.POSTS) {
        renderPosts(postsGrid, openPostModal);
      }
    });
  });
})(window);

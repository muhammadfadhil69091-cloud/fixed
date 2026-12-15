/**
 * SafeMe: Offline Rescue — SAR Command Center (admin.html)
 * Demo authentication + Tactical SOS Queue Table + Products & Microblog CRUD
 */
(function (global) {
  'use strict';

  const SafeMe = (global.SafeMe = global.SafeMe || {});
  const DEMO_EMAIL = 'admin@safeme.demo';
  const DEMO_PASS = 'safeme2026';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimestamp(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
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
    applyOled(SafeMe.storage.getOledMode());
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        const next = !document.documentElement.classList.contains('oled-blackout');
        SafeMe.storage.setOledMode(next);
        applyOled(next);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initOledToggle();
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      (global.location.protocol === 'http:' || global.location.protocol === 'https:')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }

    const loginView = document.getElementById('admin-login-view');
    const dashboardView = document.getElementById('admin-dashboard-view');
    const loginForm = document.getElementById('login-form');
    const loginEmail = document.getElementById('login-email');
    const loginPass = document.getElementById('login-password');
    const loginError = document.getElementById('login-error');
    const logoutBtn = document.getElementById('logout-btn');
    const resetDemoBtn = document.getElementById('reset-demo-btn');
    const toastEl = document.getElementById('admin-toast');

    const tabButtons = document.querySelectorAll('[data-tab-target]');
    const tabPanels = document.querySelectorAll('[data-tab-panel]');

    const sosContainerEl = document.getElementById('sos-queue-container');
    const sosCountBadge = document.getElementById('sos-count-badge');
    const refreshSosBtn = document.getElementById('refresh-sos-btn');
    const clearSosBtn = document.getElementById('clear-sos-btn');

    const prodForm = document.getElementById('product-form');
    const prodIdInput = document.getElementById('prod-id');
    const prodNameInput = document.getElementById('prod-name');
    const prodTierInput = document.getElementById('prod-tier');
    const prodPriceInput = document.getElementById('prod-price');
    const prodSummaryInput = document.getElementById('prod-summary');
    const prodFeaturesInput = document.getElementById('prod-features');
    const prodSpecsInput = document.getElementById('prod-specs');
    const prodHighlightInput = document.getElementById('prod-highlighted');
    const prodErrorEl = document.getElementById('prod-error');
    const prodCancelBtn = document.getElementById('prod-cancel-btn');
    const prodSubmitBtn = document.getElementById('prod-submit-btn');
    const prodListEl = document.getElementById('admin-products-list');

    const postForm = document.getElementById('post-form');
    const postIdInput = document.getElementById('post-id');
    const postTitleInput = document.getElementById('post-title');
    const postCatInput = document.getElementById('post-category');
    const postDateInput = document.getElementById('post-date');
    const postAuthorInput = document.getElementById('post-author');
    const postSummaryInput = document.getElementById('post-summary');
    const postBodyInput = document.getElementById('post-body');
    const postErrorEl = document.getElementById('post-error');
    const postCancelBtn = document.getElementById('post-cancel-btn');
    const postSubmitBtn = document.getElementById('post-submit-btn');
    const postListEl = document.getElementById('admin-posts-list');

    let toastTimer = null;

    function showToast(msg) {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.classList.add('is-visible');
      if (toastTimer) global.clearTimeout(toastTimer);
      toastTimer = global.setTimeout(function () {
        toastEl.classList.remove('is-visible');
      }, 3200);
    }

    function setAuthenticated(isAuthed) {
      if (loginView) loginView.hidden = isAuthed;
      if (dashboardView) dashboardView.hidden = !isAuthed;
      if (logoutBtn) logoutBtn.hidden = !isAuthed;
      if (isAuthed) {
        renderSosQueue();
        renderAdminProducts();
        renderAdminPosts();
      }
    }

    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const target = btn.getAttribute('data-tab-target');
        tabButtons.forEach(function (b) {
          b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
        });
        tabPanels.forEach(function (panel) {
          panel.hidden = panel.getAttribute('data-tab-panel') !== target;
        });
      });
    });

    /* ======================================================================
       Tactical SOS Queue Table
       ====================================================================== */
    function renderSosQueue() {
      if (!sosContainerEl) return;
      sosContainerEl.innerHTML = '<div class="state-box">Loading incoming SOS packets...</div>';

      const res = SafeMe.storage.getSosQueue();
      if (!res.ok) {
        sosContainerEl.innerHTML =
          '<div class="state-box is-error">Failed to read SOS queue: ' + escapeHtml(res.error) + '</div>';
        return;
      }

      const items = res.items;
      if (sosCountBadge) {
        const activeCount = items.filter(function (i) {
          return i.triageState !== 'Resolved';
        }).length;
        sosCountBadge.textContent = activeCount + ' Active / ' + items.length + ' Total';
      }

      if (!items.length) {
        sosContainerEl.innerHTML =
          '<div class="state-box">Belum ada paket SOS masuk. Jalankan simulasi di <a class="link-anchor" href="./index.html#blackbox-modules">index.html</a> (Module 1 Last-Second Beacon / SMS Darurat) untuk melihat data kustom secara langsung.</div>';
        return;
      }

      const tableWrap = document.createElement('div');
      tableWrap.className = 'table-scroll';
      tableWrap.innerHTML =
        '<table class="tactical-table">' +
        '<thead><tr>' +
        '<th>Waktu &amp; Kanal</th>' +
        '<th>Status</th>' +
        '<th>Custom Victim Count</th>' +
        '<th>Custom Emergency Needs</th>' +
        '<th>GPS Coordinates</th>' +
        '<th>Medical Info &amp; Family</th>' +
        '<th>Relay / Triage</th>' +
        '</tr></thead>' +
        '<tbody id="sos-tbody"></tbody>' +
        '</table>';

      const tbody = tableWrap.querySelector('#sos-tbody');

      items.forEach(function (pkt) {
        const tr = document.createElement('tr');
        const pillClass =
          pkt.triageState === 'Resolved'
            ? 'status-pill--resolved'
            : pkt.statusCode === 'SAFE'
            ? 'status-pill--safe'
            : pkt.statusCode === 'MED'
            ? 'status-pill--med'
            : 'status-pill--evac';

        const isResolved = pkt.triageState === 'Resolved';
        const isRelayed = pkt.triageState === 'Relayed';

        tr.innerHTML =
          '<td>' +
          '<strong>' + escapeHtml(formatTimestamp(pkt.createdAt)) + '</strong>' +
          '<div class="gps-meta">' + escapeHtml(pkt.channel || 'Offline Relay') + '</div>' +
          '</td>' +
          '<td><span class="status-pill ' + pillClass + '">' + escapeHtml(pkt.status) + '</span></td>' +
          '<td><strong>' + escapeHtml(pkt.victimCount || '1 Orang') + '</strong></td>' +
          '<td style="max-width: 240px;">' + escapeHtml(pkt.emergencyNeeds || '-') + '</td>' +
          '<td>' +
          '<div class="gps-coords">' + escapeHtml(pkt.lat) + ', ' + escapeHtml(pkt.lng) + '</div>' +
          '<div class="gps-meta">' + escapeHtml(pkt.coordSource || 'GNSS') + '</div>' +
          '</td>' +
          '<td>' +
          '<div><strong>Gol. ' + escapeHtml(pkt.bloodType || '-') + '</strong></div>' +
          '<div class="gps-meta">' + escapeHtml(pkt.medicalNotes || '-') + '</div>' +
          '<div class="gps-meta">Kontak: ' + escapeHtml(pkt.familyContact || '112') + '</div>' +
          '</td>' +
          '<td>' +
          '<div style="margin-bottom:8px;"><span class="tag ' + (isResolved ? 'tag-olive' : 'tag-terracotta') + '">' +
          escapeHtml(pkt.triageState || 'Active') +
          '</span></div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px;">' +
          '<button type="button" class="btn btn-sm btn-secondary" data-relay-sos="' + escapeHtml(pkt.id) + '">' +
          (isRelayed ? 'Relayed ✓' : 'Mark Relayed') +
          '</button>' +
          '<button type="button" class="btn btn-sm ' + (isResolved ? 'btn-secondary' : 'btn-emerald') + '" data-resolve-sos="' + escapeHtml(pkt.id) + '">' +
          (isResolved ? 'Reopen' : 'Resolve') +
          '</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-del-sos="' + escapeHtml(pkt.id) + '">Del</button>' +
          '</div>' +
          '</td>';

        tr.querySelector('[data-relay-sos]').addEventListener('click', function () {
          updateSosTriage(pkt.id, 'Relayed');
        });
        tr.querySelector('[data-resolve-sos]').addEventListener('click', function () {
          updateSosTriage(pkt.id, isResolved ? 'Active' : 'Resolved');
        });
        tr.querySelector('[data-del-sos]').addEventListener('click', function () {
          const current = SafeMe.storage.getSosQueue();
          if (!current.ok) return;
          SafeMe.storage.saveSosQueue(current.items.filter(function (entry) { return entry.id !== pkt.id; }));
          renderSosQueue();
          showToast('Paket SOS dihapus.');
        });

        tbody.appendChild(tr);
      });

      sosContainerEl.innerHTML = '';
      sosContainerEl.appendChild(tableWrap);
    }

    function updateSosTriage(id, nextState) {
      const current = SafeMe.storage.getSosQueue();
      if (!current.ok) return;
      const updated = current.items.map(function (entry) {
        if (entry.id !== id) return entry;
        return Object.assign({}, entry, { triageState: nextState });
      });
      SafeMe.storage.saveSosQueue(updated);
      renderSosQueue();
      showToast('Status insiden diperbarui ke: ' + nextState);
    }

    if (refreshSosBtn) {
      refreshSosBtn.addEventListener('click', function () {
        renderSosQueue();
        showToast('SOS queue refreshed.');
      });
    }

    if (clearSosBtn) {
      clearSosBtn.addEventListener('click', function () {
        SafeMe.storage.saveSosQueue([]);
        renderSosQueue();
        showToast('Demo SOS queue cleared.');
      });
    }

    /* ======================================================================
       Products / SDK Tiers CRUD
       ====================================================================== */
    function resetProductForm() {
      if (!prodForm) return;
      prodForm.reset();
      prodIdInput.value = '';
      prodErrorEl.textContent = '';
      prodSubmitBtn.textContent = 'Save Solution Plan';
      prodCancelBtn.hidden = true;
    }

    function renderAdminProducts() {
      if (!prodListEl) return;
      prodListEl.innerHTML = '<div class="state-box">Loading solutions...</div>';

      const res = SafeMe.storage.getProducts();
      if (!res.ok) {
        prodListEl.innerHTML = '<div class="state-box is-error">' + escapeHtml(res.error) + '</div>';
        return;
      }

      if (!res.items.length) {
        prodListEl.innerHTML = '<div class="state-box">No solutions yet. Add one or click Reset Demo Data.</div>';
        return;
      }

      prodListEl.innerHTML = '';
      res.items.forEach(function (item) {
        const card = document.createElement('article');
        card.className = 'queue-item';
        card.innerHTML =
          '<div class="queue-item-head"><div>' +
          '<span class="tag tag-olive">' + escapeHtml(item.tier) + '</span> ' +
          (item.highlighted ? '<span class="tag tag-terracotta">Featured</span>' : '') +
          '<h3 style="margin: 8px 0 2px; font-size: 1.12rem;">' + escapeHtml(item.name) + '</h3>' +
          '<span class="gps-meta">' + escapeHtml(item.priceLabel) + ' • ' + escapeHtml(item.specs || '') + '</span>' +
          '</div></div>' +
          '<p style="margin-bottom:0; font-size: 0.9rem;">' + escapeHtml(item.summary) + '</p>' +
          '<div class="queue-actions">' +
          '<button type="button" class="btn btn-sm btn-secondary" data-edit-prod="' + escapeHtml(item.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-del-prod="' + escapeHtml(item.id) + '">Delete</button>' +
          '</div>';

        card.querySelector('[data-edit-prod]').addEventListener('click', function () {
          prodIdInput.value = item.id;
          prodNameInput.value = item.name;
          prodTierInput.value = item.tier;
          prodPriceInput.value = item.priceLabel;
          prodSummaryInput.value = item.summary;
          prodFeaturesInput.value = (item.features || []).join('\n');
          prodSpecsInput.value = item.specs || '';
          prodHighlightInput.checked = Boolean(item.highlighted);
          prodErrorEl.textContent = '';
          prodSubmitBtn.textContent = 'Update Solution Plan';
          prodCancelBtn.hidden = false;
          prodNameInput.focus();
        });

        card.querySelector('[data-del-prod]').addEventListener('click', function () {
          const current = SafeMe.storage.getProducts();
          if (!current.ok) return;
          SafeMe.storage.saveProducts(current.items.filter(function (p) { return p.id !== item.id; }));
          if (prodIdInput.value === item.id) resetProductForm();
          renderAdminProducts();
          showToast('Solution deleted.');
        });

        prodListEl.appendChild(card);
      });
    }

    if (prodForm) {
      prodForm.addEventListener('submit', function (e) {
        e.preventDefault();
        prodErrorEl.textContent = '';

        const name = prodNameInput.value.trim();
        const tier = prodTierInput.value.trim();
        const priceLabel = prodPriceInput.value.trim();
        const summary = prodSummaryInput.value.trim();
        const features = prodFeaturesInput.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        const specs = prodSpecsInput.value.trim();

        if (!name || !tier || !summary) {
          prodErrorEl.textContent = 'Plan name, tier badge, and summary are required.';
          return;
        }

        const current = SafeMe.storage.getProducts();
        if (!current.ok) {
          prodErrorEl.textContent = current.error;
          return;
        }

        const editingId = prodIdInput.value.trim();
        const entry = {
          id: editingId || SafeMe.storage.generateId('prod'),
          name: name,
          tier: tier,
          priceLabel: priceLabel || 'Contact Us',
          summary: summary,
          features: features.length ? features : ['Offline-first disaster readiness'],
          specs: specs || 'Software-only deployment',
          highlighted: prodHighlightInput.checked
        };

        const nextList = editingId
          ? current.items.map(function (p) { return p.id === editingId ? entry : p; })
          : [entry].concat(current.items);

        const saved = SafeMe.storage.saveProducts(nextList);
        if (!saved.ok) {
          prodErrorEl.textContent = saved.error;
          return;
        }

        resetProductForm();
        renderAdminProducts();
        showToast(editingId ? 'Solution updated.' : 'New solution created.');
      });
    }

    if (prodCancelBtn) prodCancelBtn.addEventListener('click', resetProductForm);

    /* ======================================================================
       Microblog / Safety Updates CRUD
       ====================================================================== */
    function resetPostForm() {
      if (!postForm) return;
      postForm.reset();
      postIdInput.value = '';
      postDateInput.value = new Date().toISOString().slice(0, 10);
      postErrorEl.textContent = '';
      postSubmitBtn.textContent = 'Publish Safety Update';
      postCancelBtn.hidden = true;
    }

    function renderAdminPosts() {
      if (!postListEl) return;
      postListEl.innerHTML = '<div class="state-box">Loading safety updates...</div>';

      const res = SafeMe.storage.getPosts();
      if (!res.ok) {
        postListEl.innerHTML = '<div class="state-box is-error">' + escapeHtml(res.error) + '</div>';
        return;
      }

      if (!res.items.length) {
        postListEl.innerHTML = '<div class="state-box">No microblog posts yet. Create one or click Reset Demo Data.</div>';
        return;
      }

      postListEl.innerHTML = '';
      res.items.forEach(function (post) {
        const card = document.createElement('article');
        card.className = 'queue-item';
        card.innerHTML =
          '<div class="queue-item-head">' +
          '<span class="tag tag-olive">' + escapeHtml(post.category) + '</span>' +
          '<span class="gps-meta">' + escapeHtml(post.publishedAt) + ' • ' + escapeHtml(post.author || 'SafeMe Team') + '</span>' +
          '</div>' +
          '<h3 style="margin: 4px 0; font-size: 1.12rem;">' + escapeHtml(post.title) + '</h3>' +
          '<p style="margin-bottom:0; font-size: 0.9rem;">' + escapeHtml(post.summary) + '</p>' +
          '<div class="queue-actions">' +
          '<button type="button" class="btn btn-sm btn-secondary" data-edit-post="' + escapeHtml(post.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-del-post="' + escapeHtml(post.id) + '">Delete</button>' +
          '</div>';

        card.querySelector('[data-edit-post]').addEventListener('click', function () {
          postIdInput.value = post.id;
          postTitleInput.value = post.title;
          postCatInput.value = post.category;
          postDateInput.value = post.publishedAt || new Date().toISOString().slice(0, 10);
          postAuthorInput.value = post.author || 'SafeMe Team';
          postSummaryInput.value = post.summary;
          postBodyInput.value = post.body || post.summary;
          postErrorEl.textContent = '';
          postSubmitBtn.textContent = 'Update Safety Briefing';
          postCancelBtn.hidden = false;
          postTitleInput.focus();
        });

        card.querySelector('[data-del-post]').addEventListener('click', function () {
          const current = SafeMe.storage.getPosts();
          if (!current.ok) return;
          SafeMe.storage.savePosts(current.items.filter(function (p) { return p.id !== post.id; }));
          if (postIdInput.value === post.id) resetPostForm();
          renderAdminPosts();
          showToast('Safety update deleted.');
        });

        postListEl.appendChild(card);
      });
    }

    if (postForm) {
      postForm.addEventListener('submit', function (e) {
        e.preventDefault();
        postErrorEl.textContent = '';

        const title = postTitleInput.value.trim();
        const category = postCatInput.value.trim();
        const publishedAt = postDateInput.value || new Date().toISOString().slice(0, 10);
        const author = postAuthorInput.value.trim() || 'SafeMe Command Desk';
        const summary = postSummaryInput.value.trim();
        const body = postBodyInput.value.trim() || summary;

        if (!title || !summary) {
          postErrorEl.textContent = 'Headline and summary are required.';
          return;
        }

        const current = SafeMe.storage.getPosts();
        if (!current.ok) {
          postErrorEl.textContent = current.error;
          return;
        }

        const editingId = postIdInput.value.trim();
        const entry = {
          id: editingId || SafeMe.storage.generateId('post'),
          title: title,
          category: category,
          publishedAt: publishedAt,
          author: author,
          summary: summary,
          body: body
        };

        const nextList = editingId
          ? current.items.map(function (p) { return p.id === editingId ? entry : p; })
          : [entry].concat(current.items);

        const saved = SafeMe.storage.savePosts(nextList);
        if (!saved.ok) {
          postErrorEl.textContent = saved.error;
          return;
        }

        resetPostForm();
        renderAdminPosts();
        showToast(editingId ? 'Safety update modified.' : 'Safety update published.');
      });
    }

    if (postCancelBtn) postCancelBtn.addEventListener('click', resetPostForm);

    /* ======================================================================
       Auth & Global Controls
       ====================================================================== */
    if (loginForm) {
      loginForm.addEventListener('submit', function (e) {
        e.preventDefault();
        loginError.textContent = '';
        const email = loginEmail.value.trim().toLowerCase();
        const pass = loginPass.value;

        if (!email || !pass) {
          loginError.textContent = 'Please enter both demo email and passphrase.';
          return;
        }
        if (email !== DEMO_EMAIL || pass !== DEMO_PASS) {
          loginError.textContent = 'Invalid demo credentials. Use admin@safeme.demo / safeme2026.';
          return;
        }

        SafeMe.storage.setAdminSession({ email: email, loggedInAt: new Date().toISOString() });
        setAuthenticated(true);
        showToast('Signed in to SAR Command Center.');
      });
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        SafeMe.storage.setAdminSession(null);
        setAuthenticated(false);
        showToast('Signed out of Command Demo.');
      });
    }

    if (resetDemoBtn) {
      resetDemoBtn.addEventListener('click', function () {
        const res = SafeMe.storage.resetDemoData();
        if (!res.ok) {
          showToast('Reset failed: ' + res.error);
          return;
        }
        resetProductForm();
        resetPostForm();
        renderAdminProducts();
        renderAdminPosts();
        showToast('Default demo products, safety zones, and briefings restored.');
      });
    }

    global.addEventListener('storage', function (e) {
      if (e.key === SafeMe.storage.KEYS.SOS_QUEUE && SafeMe.storage.getAdminSession()) {
        renderSosQueue();
        showToast('New incoming SOS packet received!');
      } else if (e.key === SafeMe.storage.KEYS.OLED_MODE) {
        initOledToggle();
      }
    });

    if (postDateInput && !postDateInput.value) {
      postDateInput.value = new Date().toISOString().slice(0, 10);
    }
    const existingSession = SafeMe.storage.getAdminSession();
    setAuthenticated(Boolean(existingSession && existingSession.email === DEMO_EMAIL));
    SafeMe.motion.initBackgroundMotion();
  });
})(window);

(() => {
  const THEME_KEY = 'huimian.theme';
  const MODES = ['dark', 'light', 'system'];
  const LABELS = { dark: '夜晚', light: '浅色', system: '随系统' };
  const ICONS = {
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>',
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 14.5A8.5 8.5 0 0 1 9.5 3.6a8.5 8.5 0 1 0 10.9 10.9Z"/></svg>',
    system: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12.5" rx="2.5"/><path d="M8.5 20h7M12 17v3"/></svg>'
  };

  const media = window.matchMedia('(prefers-color-scheme: dark)');

  // Default to Night ('dark') on first launch
  function getSavedMode() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return MODES.includes(saved) ? saved : 'dark';
    } catch {
      return 'dark';
    }
  }

  function resolveTheme(mode) {
    if (mode === 'light' || mode === 'dark') return mode;
    return media.matches ? 'dark' : 'light';
  }

  function applyTheme(mode) {
    const valid = MODES.includes(mode) ? mode : 'dark';
    document.documentElement.dataset.themeMode = valid;
    document.documentElement.dataset.theme = resolveTheme(valid);

    const cycleBtn = document.getElementById('theme-cycle');
    if (cycleBtn) {
      const nextIcon = ICONS[valid];
      const changed = cycleBtn.dataset.themeIcon !== valid;
      cycleBtn.dataset.themeIcon = valid;
      cycleBtn.innerHTML = nextIcon;
      if (changed) {
        cycleBtn.classList.remove('is-theme-swapping');
        void cycleBtn.offsetWidth;
        cycleBtn.classList.add('is-theme-swapping');
      }
      const label = `主题：${LABELS[valid]}`;
      cycleBtn.title = label;
      cycleBtn.setAttribute('aria-label', label);
    }

    document.querySelectorAll('[data-theme-option]').forEach((btn) => {
      const active = btn.getAttribute('data-theme-option') === valid;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const menuThemeLabel = document.getElementById('brand-menu-theme-label');
    if (menuThemeLabel) {
      menuThemeLabel.textContent = `切换主题（当前：${LABELS[valid]}）`;
    }
  }

  // Origin point + radius for the circular day/night reveal.
  function themeRevealOrigin(sourceEl) {
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    const rect = sourceEl?.getBoundingClientRect?.();
    if (rect && (rect.width || rect.height)) {
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
    return {
      x: Math.round(x),
      y: Math.round(y),
      radius: Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)))
    };
  }

  function setTheme(mode, sourceEl) {
    const valid = MODES.includes(mode) ? mode : 'dark';
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch {}
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && typeof document.startViewTransition === 'function') {
      const origin = themeRevealOrigin(sourceEl);
      try {
        const transition = document.startViewTransition(() => applyTheme(valid));
        transition.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${origin.x}px ${origin.y}px)`,
                  `circle(${origin.radius}px at ${origin.x}px ${origin.y}px)`
                ]
              },
              {
                duration: 520,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)'
              }
            );
          })
          .catch(() => {});
      } catch {
        applyTheme(valid);
      }
    } else {
      applyTheme(valid);
    }
  }

  const initialMode = getSavedMode();
  applyTheme(initialMode);
  // Persist the first-run default so other windows (overlay) match the main theme.
  try {
    if (localStorage.getItem(THEME_KEY) === null) localStorage.setItem(THEME_KEY, initialMode);
  } catch {}

  media.addEventListener('change', () => {
    if (getSavedMode() === 'system') setTheme('system');
  });

  // =========================================================
  // Window Behavior Preferences (minimize → overlay, close → background)
  // =========================================================
  const WINDOW_PREFS_KEY = 'huimian.windowPrefs';
  const DEFAULT_WINDOW_PREFS = { minimizeOverlay: false, closeBehavior: 'quit', stealth: false };

  function getWindowPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(WINDOW_PREFS_KEY) || 'null');
      const merged = { ...DEFAULT_WINDOW_PREFS, ...(raw && typeof raw === 'object' ? raw : {}) };
      return {
        minimizeOverlay: merged.minimizeOverlay === true,
        closeBehavior: merged.closeBehavior === 'background' ? 'background' : 'quit',
        stealth: merged.stealth === true
      };
    } catch {
      return { ...DEFAULT_WINDOW_PREFS };
    }
  }

  function pushWindowPrefs(prefs) {
    try {
      window.desktop?.windowPrefs?.(prefs);
    } catch {}
  }

  function syncWindowPrefsUi(prefs = getWindowPrefs()) {
    const toggle = document.getElementById('minimize-overlay');
    if (toggle) toggle.checked = prefs.minimizeOverlay;
    const stealthToggle = document.getElementById('stealth-mode');
    if (stealthToggle) stealthToggle.checked = prefs.stealth;
    document.querySelectorAll('[data-close-option]').forEach((btn) => {
      const active = btn.getAttribute('data-close-option') === prefs.closeBehavior;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function setWindowPrefs(patch) {
    const prefs = { ...getWindowPrefs(), ...patch };
    prefs.minimizeOverlay = prefs.minimizeOverlay === true;
    prefs.closeBehavior = prefs.closeBehavior === 'background' ? 'background' : 'quit';
    prefs.stealth = prefs.stealth === true;
    try {
      localStorage.setItem(WINDOW_PREFS_KEY, JSON.stringify(prefs));
    } catch {}
    pushWindowPrefs(prefs);
    syncWindowPrefsUi(prefs);
    return prefs;
  }


  // =========================================================
  // Styled delete confirmation with "今日不再提示"
  // =========================================================
  const DELETE_SKIP_KEY = 'huimian.deleteConfirmSkipDate';
  let deleteDialog = null;
  let deleteResolve = null;

  function todayStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function shouldSkipDeleteConfirm() {
    try {
      return localStorage.getItem(DELETE_SKIP_KEY) === todayStamp();
    } catch {
      return false;
    }
  }

  function finishDeleteConfirm(ok) {
    if (!deleteDialog || !deleteResolve) return;
    const skipInput = deleteDialog.querySelector('#confirm-delete-skip');
    if (ok && skipInput?.checked) {
      try {
        localStorage.setItem(DELETE_SKIP_KEY, todayStamp());
      } catch {}
    }
    deleteDialog.classList.add('hidden');
    const resolve = deleteResolve;
    deleteResolve = null;
    resolve(ok);
  }

  function ensureDeleteDialog() {
    if (deleteDialog) return deleteDialog;
    deleteDialog = document.createElement('div');
    deleteDialog.className = 'confirm-modal hidden';
    deleteDialog.setAttribute('role', 'presentation');
    deleteDialog.innerHTML = `
      <div class="confirm-card" role="dialog" aria-modal="true" aria-labelledby="confirm-delete-title" aria-describedby="confirm-delete-desc">
        <div class="confirm-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V4.5h6V7m3 0-.8 12.5H6.8L6 7m4 4v5.5m4-5.5V16.5"/></svg>
        </div>
        <h2 id="confirm-delete-title">删除这条面试记录？</h2>
        <p id="confirm-delete-desc" class="confirm-desc"></p>
        <label class="confirm-skip">
          <input type="checkbox" id="confirm-delete-skip">
          <span>今日不再提示</span>
        </label>
        <div class="confirm-actions">
          <button type="button" class="secondary" data-confirm-action="cancel">取消</button>
          <button type="button" class="confirm-danger" data-confirm-action="ok">删除</button>
        </div>
      </div>`;
    document.body.appendChild(deleteDialog);
    deleteDialog.addEventListener('click', (e) => {
      if (e.target === deleteDialog) {
        finishDeleteConfirm(false);
        return;
      }
      const btn = e.target.closest('[data-confirm-action]');
      if (!btn) return;
      finishDeleteConfirm(btn.getAttribute('data-confirm-action') === 'ok');
    });
    deleteDialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishDeleteConfirm(false);
      } else if (e.key === 'Tab') {
        const focusables = [...deleteDialog.querySelectorAll('button, input')].filter((el) => !el.disabled);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    return deleteDialog;
  }

  function confirmDeleteRecord(item) {
    if (shouldSkipDeleteConfirm()) return Promise.resolve(true);
    const dialog = ensureDeleteDialog();
    const title = item?.title ? `「${item.title}」` : '这条记录';
    dialog.querySelector('#confirm-delete-desc').textContent = `${title}的录音、字幕和 AI 复盘都会一并移除，删除后无法恢复。`;
    dialog.querySelector('#confirm-delete-skip').checked = false;
    dialog.classList.remove('hidden');
    requestAnimationFrame(() => {
      dialog.querySelector('[data-confirm-action="cancel"]')?.focus();
    });
    return new Promise((resolve) => {
      deleteResolve = resolve;
    });
  }

  window.HuimianUI = Object.assign(window.HuimianUI || {}, { confirmDeleteRecord });

  // =========================================================
  // Universal Custom Glass Dropdown Engine (Replaces ALL native <select> popups)
  // =========================================================
  let activeSelectPortal = null;
  function closeActiveSelectPortal() {
    if (!activeSelectPortal) return;
    const { portal, trigger } = activeSelectPortal;
    trigger.setAttribute('aria-expanded', 'false');
    portal.remove();
    activeSelectPortal = null;
  }

  function upgradeSelect(select) {
    if (!select || select.dataset.glassSelect === '1') return;
    if (select.classList.contains('native-provider') || select.closest('.provider-picker')) return;
    select.dataset.glassSelect = '1';
    select.classList.add('glass-select-native');
    select.tabIndex = -1;

    const isCompact = Boolean(select.closest('.recording-player'));
    const wrap = document.createElement('div');
    wrap.className = 'glass-select-wrap' + (isCompact ? ' is-compact' : '');

    // Preserve CSS grid placement (e.g. grid-area: speed in .recording-player)
    if (isCompact) wrap.style.gridArea = 'speed';

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'glass-select-trigger' + (isCompact ? ' is-compact' : '');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const ariaLbl = select.getAttribute('aria-label');
    if (ariaLbl) trigger.setAttribute('aria-label', ariaLbl);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'glass-select-label';
    const arrowSpan = document.createElement('span');
    arrowSpan.className = 'glass-select-chevron';
    arrowSpan.innerHTML = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m3.5 5.2 3.5 3.6 3.5-3.6"/></svg>';
    trigger.append(labelSpan, arrowSpan);
    wrap.appendChild(trigger);

    function syncLabel() {
      const opt = select.options[select.selectedIndex] || select.options[0];
      labelSpan.textContent = opt ? opt.textContent : '';
      trigger.disabled = select.disabled;
    }
    syncLabel();

    function openPortal() {
      if (select.disabled) return;
      if (activeSelectPortal && activeSelectPortal.trigger === trigger) {
        closeActiveSelectPortal();
        return;
      }
      closeActiveSelectPortal();

      const portal = document.createElement('div');
      portal.className = 'glass-select-portal' + (isCompact ? ' is-compact' : '');
      portal.setAttribute('role', 'listbox');

      const opts = Array.from(select.options);
      let focusIdx = Math.max(0, select.selectedIndex);

      const optionEls = opts.map((opt, idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'glass-select-option';
        item.setAttribute('role', 'option');
        const selected = idx === select.selectedIndex;
        item.setAttribute('aria-selected', selected ? 'true' : 'false');
        item.disabled = opt.disabled;

        const txt = document.createElement('span');
        txt.textContent = opt.textContent;
        const check = document.createElement('span');
        check.className = 'glass-select-check';
        check.textContent = selected ? '✓' : '';
        item.append(txt, check);

        item.addEventListener('click', (e) => {
          e.stopPropagation();
          if (opt.disabled) return;
          select.selectedIndex = idx;
          select.value = opt.value;
          syncLabel();
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
          closeActiveSelectPortal();
          trigger.focus();
        });
        portal.appendChild(item);
        return item;
      });

      document.body.appendChild(portal);
      const rect = trigger.getBoundingClientRect();
      const minW = Math.max(rect.width, isCompact ? 96 : 160);
      portal.style.minWidth = `${Math.round(minW)}px`;

      const portalRect = portal.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const openUpward = spaceBelow < portalRect.height && rect.top > portalRect.height + 12;

      let left = isCompact ? rect.right - portalRect.width : rect.left;
      left = Math.max(8, Math.min(left, window.innerWidth - portalRect.width - 8));
      portal.style.left = `${Math.round(left)}px`;
      if (openUpward) {
        portal.style.top = `${Math.round(rect.top - portalRect.height - 6)}px`;
        portal.classList.add('is-upward');
      } else {
        portal.style.top = `${Math.round(rect.bottom + 6)}px`;
      }

      trigger.setAttribute('aria-expanded', 'true');
      activeSelectPortal = { portal, trigger };
      if (optionEls[focusIdx]) optionEls[focusIdx].focus();

      portal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeActiveSelectPortal();
          trigger.focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          focusIdx = (focusIdx + 1) % optionEls.length;
          optionEls[focusIdx]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          focusIdx = (focusIdx - 1 + optionEls.length) % optionEls.length;
          optionEls[focusIdx]?.focus();
        }
      });
    }

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openPortal();
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPortal();
      }
    });

    select.addEventListener('change', syncLabel);
    const optObserver = new MutationObserver(syncLabel);
    optObserver.observe(select, { childList: true, subtree: true, attributes: true });
  }

  function upgradeAllSelects(root = document) {
    root.querySelectorAll?.('select').forEach(upgradeSelect);
    root.querySelectorAll?.('.picker-arrow').forEach((el) => {
      if (!el.querySelector('svg')) {
        el.innerHTML = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m3.5 5.2 3.5 3.6 3.5-3.6"/></svg>';
      }
    });
  }

  // =========================================================
  // Top-Left Brand Hover Mini-Menu ("小动画菜单")
  // =========================================================
  function setupBrandHoverMenu() {
    const brand = document.getElementById('brand-trigger');
    if (!brand) return;

    const menu = document.createElement('div');
    menu.className = 'brand-hover-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" class="brand-menu-item" data-brand-act="new-role" role="menuitem">
        <svg viewBox="0 0 20 20" fill="none"><path d="M10 4.2v11.6M4.2 10h11.6"/></svg>
        <span>新建面试角色</span>
      </button>
      <button type="button" class="brand-menu-item" data-brand-act="screen" role="menuitem">
        <svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="3.5" width="15" height="10.5" rx="2"/><path d="M7 17h6M10 14v3"/></svg>
        <span>选择共享画面</span>
      </button>
      <button type="button" class="brand-menu-item" data-brand-act="float" role="menuitem">
        <svg viewBox="0 0 20 20" fill="none"><rect x="2.5" y="4" width="15" height="12" rx="2"/><rect x="9.5" y="9" width="6" height="5" rx="1"/></svg>
        <span>开启悬浮窗</span>
      </button>
      <button type="button" class="brand-menu-item" data-brand-act="theme" role="menuitem">
        <svg viewBox="0 0 20 20" fill="none"><path d="M16.8 12.2A6.8 6.8 0 0 1 7.8 3.2a6.8 6.8 0 1 0 9 9Z"/></svg>
        <span id="brand-menu-theme-label">切换主题</span>
      </button>
      <div class="brand-menu-sep"></div>
      <button type="button" class="brand-menu-item" data-brand-act="dev" role="menuitem">
        <svg viewBox="0 0 20 20" fill="none"><path d="M6 14 14 6M8.5 6H14v5.5"/></svg>
        <span>联系开发者 ↗</span>
      </button>
    `;
    document.body.appendChild(menu);
    applyTheme(getSavedMode());

    let closeTimer = 0;
    let isOpen = false;

    function positionMenu() {
      const r = brand.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.round(r.left))}px`;
      menu.style.top = `${Math.round(r.bottom + 8)}px`;
    }

    function openMenu() {
      clearTimeout(closeTimer);
      positionMenu();
      isOpen = true;
      menu.classList.add('is-open');
      brand.classList.add('is-playing');
      brand.setAttribute('aria-expanded', 'true');
    }

    function scheduleClose() {
      clearTimeout(closeTimer);
      closeTimer = window.setTimeout(() => {
        isOpen = false;
        menu.classList.remove('is-open');
        brand.classList.remove('is-playing');
        brand.setAttribute('aria-expanded', 'false');
      }, 170);
    }

    brand.addEventListener('pointerenter', openMenu);
    brand.addEventListener('pointerleave', scheduleClose);
    menu.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    menu.addEventListener('pointerleave', scheduleClose);

    brand.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isOpen) scheduleClose();
      else openMenu();
    });

    brand.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (isOpen) scheduleClose();
        else {
          openMenu();
          menu.querySelector('button')?.focus();
        }
      } else if (e.key === 'Escape') {
        scheduleClose();
      }
    });

    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-brand-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-brand-act');
      menu.classList.remove('is-open');
      brand.classList.remove('is-playing');
      isOpen = false;

      if (act === 'new-role') {
        if (window.RoleDetail?.openNew) window.RoleDetail.openNew();
        else document.querySelector('.nav[data-view="materials"]')?.click();
      } else if (act === 'screen') {
        document.getElementById('choose')?.click();
      } else if (act === 'float') {
        document.getElementById('float')?.click();
      } else if (act === 'theme') {
        document.getElementById('theme-cycle')?.click();
      } else if (act === 'dev') {
        document.getElementById('contact-dev')?.click();
      }
    });
  }

  // =========================================================
  // Materials View — Inject Prominent "＋ 新建角色" Hub Card
  // =========================================================
  function setupMaterialsHub() {
    const materials = document.getElementById('materials');
    const cardsRoot = document.getElementById('domain-cards');
    if (!materials || !cardsRoot) return;
    materials.classList.add('cards-hub-mode');

    let syncing = false;
    function ensureNewRoleCard() {
      if (syncing) return;
      if (cardsRoot.querySelector('.new-role-card')) return;
      syncing = true;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'new-role-card spotlight-surface';
      card.innerHTML = `
        <span class="new-role-plus" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14"/></svg>
        </span>
        <div class="new-role-copy">
          <strong>新建角色</strong>
          <span>导入简历 AI 自动提取个人信息、工作与项目经历，或手动填写补充</span>
        </div>
      `;
      card.addEventListener('click', () => {
        if (window.RoleDetail?.openNew) window.RoleDetail.openNew();
      });
      cardsRoot.prepend(card);
      syncing = false;
    }

    ensureNewRoleCard();
    const obs = new MutationObserver(() => ensureNewRoleCard());
    obs.observe(cardsRoot, { childList: true });
  }

  function init() {
    applyTheme(getSavedMode());
    upgradeAllSelects(document);
    setupBrandHoverMenu();
    setupMaterialsHub();

    // Watch dynamically inserted selects (e.g. Review recording speed select & backup-api select)
    const domObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.tagName === 'SELECT') upgradeSelect(node);
          else if (node.querySelectorAll) upgradeAllSelects(node);
        }
      }
    });
    domObserver.observe(document.body, { childList: true, subtree: true });

    document.addEventListener('click', (e) => {
      if (activeSelectPortal && !activeSelectPortal.portal.contains(e.target) && !activeSelectPortal.trigger.contains(e.target)) {
        closeActiveSelectPortal();
      }
    });
    window.addEventListener('resize', closeActiveSelectPortal);
    document.addEventListener('scroll', (e) => {
      if (activeSelectPortal && !activeSelectPortal.portal.contains(e.target)) {
        closeActiveSelectPortal();
      }
    }, true);

    const cycleBtn = document.getElementById('theme-cycle');
    if (cycleBtn) {
      cycleBtn.addEventListener('click', () => {
        const current = getSavedMode();
        const next = MODES[(MODES.indexOf(current) + 1) % MODES.length];
        setTheme(next, cycleBtn);
        requestAnimationFrame(() => syncSegIndicators(false));
      });
    }

    // Shared sliding indicator for every segmented switch (theme, close behavior)
    function syncSegIndicator(seg, immediate = false) {
      const indicator = seg._lgIndicator;
      if (!indicator) return;
      const active = seg.querySelector('button[aria-pressed="true"]');
      if (!active || active.offsetWidth === 0) return;
      if (immediate) indicator.classList.add('is-instant');
      indicator.style.width = active.offsetWidth + 'px';
      indicator.style.transform = `translateX(${active.offsetLeft}px)`;
      seg.dataset.indicatorReady = 'true';
      if (immediate) {
        void indicator.offsetWidth;
        indicator.classList.remove('is-instant');
      }
    }
    const segmentedRoots = Array.from(document.querySelectorAll('.theme-segmented'));
    segmentedRoots.forEach((seg) => {
      const indicator = document.createElement('span');
      indicator.className = 'theme-seg-indicator is-instant';
      indicator.setAttribute('aria-hidden', 'true');
      seg.prepend(indicator);
      seg._lgIndicator = indicator;
      requestAnimationFrame(() => syncSegIndicator(seg, true));
    });
    function syncSegIndicators(immediate = false) {
      segmentedRoots.forEach((seg) => syncSegIndicator(seg, immediate));
    }

    // Shared sliding indicator for Sidebar navigation
    const sidebar = document.querySelector('.sidebar');
    let navIndicator = null;
    let navInitialized = false;
    function syncNavIndicator(immediate = false) {
      if (!sidebar || !navIndicator) return;
      const active = sidebar.querySelector('.nav.active');
      if (!active || active.offsetHeight === 0) {
        navIndicator.style.opacity = '0';
        return;
      }
      const snap = immediate || !navInitialized;
      if (snap) navIndicator.classList.add('is-instant');
      navIndicator.style.left = active.offsetLeft + 'px';
      navIndicator.style.width = active.offsetWidth + 'px';
      navIndicator.style.height = active.offsetHeight + 'px';
      navIndicator.style.transform = `translateY(${active.offsetTop}px)`;
      navIndicator.style.opacity = '1';
      sidebar.dataset.indicatorReady = 'true';
      navInitialized = true;
      if (snap) {
        void navIndicator.offsetWidth;
        navIndicator.classList.remove('is-instant');
      }
    }
    if (sidebar) {
      navIndicator = document.createElement('span');
      navIndicator.className = 'sidebar-nav-indicator is-instant';
      navIndicator.setAttribute('aria-hidden', 'true');
      sidebar.prepend(navIndicator);
      const navObserver = new MutationObserver(() => requestAnimationFrame(() => syncNavIndicator(false)));
      sidebar.querySelectorAll('.nav').forEach((el) => {
        navObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
      });
      const appEl = document.querySelector('.app');
      if (appEl) {
        const collapseObserver = new MutationObserver(() => {
          window.setTimeout(() => syncNavIndicator(true), 310);
        });
        collapseObserver.observe(appEl, { attributes: true, attributeFilter: ['class'] });
      }
      window.addEventListener('resize', () => {
        syncNavIndicator(true);
        syncSegIndicators(true);
      });
      requestAnimationFrame(() => syncNavIndicator(true));
    }

    document.querySelectorAll('[data-theme-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setTheme(btn.getAttribute('data-theme-option'), btn);
        requestAnimationFrame(() => syncSegIndicators(false));
      });
    });

    // Window behavior preferences: restore UI + keep the main process in sync
    syncWindowPrefsUi();
    pushWindowPrefs(getWindowPrefs());

    const minimizeOverlayToggle = document.getElementById('minimize-overlay');
    if (minimizeOverlayToggle) {
      minimizeOverlayToggle.addEventListener('change', () => {
        setWindowPrefs({ minimizeOverlay: minimizeOverlayToggle.checked });
      });
    }

    const stealthToggle = document.getElementById('stealth-mode');
    if (stealthToggle) {
      stealthToggle.addEventListener('change', () => {
        setWindowPrefs({ stealth: stealthToggle.checked });
      });
    }

    document.querySelectorAll('[data-close-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setWindowPrefs({ closeBehavior: btn.getAttribute('data-close-option') });
        requestAnimationFrame(() => syncSegIndicators(false));
      });
    });

    const settingsNav = document.querySelector('.nav[data-view="settings"]');
    if (settingsNav) {
      settingsNav.addEventListener('click', () => {
        requestAnimationFrame(() => syncSegIndicators(true));
      });
    }

    // Personal_web SpotlightCard effect (rAF throttled)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      const spotSelector = '.domain-card, .new-role-card, .panel, .spotlight-surface, .recording-player';
      let spotRaf = 0;
      document.addEventListener('pointermove', (e) => {
        const card = e.target?.closest?.(spotSelector);
        if (!card || spotRaf) return;
        spotRaf = requestAnimationFrame(() => {
          spotRaf = 0;
          const r = card.getBoundingClientRect();
          card.style.setProperty('--spot-x', `${Math.round(e.clientX - r.left)}px`);
          card.style.setProperty('--spot-y', `${Math.round(e.clientY - r.top)}px`);
        });
      }, { passive: true });
    }

    // Visible confirmation for silent settings save
    const saveBtn = document.getElementById('save');
    if (saveBtn) {
      let saveTimer = 0;
      const defaultLabel = saveBtn.textContent || '完成设置';
      saveBtn.addEventListener('click', () => {
        window.clearTimeout(saveTimer);
        saveBtn.textContent = '✓ 已保存设置';
        saveTimer = window.setTimeout(() => {
          saveBtn.textContent = defaultLabel;
        }, 1400);
      });
    }

    const contactBtn = document.getElementById('contact-dev');
    if (contactBtn) {
      contactBtn.addEventListener('click', () => {
        const url = 'https://fqxxzyw.cn';
        if (window.desktop && typeof window.desktop.openReviewLink === 'function') {
          window.desktop.openReviewLink(url);
        } else {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      });
    }

    // Buffered slower splash choreography (~2.35s) + smooth 620ms fade-out
    const splash = document.getElementById('app-splash');
    if (splash) {
      const fill = splash.querySelector('.splash-buffer-fill');
      if (fill && !reduced) {
        requestAnimationFrame(() => {
          fill.style.width = '74%';
          window.setTimeout(() => { fill.style.width = '100%'; }, 1450);
        });
      }
      const holdMs = reduced ? 120 : 2300;
      const fadeMs = reduced ? 0 : 640;
      window.setTimeout(() => {
        splash.classList.add('splash-exit');
        window.setTimeout(() => {
          splash.remove();
          window.setTimeout(() => {
            document.documentElement.dataset.booted = 'true';
          }, 520);
        }, fadeMs);
      }, holdMs);
    } else {
      document.documentElement.dataset.booted = 'true';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();

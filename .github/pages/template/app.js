(function () {
  'use strict';

  var CATEGORY_COLORS = {
    'AI与技术': 'var(--cat-ai)',
    'AI教育': 'var(--cat-edu)',
    '产品与商业': 'var(--cat-biz)',
    '开发与运维': 'var(--cat-dev)',
    'Web3与金融': 'var(--cat-web3)',
    '其他': 'var(--cat-other)'
  };

  var SUBTYPE_META = {
    github: { label: 'GitHub', short: 'GitHub' },
    web: { label: '网页文章', short: '网页' },
    text: { label: '文字笔记', short: '文字' },
    image: { label: '图片截图', short: '图片' },
    file: { label: '文档附件', short: '文档' }
  };

  var PDFJS_LOCAL_SCRIPT = './vendor/pdfjs/pdf.min.js';
  var PDFJS_LOCAL_WORKER = './vendor/pdfjs/pdf.worker.min.js';
  var PDFJS_LOCAL_CMAPS = './vendor/pdfjs/cmaps/';
  var PDFJS_LOCAL_FONTS = './vendor/pdfjs/standard_fonts/';
  var pdfjsLoadPromise = null;
  var activePdfCleanup = null;

  var state = {
    data: null,
    postCache: {},
    // Navigation & filter state
    railView: 'all', // 'all' | '7d' | '30d' | 'favs' | 'cat:<name>'
    category: 'all',
    range: 'all',
    onlyFavs: false,
    subtype: 'all',
    series: '',
    keyword: '',
    feedQuery: '',
    filterPanelOpen: false,
    // Reader state
    canvasMode: 'post', // 'post' | 'series' | 'timeline' | 'tags'
    activePostId: '',
    recallHistory: [], // [{ id, title }]
    filteredIds: [],
    focusMode: false,
    lastRandomId: '',
    // Special views
    timelineDate: '',
    tagHubMode: 'agg',
    tagHubSort: 'count',
    tagHubQuery: '',
    tagHubSelected: '',
    // Persistent bookmarks
    favs: loadFavSet(),
    // Modals
    cmdOpen: false,
    cmdSelectedIdx: 0,
    cmdItems: [],
    lightboxZoom: 1
  };

  // DOM refs
  var workbenchEl = document.getElementById('workbench');
  var paneRailEl = document.getElementById('paneRail');
  var railBackdropEl = document.getElementById('railBackdrop');
  var railNavEl = document.getElementById('railNav');
  var listHeadingEl = document.getElementById('listHeading');
  var listCountBadgeEl = document.getElementById('listCountBadge');
  var filterPopoverBtn = document.getElementById('filterPopoverBtn');
  var filterActiveDotEl = document.getElementById('filterActiveDot');
  var listFilterPanelEl = document.getElementById('listFilterPanel');
  var listActiveStripEl = document.getElementById('listActiveStrip');
  var feedSearchInputEl = document.getElementById('feedSearchInput');
  var feedSearchClearEl = document.getElementById('feedSearchClear');
  var feedListEl = document.getElementById('feedList');
  var readerTopbarEl = document.getElementById('readerTopbar');
  var readerCanvasEl = document.getElementById('readerCanvas');
  var searchModalEl = document.getElementById('searchModal');
  var cmdInputEl = document.getElementById('cmdInput');
  var cmdClearBtn = document.getElementById('cmdClearBtn');
  var cmdResultsEl = document.getElementById('cmdResults');
  var cmdCountEl = document.getElementById('cmdCount');
  var lightboxModalEl = document.getElementById('lightboxModal');
  var lightboxStageEl = document.getElementById('lightboxStage');
  var lightboxImgEl = document.getElementById('lightboxImg');
  var lightboxCaptionEl = document.getElementById('lightboxCaption');
  var lightboxZoomResetEl = document.getElementById('lightboxZoomReset');
  var lightboxOpenRawEl = document.getElementById('lightboxOpenRaw');
  var heatmapTooltipEl = document.getElementById('heatmapTooltip');

  /* ========================================================================
     Utilities & Persistence
     ======================================================================== */
  function saveStorage(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  function loadFavSet() {
    try {
      var raw = localStorage.getItem('openhub-favs');
      var arr = raw ? JSON.parse(raw) : [];
      var s = {};
      if (Array.isArray(arr)) arr.forEach(function (id) { s[id] = true; });
      return s;
    } catch (e) { return {}; }
  }

  function saveFavSet() {
    try { localStorage.setItem('openhub-favs', JSON.stringify(Object.keys(state.favs))); } catch (e) {}
  }

  function isFav(id) { return !!state.favs[id]; }
  function favCount() { return Object.keys(state.favs).length; }

  function toggleFav(id) {
    if (state.favs[id]) delete state.favs[id];
    else state.favs[id] = true;
    saveFavSet();
    renderRail();
    if (state.onlyFavs) {
      renderFeed(false);
    } else {
      updateFeedItemStar(id);
    }
    if (state.canvasMode === 'post' && state.activePostId === id) {
      renderReaderTopbar(state.postCache[id] || findPostMeta(id));
    }
  }

  function updateFeedItemStar(id) {
    var el = feedListEl.querySelector('[data-feed-id="' + id + '"]');
    if (!el) return;
    var existing = el.querySelector('.feed-item-star');
    if (isFav(id) && !existing) {
      var top = el.querySelector('.feed-item-top');
      if (top) top.insertAdjacentHTML('beforeend', '<span class="feed-item-star" title="已收藏">' + starSvg(12, true) + '</span>');
    } else if (!isFav(id) && existing) {
      existing.remove();
    }
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeKw(raw) {
    var s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (s.length > 4 && s.endsWith('s') && !/(ss|us|is|js|ts|os|as|cs)$/.test(s)) s = s.slice(0, -1);
    return s;
  }

  function catColor(cat) { return CATEGORY_COLORS[cat] || 'var(--cat-other)'; }

  function isLocalhost() {
    var h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || window.location.protocol === 'file:';
  }

  function isMobileViewport() {
    return window.innerWidth <= 768;
  }

  function starSvg(size, filled) {
    var sz = size || 14;
    if (filled) {
      return '<svg viewBox="0 0 16 16" width="' + sz + '" height="' + sz + '" fill="currentColor" aria-hidden="true"><path d="M8 1.4l2.05 4.15 4.58.67-3.32 3.23.78 4.56L8 11.86l-4.09 2.15.78-4.56-3.32-3.23 4.58-.67L8 1.4z"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="1.45" aria-hidden="true"><path d="M8 1.8l1.85 3.76 4.15.6-3 2.93.71 4.13L8 11.27l-3.71 1.95.71-4.13-3-2.93 4.15-.6L8 1.8z" stroke-linejoin="round"/></svg>';
  }

  function subtypeLabel(post) {
    if (post.subtype === 'file') {
      return post.docExt ? post.docExt.toUpperCase() : '文档';
    }
    return (SUBTYPE_META[post.subtype] && SUBTYPE_META[post.subtype].short) || '文字';
  }

  function findPostMeta(id) {
    if (!state.data) return null;
    for (var i = 0; i < state.data.posts.length; i++) {
      if (state.data.posts[i].id === id) return state.data.posts[i];
    }
    return null;
  }

  function withinRange(dateStr, range) {
    if (range === 'all' || !dateStr) return true;
    var days = range === '7d' ? 7 : (range === '30d' ? 30 : 0);
    if (!days) return true;
    var anchorStr = state.data && state.data.site && state.data.site.latestDate ? state.data.site.latestDate : '';
    var refMs = Math.max(Date.now(), anchorStr ? new Date(anchorStr + 'T23:59:59').getTime() : 0);
    var postMs = new Date(dateStr + 'T12:00:00').getTime();
    return (refMs - postMs) <= days * 86400000;
  }

  function postMatchesKeyword(post, kw) {
    if (!kw) return true;
    var target = normalizeKw(kw);
    var all = (post.tags || []).concat(post.keywords || []);
    for (var i = 0; i < all.length; i++) {
      if (normalizeKw(all[i]) === target) return true;
    }
    return false;
  }

  function tokenizeQuery(q) {
    return (q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function matchPostQuery(post, terms) {
    if (!terms.length) return true;
    var hay = (
      post.title + ' ' +
      post.summary + ' ' +
      post.category + ' ' +
      (post.series || '') + ' ' +
      (post.tags || []).join(' ') + ' ' +
      (post.keywords || []).join(' ') + ' ' +
      (post.repo || '') + ' ' +
      (post.searchText || '')
    ).toLowerCase();
    return terms.every(function (t) { return hay.indexOf(t) !== -1; });
  }

  function scorePost(post, terms) {
    var score = 0;
    var titleL = post.title.toLowerCase();
    var sumL = post.summary.toLowerCase();
    var seriesL = (post.series || '').toLowerCase();
    var tagsL = ((post.tags || []).join(' ') + ' ' + (post.keywords || []).join(' ')).toLowerCase();
    var bodyL = (post.searchText || '').toLowerCase();

    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      var hit = false;
      if (titleL.indexOf(t) !== -1) { score += titleL.startsWith(t) ? 14 : 10; hit = true; }
      if (seriesL.indexOf(t) !== -1) { score += 9; hit = true; }
      if (tagsL.indexOf(t) !== -1) { score += 7; hit = true; }
      if (sumL.indexOf(t) !== -1) { score += 5; hit = true; }
      if (post.category.toLowerCase().indexOf(t) !== -1) { score += 3; hit = true; }
      if (bodyL.indexOf(t) !== -1) { score += 2; hit = true; }
      if (!hit) return 0;
    }
    return score;
  }

  function extractSnippet(post, terms) {
    if (!terms.length) return post.summary || '';
    var sumL = (post.summary || '').toLowerCase();
    if (terms.some(function (t) { return sumL.indexOf(t) !== -1; })) return post.summary;
    var body = post.searchText || '';
    var bodyL = body.toLowerCase();
    for (var i = 0; i < terms.length; i++) {
      var idx = bodyL.indexOf(terms[i]);
      if (idx !== -1) {
        var s = Math.max(0, idx - 30);
        var e = Math.min(body.length, idx + 90);
        return (s > 0 ? '…' : '') + body.slice(s, e) + (e < body.length ? '…' : '');
      }
    }
    return post.summary || '';
  }

  function highlightText(text, terms) {
    var safe = esc(text);
    if (!terms || !terms.length) return safe;
    terms.forEach(function (term) {
      if (!term) return;
      var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      safe = safe.replace(new RegExp('(' + escaped + ')', 'gi'), '<mark>$1</mark>');
    });
    return safe;
  }

  /* ========================================================================
     Mobile Rail Drawer & Reading Sheet Helpers
     ======================================================================== */
  function openMobileRail() {
    paneRailEl.classList.add('is-open');
    railBackdropEl.hidden = false;
  }

  function closeMobileRail() {
    paneRailEl.classList.remove('is-open');
    railBackdropEl.hidden = true;
  }

  function setMobileReading(on) {
    workbenchEl.classList.toggle('mobile-reading', !!on);
  }

  function toggleFocusMode(forceVal) {
    state.focusMode = typeof forceVal === 'boolean' ? forceVal : !state.focusMode;
    workbenchEl.classList.toggle('is-focus', state.focusMode);
    if (state.canvasMode === 'post' && state.activePostId) {
      renderReaderTopbar(state.postCache[state.activePostId] || findPostMeta(state.activePostId));
    }
  }

  /* ========================================================================
     Pane 1: Left Navigation Rail
     ======================================================================== */
  function countRange(rangeKey) {
    return state.data.posts.filter(function (p) { return withinRange(p.date, rangeKey); }).length;
  }

  function renderRail() {
    if (!state.data) return;
    var total = state.data.site.totalPosts;
    var cnt7 = countRange('7d');
    var cnt30 = countRange('30d');
    var cntFav = favCount();

    var catItemsHtml = state.data.categories.map(function (c) {
      var active = state.canvasMode === 'post' && state.railView === 'cat:' + c.name;
      return (
        '<button type="button" class="rail-item' + (active ? ' active' : '') + '" data-rail-cat="' + esc(c.name) + '">' +
          '<span class="rail-item-left"><span class="cat-dot" style="--cat-color:' + catColor(c.name) + '"></span><span>' + esc(c.name) + '</span></span>' +
          '<span class="rail-count">' + c.count + '</span>' +
        '</button>'
      );
    }).join('');

    railNavEl.innerHTML =
      '<div class="rail-group">' +
        '<div class="rail-group-title">文库</div>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'post' && state.railView === 'all' ? ' active' : '') + '" data-rail-smart="all">' +
          '<span class="rail-item-left"><span>全部归档</span></span><span class="rail-count">' + total + '</span>' +
        '</button>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'post' && state.railView === '7d' ? ' active' : '') + '" data-rail-smart="7d">' +
          '<span class="rail-item-left"><span>近 7 天</span></span><span class="rail-count">' + cnt7 + '</span>' +
        '</button>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'post' && state.railView === '30d' ? ' active' : '') + '" data-rail-smart="30d">' +
          '<span class="rail-item-left"><span>近 30 天</span></span><span class="rail-count">' + cnt30 + '</span>' +
        '</button>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'post' && state.railView === 'favs' ? ' active' : '') + '" data-rail-smart="favs">' +
          '<span class="rail-item-left"><span style="color:var(--gold)">★</span><span>我的收藏</span></span><span class="rail-count">' + cntFav + '</span>' +
        '</button>' +
      '</div>' +

      '<div class="rail-group">' +
        '<div class="rail-group-title">行业领域</div>' +
        catItemsHtml +
      '</div>' +

      '<div class="rail-group">' +
        '<div class="rail-group-title">探索与回忆</div>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'series' ? ' active' : '') + '" data-rail-mode="series">' +
          '<span class="rail-item-left"><span>系列脉络</span></span>' +
          '<span class="rail-count">' + (state.data.series ? state.data.series.length : 0) + '</span>' +
        '</button>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'timeline' ? ' active' : '') + '" data-rail-mode="timeline">' +
          '<span class="rail-item-left"><span>时间线热力图</span></span>' +
        '</button>' +
        '<button type="button" class="rail-item' + (state.canvasMode === 'tags' ? ' active' : '') + '" data-rail-mode="tags">' +
          '<span class="rail-item-left"><span>关键词专题</span></span>' +
          '<span class="rail-count">' + (state.data.keywords ? state.data.keywords.length : 0) + '</span>' +
        '</button>' +
        '<button type="button" class="rail-item" id="railRandomBtn">' +
          '<span class="rail-item-left"><span>🎲 随机回顾</span></span>' +
        '</button>' +
      '</div>';

    railNavEl.querySelectorAll('[data-rail-smart]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var wasSpecial = state.canvasMode !== 'post';
        var key = btn.getAttribute('data-rail-smart');
        state.railView = key;
        state.category = 'all';
        state.series = '';
        state.keyword = '';
        state.range = (key === '7d' || key === '30d') ? key : 'all';
        state.onlyFavs = key === 'favs';
        state.canvasMode = 'post';
        closeMobileRail();
        setMobileReading(false);
        renderRail();
        renderFeed(true, wasSpecial);
      });
    });

    railNavEl.querySelectorAll('[data-rail-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var wasSpecial = state.canvasMode !== 'post';
        var cat = btn.getAttribute('data-rail-cat');
        state.railView = 'cat:' + cat;
        state.category = cat;
        state.range = 'all';
        state.onlyFavs = false;
        state.series = '';
        state.keyword = '';
        state.canvasMode = 'post';
        closeMobileRail();
        setMobileReading(false);
        renderRail();
        renderFeed(true, wasSpecial);
      });
    });

    railNavEl.querySelectorAll('[data-rail-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-rail-mode');
        closeMobileRail();
        if (mode === 'series') openSeriesCanvas();
        else if (mode === 'timeline') openTimelineCanvas();
        else if (mode === 'tags') openTagsCanvas();
      });
    });

    var randBtn = document.getElementById('railRandomBtn');
    if (randBtn) {
      randBtn.addEventListener('click', function () {
        closeMobileRail();
        var pool = state.filteredIds.length ? state.filteredIds : state.data.posts.map(function (p) { return p.id; });
        if (!pool.length) return;
        var cands = pool.length > 1 ? pool.filter(function (id) { return id !== state.lastRandomId; }) : pool;
        var pick = cands[Math.floor(Math.random() * cands.length)];
        state.lastRandomId = pick;
        state.recallHistory = [];
        openPost(pick, { enterMobileReading: true, scrollFeedToActive: true });
      });
    }
  }

  /* ========================================================================
     Pane 2: Middle Clean Reading Feed
     ======================================================================== */
  function getFilteredPosts() {
    var terms = tokenizeQuery(state.feedQuery);
    var res = state.data.posts.filter(function (p) {
      if (state.onlyFavs && !isFav(p.id)) return false;
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.subtype !== 'all' && p.subtype !== state.subtype) return false;
      if (!withinRange(p.date, state.range)) return false;
      if (state.series && p.series !== state.series) return false;
      if (state.keyword && !postMatchesKeyword(p, state.keyword)) return false;
      if (terms.length && !matchPostQuery(p, terms)) return false;
      return true;
    });
    // When focusing a specific series, sort chronologically ascending (earliest -> latest)
    if (state.series) {
      res = res.slice().sort(function (a, b) {
        return a.date !== b.date ? a.date.localeCompare(b.date) : a.title.localeCompare(b.title);
      });
    }
    return res;
  }

  function renderFilterPanel() {
    var subtypes = ['all', 'github', 'web', 'text', 'image', 'file'];
    var subHtml = subtypes.map(function (st) {
      var label = st === 'all' ? '全部' : SUBTYPE_META[st].label;
      var cnt = st === 'all' ? state.data.site.totalPosts : (state.data.subtypes[st] || 0);
      if (st !== 'all' && cnt === 0) return '';
      return '<button type="button" class="quiet-chip' + (state.subtype === st ? ' active' : '') + '" data-fp-sub="' + st + '">' + label + '</button>';
    }).join('');

    var ranges = [
      { k: 'all', l: '不限' },
      { k: '7d', l: '近 7 天' },
      { k: '30d', l: '近 30 天' }
    ];
    var rngHtml = ranges.map(function (r) {
      return '<button type="button" class="quiet-chip' + (state.range === r.k ? ' active' : '') + '" data-fp-range="' + r.k + '">' + r.l + '</button>';
    }).join('');

    var favTools = state.onlyFavs
      ? '<div><div class="filter-section-label">收藏夹迁移</div><div class="filter-chip-row">' +
          '<button type="button" class="quiet-chip" id="exportFavsBtn">导出收藏 JSON</button>' +
          '<button type="button" class="quiet-chip" id="importFavsBtn">导入收藏 JSON</button>' +
        '</div></div>'
      : '';

    listFilterPanelEl.innerHTML =
      '<div><div class="filter-section-label">内容形态</div><div class="filter-chip-row">' + subHtml + '</div></div>' +
      '<div><div class="filter-section-label">归档时间</div><div class="filter-chip-row">' + rngHtml + '</div></div>' +
      favTools;

    listFilterPanelEl.querySelectorAll('[data-fp-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.subtype = btn.getAttribute('data-fp-sub');
        renderFilterPanel();
        renderFeed(true);
      });
    });

    listFilterPanelEl.querySelectorAll('[data-fp-range]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.range = btn.getAttribute('data-fp-range');
        if (state.railView === '7d' || state.railView === '30d') {
          state.railView = state.range === 'all' ? 'all' : state.range;
          renderRail();
        }
        renderFilterPanel();
        renderFeed(true);
      });
    });

    var expBtn = document.getElementById('exportFavsBtn');
    if (expBtn) {
      expBtn.addEventListener('click', function () {
        var payload = JSON.stringify(Object.keys(state.favs));
        navigator.clipboard.writeText(payload).then(function () {
          expBtn.textContent = '已复制 ✓';
          setTimeout(function () { expBtn.textContent = '导出收藏 JSON'; }, 1600);
        }).catch(function () { window.prompt('复制以下收藏 JSON：', payload); });
      });
    }

    var impBtn = document.getElementById('importFavsBtn');
    if (impBtn) {
      impBtn.addEventListener('click', function () {
        var raw = window.prompt('粘贴之前导出的收藏 JSON 数组：');
        if (!raw) return;
        try {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            arr.forEach(function (id) { if (typeof id === 'string') state.favs[id] = true; });
            saveFavSet();
            renderRail();
            renderFeed(true);
          }
        } catch (e) { window.alert('JSON 格式不正确'); }
      });
    }
  }

  function currentListHeading() {
    if (state.series) return '系列 · ' + state.series;
    if (state.keyword) return '#' + state.keyword;
    if (state.onlyFavs) return '我的收藏';
    if (state.category !== 'all') return state.category;
    if (state.range === '7d') return '近 7 天';
    if (state.range === '30d') return '近 30 天';
    return '全部归档';
  }

  function renderFeed(autoSelectFirst, forceReopenReader) {
    if (!state.data) return;
    var posts = getFilteredPosts();
    state.filteredIds = posts.map(function (p) { return p.id; });

    listHeadingEl.textContent = currentListHeading();
    listCountBadgeEl.textContent = posts.length + ' 篇';

    var hasSubFilter = state.subtype !== 'all' || (state.range !== 'all' && state.railView !== state.range);
    filterActiveDotEl.hidden = !hasSubFilter;

    // Active filter reset strip
    var activeBits = [];
    if (state.series) activeBits.push('系列「' + state.series + '」按时间正序');
    if (state.keyword) activeBits.push('关键词 #' + state.keyword);
    if (state.subtype !== 'all') activeBits.push(SUBTYPE_META[state.subtype].label);
    if (state.range !== 'all' && state.railView !== state.range) activeBits.push(state.range === '7d' ? '近 7 天' : '近 30 天');

    if (activeBits.length) {
      listActiveStripEl.hidden = false;
      listActiveStripEl.innerHTML =
        '<span>已筛选：' + esc(activeBits.join(' · ')) + '</span>' +
        '<button type="button" class="text-action-link" id="clearSecondaryFilterBtn">清除</button>';
      var clrBtn = document.getElementById('clearSecondaryFilterBtn');
      if (clrBtn) {
        clrBtn.addEventListener('click', function () {
          state.series = '';
          state.keyword = '';
          state.subtype = 'all';
          if (state.railView !== '7d' && state.railView !== '30d') state.range = 'all';
          renderFilterPanel();
          renderFeed(true);
        });
      }
    } else {
      listActiveStripEl.hidden = true;
    }

    if (!posts.length) {
      feedListEl.innerHTML =
        '<div class="feed-empty">' +
          '<p>' + (state.onlyFavs ? '还没有收藏内容，阅读时点击右上角 ☆ 即可收藏。' : '当前条件下没有匹配的归档。') + '</p>' +
          '<button type="button" class="text-action-link" id="feedResetAllBtn">查看全部归档</button>' +
        '</div>';
      var resetAll = document.getElementById('feedResetAllBtn');
      if (resetAll) {
        resetAll.addEventListener('click', function () {
          state.railView = 'all';
          state.category = 'all';
          state.range = 'all';
          state.onlyFavs = false;
          state.subtype = 'all';
          state.keyword = '';
          state.feedQuery = '';
          feedSearchInputEl.value = '';
          feedSearchClearEl.hidden = true;
          renderRail();
          renderFilterPanel();
          renderFeed(true);
        });
      }
      return;
    }

    feedListEl.innerHTML = posts.map(function (p) {
      var active = state.canvasMode === 'post' && state.activePostId === p.id;
      var starMark = isFav(p.id)
        ? '<span class="feed-item-star" title="已收藏">' + starSvg(12, true) + '</span>'
        : '';
      var metaParts = [
        '<span class="meta-mono">' + esc(p.date.slice(5)) + '</span>',
        '<span>' + esc(p.category) + '</span>',
        '<span' + (p.subtype === 'file' ? ' class="meta-accent"' : '') + '>' + esc(subtypeLabel(p)) + '</span>'
      ];
      if (p.stars) {
        metaParts.push('<span class="meta-mono">★' + esc(p.stars) + '</span>');
      }
      if (p.series && !state.series) {
        metaParts.push('<span class="meta-accent">脉络: ' + esc(p.series) + '</span>');
      }

      return (
        '<button type="button" class="feed-item' + (active ? ' active' : '') + '" data-feed-id="' + esc(p.id) + '">' +
          '<div class="feed-item-top">' +
            '<h2 class="feed-item-title">' + esc(p.title) + '</h2>' +
            starMark +
          '</div>' +
          '<p class="feed-item-summary">' + esc(p.summary) + '</p>' +
          '<div class="feed-item-meta">' + metaParts.join('<span>·</span>') + '</div>' +
        '</button>'
      );
    }).join('');

    feedListEl.querySelectorAll('[data-feed-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-feed-id');
        state.recallHistory = [];
        openPost(id, { enterMobileReading: true });
      });
    });

    // On desktop, keep the right reading canvas populated seamlessly
    if (autoSelectFirst && state.canvasMode === 'post' && !isMobileViewport()) {
      if (!state.activePostId || state.filteredIds.indexOf(state.activePostId) === -1) {
        openPost(posts[0].id, { enterMobileReading: false, silentUrl: true });
      } else if (forceReopenReader) {
        openPost(state.activePostId, { enterMobileReading: false, silentUrl: false });
      }
    }
  }

  function highlightActiveFeedItem(postId, scrollIntoView) {
    feedListEl.querySelectorAll('.feed-item').forEach(function (el) {
      var on = state.canvasMode === 'post' && el.getAttribute('data-feed-id') === postId;
      el.classList.toggle('active', on);
      if (on && scrollIntoView) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  }

  /* ========================================================================
     Same-Origin PDF.js Reader (Preserved & Integrated)
     ======================================================================== */
  function cleanupPdfViewer() {
    if (typeof activePdfCleanup === 'function') {
      try { activePdfCleanup(); } catch (e) {}
      activePdfCleanup = null;
    }
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfjsLoadPromise) return pdfjsLoadPromise;
    pdfjsLoadPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = PDFJS_LOCAL_SCRIPT;
      script.async = true;
      script.onload = function () {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_LOCAL_WORKER;
          resolve(window.pdfjsLib);
        } else {
          pdfjsLoadPromise = null;
          reject(new Error('同源 PDF.js 初始化失败'));
        }
      };
      script.onerror = function () {
        pdfjsLoadPromise = null;
        reject(new Error('未找到内置 PDF.js 资源（可切换到原生模式或下载查看）'));
      };
      document.head.appendChild(script);
    });
    return pdfjsLoadPromise;
  }

  function mountPdfJsViewer(container, pdfUrl) {
    cleanupPdfViewer();

    var destroyed = false;
    var pdfDoc = null;
    var zoom = 1.0;
    var currentPage = 1;
    var totalPages = 0;
    var renderVersion = 0;
    var pageEntries = [];
    var lazyObserver = null;
    var activeObserver = null;

    container.innerHTML =
      '<div class="pdfjs-shell">' +
        '<div class="pdfjs-controls" data-pdf-controls hidden>' +
          '<div class="pdfjs-ctrl-group">' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-prev>‹ 上一页</button>' +
            '<span class="pdfjs-page-indicator" data-pdf-page-ind>1 / 1</span>' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-next>下一页 ›</button>' +
          '</div>' +
          '<div class="pdfjs-ctrl-group">' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-zoom-out>−</button>' +
            '<button type="button" class="pdfjs-ctrl-btn pdfjs-zoom-indicator" data-pdf-zoom-reset>100%</button>' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-zoom-in>+</button>' +
          '</div>' +
        '</div>' +
        '<div class="pdfjs-container" data-pdf-scroll>' +
          '<div class="pdfjs-status">' +
            '<div data-pdf-status-text>正在加载 PDF 引擎与文档...</div>' +
            '<div class="pdfjs-progress-wrap"><div class="pdfjs-progress-bar" data-pdf-progress></div></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    var controlsEl = container.querySelector('[data-pdf-controls]');
    var scrollHost = container.querySelector('[data-pdf-scroll]');
    var statusText = container.querySelector('[data-pdf-status-text]');
    var progressBar = container.querySelector('[data-pdf-progress]');
    var prevBtn = container.querySelector('[data-pdf-prev]');
    var nextBtn = container.querySelector('[data-pdf-next]');
    var pageIndicator = container.querySelector('[data-pdf-page-ind]');
    var zoomOutBtn = container.querySelector('[data-pdf-zoom-out]');
    var zoomResetBtn = container.querySelector('[data-pdf-zoom-reset]');
    var zoomInBtn = container.querySelector('[data-pdf-zoom-in]');

    activePdfCleanup = function () {
      destroyed = true;
      renderVersion++;
      if (lazyObserver) lazyObserver.disconnect();
      if (activeObserver) activeObserver.disconnect();
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        try { pdfDoc.destroy(); } catch (e) {}
      }
    };

    function updateNavUi() {
      pageIndicator.textContent = '第 ' + currentPage + ' / ' + totalPages + ' 页';
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= totalPages;
      zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
      zoomOutBtn.disabled = zoom <= 0.6;
      zoomInBtn.disabled = zoom >= 2.2;
    }

    function computeTargetWidth() {
      var hostW = (scrollHost.clientWidth || 720) - 32;
      var baseW = Math.min(Math.max(hostW, 250), 820);
      return Math.round(baseW * zoom);
    }

    function renderSinglePage(entry, version) {
      if (destroyed || !pdfDoc || entry.rendering || entry.renderedVersion === version) return;
      entry.rendering = true;

      pdfDoc.getPage(entry.num).then(function (page) {
        if (destroyed || version !== renderVersion) { entry.rendering = false; return; }
        var baseVp = page.getViewport({ scale: 1 });
        var targetCssWidth = computeTargetWidth();
        var cssScale = targetCssWidth / baseVp.width;
        var dpr = Math.min(window.devicePixelRatio || 1.5, 2.25);
        var renderVp = page.getViewport({ scale: cssScale * dpr });

        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(renderVp.width);
        canvas.height = Math.floor(renderVp.height);
        canvas.style.width = targetCssWidth + 'px';
        canvas.style.height = Math.round(baseVp.height * cssScale) + 'px';

        entry.wrap.style.width = targetCssWidth + 'px';
        var ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        return page.render({ canvasContext: ctx, viewport: renderVp }).promise.then(function () {
          if (destroyed || version !== renderVersion) return;
          entry.host.innerHTML = '';
          entry.host.style.minHeight = '0';
          entry.host.appendChild(canvas);
          entry.renderedVersion = version;
          entry.rendering = false;
        });
      }).catch(function () { entry.rendering = false; });
    }

    function buildPagesSkeleton(firstAspectRatio) {
      scrollHost.innerHTML = '';
      pageEntries = [];
      var targetW = computeTargetWidth();
      var estH = Math.round(targetW * firstAspectRatio);

      for (var p = 1; p <= totalPages; p++) {
        var wrap = document.createElement('div');
        wrap.className = 'pdfjs-page-wrap';
        wrap.style.width = targetW + 'px';
        wrap.setAttribute('data-pdf-page', String(p));

        var host = document.createElement('div');
        host.className = 'pdfjs-page-canvas-host';
        host.style.minHeight = estH + 'px';
        host.innerHTML = '<span class="pdfjs-page-placeholder">正在渲染第 ' + p + ' 页...</span>';

        var footer = document.createElement('div');
        footer.className = 'pdfjs-page-num';
        footer.textContent = '第 ' + p + ' / ' + totalPages + ' 页';

        wrap.appendChild(host);
        wrap.appendChild(footer);
        scrollHost.appendChild(wrap);
        pageEntries.push({ num: p, wrap: wrap, host: host, rendering: false, renderedVersion: -1 });
      }

      if ('IntersectionObserver' in window) {
        lazyObserver = new IntersectionObserver(function (entries) {
          entries.forEach(function (ev) {
            if (ev.isIntersecting) {
              var num = Number(ev.target.getAttribute('data-pdf-page'));
              if (pageEntries[num - 1]) renderSinglePage(pageEntries[num - 1], renderVersion);
            }
          });
        }, { root: scrollHost, rootMargin: '500px 0px' });

        activeObserver = new IntersectionObserver(function (entries) {
          var best = null;
          entries.forEach(function (ev) {
            if (ev.isIntersecting && (!best || ev.intersectionRatio > best.intersectionRatio)) best = ev;
          });
          if (best) {
            currentPage = Number(best.target.getAttribute('data-pdf-page')) || currentPage;
            updateNavUi();
          }
        }, { root: scrollHost, threshold: [0.25, 0.5, 0.75] });

        pageEntries.forEach(function (item) {
          lazyObserver.observe(item.wrap);
          activeObserver.observe(item.wrap);
        });
      }

      if (pageEntries[0]) renderSinglePage(pageEntries[0], renderVersion);
      if (pageEntries[1]) renderSinglePage(pageEntries[1], renderVersion);
    }

    function applyZoom(newZoom) {
      zoom = Math.min(2.2, Math.max(0.6, Math.round(newZoom * 100) / 100));
      renderVersion++;
      updateNavUi();
      var targetW = computeTargetWidth();
      pageEntries.forEach(function (item) {
        item.wrap.style.width = targetW + 'px';
        item.renderedVersion = -1;
        item.rendering = false;
      });
      var start = Math.max(0, currentPage - 2);
      var end = Math.min(pageEntries.length - 1, currentPage + 1);
      for (var i = start; i <= end; i++) renderSinglePage(pageEntries[i], renderVersion);
    }

    function scrollToPage(num) {
      var clamped = Math.min(totalPages, Math.max(1, num));
      var entry = pageEntries[clamped - 1];
      if (!entry) return;
      currentPage = clamped;
      updateNavUi();
      entry.wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
      renderSinglePage(entry, renderVersion);
    }

    prevBtn.addEventListener('click', function () { scrollToPage(currentPage - 1); });
    nextBtn.addEventListener('click', function () { scrollToPage(currentPage + 1); });
    zoomOutBtn.addEventListener('click', function () { applyZoom(zoom - 0.2); });
    zoomInBtn.addEventListener('click', function () { applyZoom(zoom + 0.2); });
    zoomResetBtn.addEventListener('click', function () { applyZoom(1.0); });

    loadPdfJs()
      .then(function (pdfjsLib) {
        if (destroyed) return;
        var task = pdfjsLib.getDocument({
          url: pdfUrl,
          cMapUrl: PDFJS_LOCAL_CMAPS,
          cMapPacked: true,
          standardFontDataUrl: PDFJS_LOCAL_FONTS
        });
        task.onProgress = function (prog) {
          if (destroyed || !progressBar) return;
          if (prog && prog.total > 0) {
            var pct = Math.min(100, Math.round((prog.loaded / prog.total) * 100));
            progressBar.style.width = pct + '%';
            if (statusText) statusText.textContent = '正在下载 PDF 文档... ' + pct + '%';
          }
        };
        return task.promise;
      })
      .then(function (pdf) {
        if (destroyed || !pdf) return;
        pdfDoc = pdf;
        totalPages = pdf.numPages;
        currentPage = 1;
        return pdf.getPage(1).then(function (firstPage) {
          var vp = firstPage.getViewport({ scale: 1 });
          var ratio = vp.width > 0 ? (vp.height / vp.width) : 1.414;
          controlsEl.hidden = false;
          updateNavUi();
          buildPagesSkeleton(ratio);
        });
      })
      .catch(function (err) {
        if (destroyed) return;
        scrollHost.innerHTML =
          '<div class="pdfjs-status">' +
            '<p>' + esc(err && err.message ? err.message : 'PDF 加载失败') + '</p>' +
            '<div style="display:flex;gap:8px;justify-content:center">' +
              '<a class="btn-primary" href="' + esc(pdfUrl) + '" target="_blank" rel="noopener noreferrer">新标签打开 PDF ↗</a>' +
              '<a class="btn-secondary" href="' + esc(pdfUrl) + '" download>下载原件</a>' +
            '</div>' +
          '</div>';
      });
  }

  /* ========================================================================
     Pane 3: Right Permanent Reading Canvas
     ======================================================================== */
  function fetchPostDetail(id) {
    if (state.postCache[id]) return Promise.resolve(state.postCache[id]);
    return fetch('./data/posts/' + encodeURIComponent(id) + '.json')
      .then(function (r) { if (!r.ok) throw new Error('Not found'); return r.json(); })
      .then(function (post) { state.postCache[id] = post; return post; });
  }

  function renderReaderTopbar(post) {
    if (!post) {
      readerTopbarEl.innerHTML = '';
      return;
    }

    var listIds = state.filteredIds.length ? state.filteredIds : state.data.posts.map(function (p) { return p.id; });
    var idx = listIds.indexOf(post.id);
    var prevId = idx > 0 ? listIds[idx - 1] : '';
    var nextId = (idx >= 0 && idx < listIds.length - 1) ? listIds[idx + 1] : '';
    var hist = state.recallHistory.length ? state.recallHistory[state.recallHistory.length - 1] : null;
    var favOn = isFav(post.id);

    var leftControls =
      '<button type="button" class="topbar-btn mobile-back-btn" id="mobileBackBtn">← 列表</button>' +
      '<button type="button" class="topbar-btn focus-toggle-btn" id="focusToggleBtn" title="切换专注阅读模式 (F)">' +
        (state.focusMode ? '退出专注' : '专注阅读') +
      '</button>' +
      (hist
        ? '<button type="button" class="topbar-btn topbar-back-chip" id="recallBackBtn" title="回到上一篇">← 回到：' + esc(hist.title) + '</button>'
        : '<button type="button" class="topbar-btn" id="readerPrevBtn"' + (prevId ? '' : ' disabled') + ' title="上一篇 (↑)">‹</button>' +
          '<button type="button" class="topbar-btn" id="readerNextBtn"' + (nextId ? '' : ' disabled') + ' title="下一篇 (↓)">›</button>');

    var rightControls =
      '<button type="button" class="topbar-btn' + (favOn ? ' is-fav' : '') + '" id="readerFavBtn" title="' + (favOn ? '取消收藏' : '加入收藏') + '">' +
        starSvg(14, favOn) + '<span>' + (favOn ? '已收藏' : '收藏') + '</span>' +
      '</button>' +
      (post.externalUrl
        ? '<a class="topbar-btn is-primary-link" href="' + esc(post.externalUrl) + '" target="_blank" rel="noopener noreferrer">' +
            (post.subtype === 'github' ? 'GitHub ↗' : '原链接 ↗') +
          '</a>'
        : '') +
      '<button type="button" class="topbar-btn" id="copyShareUrlBtn" title="复制本篇直达链接">复制链接</button>' +
      '<a class="topbar-btn" href="' + esc(post.githubUrl) + '" target="_blank" rel="noopener noreferrer" title="在 GitHub 查看 Markdown 源文件">MD ↗</a>';

    readerTopbarEl.innerHTML =
      '<div class="reader-topbar-left">' + leftControls + '</div>' +
      '<div class="reader-topbar-right">' + rightControls + '</div>';

    var mb = document.getElementById('mobileBackBtn');
    if (mb) mb.addEventListener('click', function () { setMobileReading(false); });

    var fb = document.getElementById('focusToggleBtn');
    if (fb) fb.addEventListener('click', function () { toggleFocusMode(); });

    var rb = document.getElementById('recallBackBtn');
    if (rb) {
      rb.addEventListener('click', function () {
        var last = state.recallHistory.pop();
        if (last) openPost(last.id, { enterMobileReading: true, scrollFeedToActive: true });
      });
    }

    var pb = document.getElementById('readerPrevBtn');
    if (pb && prevId) pb.addEventListener('click', function () { state.recallHistory = []; openPost(prevId, { enterMobileReading: true, scrollFeedToActive: true }); });

    var nb = document.getElementById('readerNextBtn');
    if (nb && nextId) nb.addEventListener('click', function () { state.recallHistory = []; openPost(nextId, { enterMobileReading: true, scrollFeedToActive: true }); });

    var favBtn = document.getElementById('readerFavBtn');
    if (favBtn) favBtn.addEventListener('click', function () { toggleFav(post.id); });

    var shareBtn = document.getElementById('copyShareUrlBtn');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        var url = window.location.origin + window.location.pathname + '#/post/' + encodeURIComponent(post.id);
        navigator.clipboard.writeText(url).then(function () {
          shareBtn.textContent = '已复制 ✓';
          setTimeout(function () { shareBtn.textContent = '复制链接'; }, 1500);
        });
      });
    }
  }

  function buildPrimaryBodyHtml(post) {
    if (post.subtype === 'text') {
      var charCount = (post.rawText || '').replace(/\s+/g, '').length;
      return (
        '<section class="note-reading-area">' +
          '<div class="note-reading-head">' +
            '<span>原稿 · ' + charCount + ' 字</span>' +
            '<button type="button" class="text-action-link" data-copy-raw-text>复制原文</button>' +
          '</div>' +
          '<div class="note-reading-body prose">' + (post.originalHtml || '<p>（无正文）</p>') + '</div>' +
        '</section>'
      );
    }

    if (post.subtype === 'image') {
      var imgs = post.images || [];
      var first = imgs[0];
      var media = imgs.length
        ? '<section class="media-stage">' +
            '<div class="media-stage-head">' +
              '<span>原图（点击可全屏缩放）</span>' +
              (first
                ? '<div class="media-stage-actions">' +
                    '<button type="button" class="text-action-link" data-open-hero-lb>全屏放大</button>' +
                    '<a class="text-action-link" href="' + esc(first.src) + '" target="_blank" rel="noopener noreferrer">新标签原图 ↗</a>' +
                    '<a class="text-action-link" href="' + esc(first.src) + '" download>下载</a>' +
                  '</div>'
                : '') +
            '</div>' +
            '<div class="media-stage-canvas">' +
              imgs.map(function (im) {
                return (
                  '<figure class="media-stage-item">' +
                    '<img src="' + esc(im.src) + '" alt="' + esc(im.alt) + '" data-lightbox-img />' +
                    (im.alt ? '<figcaption>' + esc(im.alt) + '</figcaption>' : '') +
                  '</figure>'
                );
              }).join('') +
            '</div>' +
          '</section>'
        : '';

      var extra = post.originalHtml ? '<div class="prose" data-article-prose>' + post.originalHtml + '</div>' : '';
      return media + extra;
    }

    if (post.subtype === 'file' && post.docUrl) {
      var ext = (post.docExt || '').toLowerCase();
      var extUpper = ext ? ext.toUpperCase() : 'FILE';
      var hasSizeInMeta = /\b(?:KB|MB|GB|字节)\b/i.test(post.docMeta || '');
      var metaStr = [hasSizeInMeta ? '' : post.docSize, post.docMeta].filter(Boolean).join(' · ');
      var modeHtml = '';
      var extraTools = '';
      var bodyHtml = '';
      var usePdfjs = !!(state.data && state.data.site && state.data.site.hasPdfjs);

      if (ext === 'pdf') {
        modeHtml =
          '<div class="segmented">' +
            '<button type="button" class="seg-btn' + (usePdfjs ? ' active' : '') + '" data-pdf-mode="pdfjs">PDF.js</button>' +
            '<button type="button" class="seg-btn' + (!usePdfjs ? ' active' : '') + '" data-pdf-mode="native">原生</button>' +
          '</div>';
        bodyHtml = usePdfjs
          ? '<div class="pdfjs-container"><div class="pdfjs-status">正在初始化同源 PDF.js 阅读器...</div></div>'
          : '<iframe class="pdf-embed-frame" src="' + esc(post.docUrl) + '#view=FitH&toolbar=1" title="' + esc(post.title) + '"></iframe>';
      } else if (ext === 'docx' && (post.docPreviewHtml || post.docxHtml)) {
        modeHtml =
          '<div class="segmented">' +
            '<button type="button" class="seg-btn active" data-docx-mode="web">网页版</button>' +
            '<button type="button" class="seg-btn" data-docx-mode="office">Office 原版</button>' +
          '</div>';
        bodyHtml = '<div class="docx-paper-wrap"><div class="docx-paper">' + (post.docPreviewHtml || post.docxHtml) + '</div></div>';
      } else if ((ext === 'md' || ext === 'markdown' || ext === 'txt') && post.docPreviewHtml) {
        if (post.docRawText) extraTools = '<button type="button" class="stage-btn" data-copy-doc-raw>复制全文</button>';
        bodyHtml = '<div class="docx-paper-wrap"><div class="docx-paper prose">' + post.docPreviewHtml + '</div></div>';
      } else {
        bodyHtml =
          '<div class="office-notice"><p>该格式暂不支持内嵌预览。</p><a class="btn-primary" href="' + esc(post.docUrl) + '" download>下载原件</a></div>';
      }

      return (
        '<section class="doc-viewer" data-doc-viewer>' +
          '<div class="stage-toolbar">' +
            '<div class="stage-toolbar-left">' +
              '<span class="doc-ext-pill">' + esc(extUpper) + '</span>' +
              '<span>' + esc(post.docName || post.title) + '</span>' +
              (metaStr ? '<span class="stage-meta-muted">' + esc(metaStr) + '</span>' : '') +
            '</div>' +
            '<div class="stage-toolbar-right">' +
              modeHtml + extraTools +
              '<button type="button" class="stage-btn" data-toggle-fs>全屏</button>' +
              (ext === 'pdf' ? '<a class="stage-btn" href="' + esc(post.docUrl) + '" target="_blank" rel="noopener noreferrer">新标签 ↗</a>' : '') +
              '<a class="stage-btn" href="' + esc(post.docUrl) + '" download>下载</a>' +
            '</div>' +
          '</div>' +
          '<div class="doc-viewer-body" data-doc-viewer-body>' + bodyHtml + '</div>' +
        '</section>' +
        (post.originalHtml ? '<div class="prose" data-article-prose>' + post.originalHtml + '</div>' : '')
      );
    }

    return '<div class="prose" data-article-prose>' + (post.originalHtml || '') + '</div>';
  }

  function buildSeriesThreadHtml(post) {
    var si = post.seriesInfo;
    if (!si || !si.items || si.items.length < 2) return '';

    var itemsHtml = si.items.map(function (item) {
      var isCur = item.id === post.id;
      return (
        '<button type="button" class="series-node' + (isCur ? ' is-current' : '') + '" data-series-open="' + esc(item.id) + '"' + (isCur ? ' aria-current="page"' : '') + '>' +
          '<span class="series-node-main">' +
            '<span class="series-node-date">' + esc(item.date) + '</span>' +
            '<span class="series-node-title">' + esc(item.title) + '</span>' +
          '</span>' +
          '<span class="series-node-tag">' + (isCur ? '当前阅读' : '→') + '</span>' +
        '</button>'
      );
    }).join('');

    return (
      '<section class="series-thread-box" aria-label="系列脉络">' +
        '<div class="series-thread-head">' +
          '<span class="series-thread-title">' +
            '<span>系列脉络 · ' + esc(si.name) + '</span>' +
            '<span class="series-thread-badge">第 ' + (si.index + 1) + ' / ' + si.count + ' 篇</span>' +
          '</span>' +
          '<span class="series-thread-actions">' +
            '<button type="button" class="text-action-link" data-filter-series="' + esc(si.name) + '">在中栏连读</button>' +
          '</span>' +
        '</div>' +
        '<div class="series-timeline-list">' + itemsHtml + '</div>' +
      '</section>'
    );
  }

  function buildFooterRecallHtml(post) {
    var kwItems = post.keywordItems && post.keywordItems.length
      ? post.keywordItems
      : (post.tags || []).map(function (t) { return { name: t, count: 1 }; });

    var kwHtml = kwItems.length
      ? '<div class="kw-line">' +
          '<span class="kw-line-label">关键词</span>' +
          kwItems.map(function (k) {
            return (
              '<button type="button" class="kw-link" data-jump-kw="' + esc(k.name) + '">' +
                '<span>#' + esc(k.name) + '</span>' +
                (k.count >= 2 ? '<span class="kw-num">' + k.count + '</span>' : '') +
              '</button>'
            );
          }).join('') +
        '</div>'
      : '';

    var related = post.related || [];
    var recallHtml = related.length
      ? '<div class="recall-block">' +
          '<h3 class="recall-block-title">相似内容 · 关键词串联回忆</h3>' +
          '<div class="recall-rows">' +
            related.map(function (r) {
              var sharedText = (r.shared || []).map(function (s) { return '#' + s; }).join('  ');
              return (
                '<button type="button" class="recall-row" data-recall-id="' + esc(r.id) + '">' +
                  '<div class="recall-row-head">' +
                    '<span class="recall-row-title">' + esc(r.title) + '</span>' +
                    '<span class="recall-row-meta">' + esc(r.category) + ' · ' + esc(r.date) + '</span>' +
                  '</div>' +
                  '<p class="recall-row-summary">' + esc(r.summary) + '</p>' +
                  (sharedText ? '<span class="recall-row-shared">共同关键词：' + esc(sharedText) + '</span>' : '') +
                '</button>'
              );
            }).join('') +
          '</div>' +
        '</div>'
      : '';

    return '<footer class="reader-footer">' + kwHtml + recallHtml + '</footer>';
  }

  function openPost(postId, opts) {
    if (!postId) return;
    cleanupPdfViewer();
    state.canvasMode = 'post';
    state.activePostId = postId;

    if (opts && opts.enterMobileReading && isMobileViewport()) {
      setMobileReading(true);
    }

    renderRail();
    highlightActiveFeedItem(postId, !!(opts && opts.scrollFeedToActive));

    if (!(opts && opts.silentUrl) && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', '#/post/' + encodeURIComponent(postId));
    }

    var meta = findPostMeta(postId);
    renderReaderTopbar(meta);
    readerCanvasEl.scrollTop = 0;

    if (!state.postCache[postId]) {
      readerCanvasEl.innerHTML = '<div class="loading-shell"><div class="spinner"></div><span>正在载入正文...</span></div>';
    }

    fetchPostDetail(postId)
      .then(function (post) {
        if (state.canvasMode !== 'post' || state.activePostId !== postId) return;
        document.title = post.title + ' · OpenHub';
        renderReaderTopbar(post);

        var isWide = post.subtype === 'file' || post.subtype === 'image';
        var metaParts = [
          '<span class="reader-meta-cat">' + esc(post.category) + '</span>',
          '<span class="reader-meta-mono">' + esc(post.date) + '</span>',
          '<span>' + esc(subtypeLabel(post)) + '</span>'
        ];
        if (post.repo) metaParts.push('<span class="reader-meta-mono">' + esc(post.repo) + '</span>');
        if (post.stars) metaParts.push('<span class="reader-meta-mono">★ ' + esc(post.stars) + '</span>');
        if (post.language) metaParts.push('<span>' + esc(post.language) + '</span>');

        var summaryHtml = post.summary
          ? '<p class="summary-lead">' + esc(post.summary) + '</p>'
          : '';

        var legacyHtml = post.analysisHtml
          ? '<details class="md-details legacy-analysis">' +
              '<summary class="md-summary">' +
                '<span>历史归档附带：AI 核心分析与要点（点击展开）</span>' +
                '<svg class="details-chevron" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
              '</summary>' +
              '<div class="md-details-body prose">' + post.analysisHtml + '</div>' +
            '</details>'
          : '';

        readerCanvasEl.innerHTML =
          '<article class="reader-article' + (isWide ? ' is-wide' : '') + '">' +
            '<div class="reader-meta-line">' + metaParts.join('<span>·</span>') + '</div>' +
            '<h1 class="reader-title">' + esc(post.title) + '</h1>' +
            summaryHtml +
            buildSeriesThreadHtml(post) +
            buildPrimaryBodyHtml(post) +
            legacyHtml +
            buildFooterRecallHtml(post) +
          '</article>';

        readerCanvasEl.scrollTop = 0;
        bindReaderInteractions(post);
      })
      .catch(function () {
        if (state.activePostId !== postId) return;
        readerCanvasEl.innerHTML = '<div class="feed-empty"><p>未能找到这篇归档内容。</p></div>';
      });
  }

  function bindReaderInteractions(post) {
    // Auto-expand first <details> for URL/GitHub posts so content is immediately readable
    if (post.subtype === 'github' || post.subtype === 'web') {
      var proseEl = readerCanvasEl.querySelector('[data-article-prose]');
      if (proseEl) {
        var firstDetails = proseEl.querySelector('details.md-details');
        if (firstDetails) firstDetails.setAttribute('open', '');
      }
    }

    var copyRawBtn = readerCanvasEl.querySelector('[data-copy-raw-text]');
    if (copyRawBtn) {
      copyRawBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.rawText || '').then(function () {
          copyRawBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyRawBtn.textContent = '复制原文'; }, 1500);
        });
      });
    }

    var copyDocBtn = readerCanvasEl.querySelector('[data-copy-doc-raw]');
    if (copyDocBtn) {
      copyDocBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.docRawText || '').then(function () {
          copyDocBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyDocBtn.textContent = '复制全文'; }, 1500);
        });
      });
    }

    var heroLbBtn = readerCanvasEl.querySelector('[data-open-hero-lb]');
    if (heroLbBtn && post.images && post.images[0]) {
      heroLbBtn.addEventListener('click', function () {
        openLightbox(post.images[0].src, post.images[0].alt || post.title);
      });
    }

    var docViewer = readerCanvasEl.querySelector('[data-doc-viewer]');
    var fsBtn = readerCanvasEl.querySelector('[data-toggle-fs]');
    if (docViewer && fsBtn) {
      fsBtn.addEventListener('click', function () {
        var on = docViewer.classList.toggle('is-fullscreen');
        fsBtn.textContent = on ? '退出全屏' : '全屏';
      });
    }

    var viewerBody = readerCanvasEl.querySelector('[data-doc-viewer-body]');
    if (post.subtype === 'file' && post.docExt === 'pdf' && viewerBody) {
      var usePdfjs = !!(state.data && state.data.site && state.data.site.hasPdfjs);
      if (usePdfjs) mountPdfJsViewer(viewerBody, post.docUrl);

      readerCanvasEl.querySelectorAll('[data-pdf-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-pdf-mode');
          readerCanvasEl.querySelectorAll('[data-pdf-mode]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          if (mode === 'pdfjs') {
            mountPdfJsViewer(viewerBody, post.docUrl);
          } else {
            cleanupPdfViewer();
            viewerBody.innerHTML =
              '<iframe class="pdf-embed-frame" src="' + esc(post.docUrl) + '#view=FitH&toolbar=1" title="' + esc(post.title) + '"></iframe>';
          }
        });
      });
    }

    if (post.subtype === 'file' && post.docExt === 'docx' && viewerBody) {
      readerCanvasEl.querySelectorAll('[data-docx-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-docx-mode');
          readerCanvasEl.querySelectorAll('[data-docx-mode]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          if (mode === 'web') {
            viewerBody.innerHTML = '<div class="docx-paper-wrap"><div class="docx-paper">' + (post.docPreviewHtml || post.docxHtml) + '</div></div>';
            bindLightboxTriggers(viewerBody);
          } else if (isLocalhost()) {
            viewerBody.innerHTML =
              '<div class="office-notice"><p>Office 原版预览需要公网 HTTPS，推送到 GitHub Pages 后即可启用。</p><button type="button" class="btn-primary" data-back-web>切回网页版</button></div>';
            var b = viewerBody.querySelector('[data-back-web]');
            if (b) b.addEventListener('click', function () { readerCanvasEl.querySelector('[data-docx-mode="web"]').click(); });
          } else {
            var abs = new URL(post.docUrl, window.location.href).href;
            viewerBody.innerHTML = '<iframe class="office-embed-frame" src="https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(abs) + '" title="' + esc(post.title) + '"></iframe>';
          }
        });
      });
    }

    readerCanvasEl.querySelectorAll('[data-copy-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.closest('.code-block').querySelector('pre code');
        if (!code) return;
        navigator.clipboard.writeText(code.textContent || '').then(function () {
          btn.textContent = '已复制 ✓';
          setTimeout(function () { btn.textContent = '复制'; }, 1500);
        });
      });
    });

    // Series thread node click -> seamless switch inside right canvas
    readerCanvasEl.querySelectorAll('[data-series-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-series-open');
        if (!targetId || targetId === post.id) return;
        state.recallHistory.push({ id: post.id, title: post.title });
        openPost(targetId, { enterMobileReading: true, scrollFeedToActive: true });
      });
    });

    // Filter middle feed to this series chronologically
    readerCanvasEl.querySelectorAll('[data-filter-series]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        focusSeriesInFeed(btn.getAttribute('data-filter-series'), post.id);
      });
    });

    // Keyword click -> filter middle list immediately to show all linked posts!
    readerCanvasEl.querySelectorAll('[data-jump-kw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var kw = btn.getAttribute('data-jump-kw');
        state.railView = 'all';
        state.category = 'all';
        state.range = 'all';
        state.onlyFavs = false;
        state.subtype = 'all';
        state.series = '';
        state.keyword = kw;
        state.feedQuery = '';
        feedSearchInputEl.value = '';
        feedSearchClearEl.hidden = true;
        renderRail();
        renderFilterPanel();
        renderFeed(false);
        if (isMobileViewport()) setMobileReading(false);
      });
    });

    // Related recall click -> switch seamlessly in right canvas & record return breadcrumb
    readerCanvasEl.querySelectorAll('[data-recall-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-recall-id');
        state.recallHistory.push({ id: post.id, title: post.title });
        openPost(targetId, { enterMobileReading: true, scrollFeedToActive: true });
      });
    });

    bindLightboxTriggers(readerCanvasEl);
  }

  function bindLightboxTriggers(root) {
    root.querySelectorAll('[data-lightbox-img]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.getAttribute('src'), img.getAttribute('alt') || '');
      });
    });
  }

  /* ========================================================================
     Right Canvas Special Views: Timeline Heatmap & Keywords Hub
     ======================================================================== */
  function fmtDateISO(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function heatLevel(cnt, maxCnt) {
    if (!cnt) return 0;
    if (cnt === 1) return 1;
    if (cnt <= 3) return 2;
    if (cnt <= Math.max(8, Math.floor(maxCnt * 0.45))) return 3;
    return 4;
  }

  function focusSeriesInFeed(seriesName, preferredPostId) {
    if (!seriesName) return;
    state.railView = 'all';
    state.category = 'all';
    state.range = 'all';
    state.onlyFavs = false;
    state.subtype = 'all';
    state.keyword = '';
    state.series = seriesName;
    state.feedQuery = '';
    state.canvasMode = 'post';
    feedSearchInputEl.value = '';
    feedSearchClearEl.hidden = true;
    renderRail();
    renderFilterPanel();
    renderFeed(false);
    if (preferredPostId) {
      openPost(preferredPostId, { enterMobileReading: !isMobileViewport(), scrollFeedToActive: true });
    } else if (state.filteredIds.length && !isMobileViewport()) {
      openPost(state.filteredIds[0], { enterMobileReading: false, scrollFeedToActive: true });
    }
    if (isMobileViewport()) setMobileReading(false);
  }

  function openSeriesCanvas() {
    cleanupPdfViewer();
    state.canvasMode = 'series';
    document.title = '系列脉络 · OpenHub';
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/series');
    if (isMobileViewport()) setMobileReading(true);

    renderRail();
    highlightActiveFeedItem('');

    readerTopbarEl.innerHTML =
      '<div class="reader-topbar-left">' +
        '<button type="button" class="topbar-btn mobile-back-btn" id="mobileBackBtn">← 列表</button>' +
        '<span style="font-size:13px;font-weight:600;color:var(--ink-primary)">系列脉络</span>' +
      '</div>' +
      '<div class="reader-topbar-right">' +
        '<button type="button" class="topbar-btn focus-toggle-btn" id="focusToggleBtn">' + (state.focusMode ? '退出专注' : '宽屏查看') + '</button>' +
      '</div>';

    var mb = document.getElementById('mobileBackBtn');
    if (mb) mb.addEventListener('click', function () { setMobileReading(false); });
    var fb = document.getElementById('focusToggleBtn');
    if (fb) fb.addEventListener('click', function () { toggleFocusMode(); openSeriesCanvas(); });

    var list = state.data.series || [];
    var cardsHtml = list.length
      ? '<div class="series-hub-grid">' +
          list.map(function (s) {
            var spanText = s.firstDate === s.latestDate ? s.latestDate : (s.firstDate + ' → ' + s.latestDate);
            var nodesHtml = s.items.map(function (item) {
              return (
                '<button type="button" class="series-node" data-series-hub-open="' + esc(item.id) + '" data-series-name="' + esc(s.name) + '">' +
                  '<span class="series-node-main">' +
                    '<span class="series-node-date">' + esc(item.date) + '</span>' +
                    '<span class="series-node-title">' + esc(item.title) + '</span>' +
                  '</span>' +
                  '<span class="series-node-tag">阅读 →</span>' +
                '</button>'
              );
            }).join('');

            return (
              '<section class="series-hub-card">' +
                '<div class="series-hub-card-head">' +
                  '<h2 class="series-hub-name">' + esc(s.name) + '</h2>' +
                  '<div class="series-hub-meta">' +
                    '<span>' + esc(spanText) + '</span>' +
                    '<span>' + s.count + ' 篇</span>' +
                    '<button type="button" class="text-action-link" data-hub-focus-series="' + esc(s.name) + '">在中栏连读</button>' +
                  '</div>' +
                '</div>' +
                '<div class="series-timeline-list">' + nodesHtml + '</div>' +
              '</section>'
            );
          }).join('') +
        '</div>'
      : '<div class="feed-empty"><p>暂未建立系列脉络。归档同产品或同专题后续内容时，只需在 Frontmatter 填上相同 series 字段即可自动串联。</p></div>';

    readerCanvasEl.innerHTML =
      '<div class="canvas-view">' +
        '<h1 class="canvas-view-title">系列脉络</h1>' +
        '<p class="canvas-view-desc">将同一产品演进（如 v6.2 → v6.3）或同一专题的连续笔记按时间正序聚合，看任一篇都能直达完整上下文。</p>' +
        cardsHtml +
      '</div>';

    readerCanvasEl.scrollTop = 0;

    readerCanvasEl.querySelectorAll('[data-series-hub-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-series-hub-open');
        state.recallHistory = [];
        openPost(id, { enterMobileReading: true, scrollFeedToActive: true });
      });
    });

    readerCanvasEl.querySelectorAll('[data-hub-focus-series]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        focusSeriesInFeed(btn.getAttribute('data-hub-focus-series'));
      });
    });
  }

  function openTimelineCanvas() {
    cleanupPdfViewer();
    state.canvasMode = 'timeline';
    document.title = '时间线与热力图 · OpenHub';
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/timeline');
    if (isMobileViewport()) setMobileReading(true);

    renderRail();
    highlightActiveFeedItem('');

    readerTopbarEl.innerHTML =
      '<div class="reader-topbar-left">' +
        '<button type="button" class="topbar-btn mobile-back-btn" id="mobileBackBtn">← 列表</button>' +
        '<span style="font-size:13px;font-weight:600;color:var(--ink-primary)">时间线热力图</span>' +
      '</div>' +
      '<div class="reader-topbar-right">' +
        '<button type="button" class="topbar-btn focus-toggle-btn" id="focusToggleBtn">' + (state.focusMode ? '退出专注' : '宽屏查看') + '</button>' +
      '</div>';

    var mb = document.getElementById('mobileBackBtn');
    if (mb) mb.addEventListener('click', function () { setMobileReading(false); });
    var fb = document.getElementById('focusToggleBtn');
    if (fb) fb.addEventListener('click', function () { toggleFocusMode(); openTimelineCanvas(); });

    var activity = state.data.activity || {};
    var activeDays = Object.keys(activity).sort();
    var maxCount = Math.max.apply(null, [1].concat(activeDays.map(function (d) { return activity[d]; })));

    var anchorDate = new Date((state.data.site.latestDate || fmtDateISO(new Date())) + 'T00:00:00');
    var endDate = new Date(anchorDate);
    endDate.setDate(endDate.getDate() + (6 - endDate.getDay()));
    var weeks = 52;
    var startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - (weeks * 7 - 1));

    var cellsHtml = '';
    var monthLabels = [];
    var lastMonth = -1;
    for (var w = 0; w < weeks; w++) {
      for (var d = 0; d < 7; d++) {
        var cur = new Date(startDate);
        cur.setDate(startDate.getDate() + w * 7 + d);
        var iso = fmtDateISO(cur);
        var cnt = activity[iso] || 0;
        if (d === 0 && cur.getMonth() !== lastMonth) {
          lastMonth = cur.getMonth();
          monthLabels.push({ week: w, label: (cur.getMonth() + 1) + '月' });
        }
        cellsHtml += '<div class="heat-cell' + (cnt > 0 ? ' interactive' : '') + (state.timelineDate === iso ? ' selected' : '') + '" data-level="' + heatLevel(cnt, maxCount) + '" data-heat-date="' + iso + '" data-heat-count="' + cnt + '"></div>';
      }
    }

    var monthsHtml = monthLabels.map(function (m) {
      return '<span class="heatmap-month-label" style="left:' + (m.week * 14.5) + 'px">' + m.label + '</span>';
    }).join('');

    var total = state.data.site.totalPosts || 1;
    var distBar = state.data.categories.map(function (c) {
      return '<div style="width:' + ((c.count / total) * 100).toFixed(2) + '%;background:' + catColor(c.name) + '"></div>';
    }).join('');
    var distLegend = state.data.categories.map(function (c) {
      return '<span class="cat-dist-item"><span class="cat-dot" style="--cat-color:' + catColor(c.name) + '"></span><span>' + esc(c.name) + ' ' + c.count + '</span></span>';
    }).join('');

    var byDate = {};
    state.data.posts.forEach(function (p) {
      if (state.timelineDate && p.date !== state.timelineDate) return;
      if (!byDate[p.date]) byDate[p.date] = [];
      byDate[p.date].push(p);
    });
    var dates = Object.keys(byDate).sort().reverse();

    var timelineRows = dates.map(function (dt) {
      var list = byDate[dt];
      return (
        '<div class="timeline-day-group">' +
          '<div class="timeline-day-label"><span>' + esc(dt) + '</span><span style="color:var(--ink-muted);font-weight:400">' + list.length + ' 篇</span></div>' +
          '<div class="recall-rows">' +
            list.map(function (p) {
              return (
                '<button type="button" class="recall-row" data-canvas-open="' + esc(p.id) + '">' +
                  '<div class="recall-row-head"><span class="recall-row-title">' + esc(p.title) + '</span><span class="recall-row-meta">' + esc(p.category) + ' · ' + esc(subtypeLabel(p)) + '</span></div>' +
                  '<p class="recall-row-summary">' + esc(p.summary) + '</p>' +
                '</button>'
              );
            }).join('') +
          '</div>' +
        '</div>'
      );
    }).join('');

    readerCanvasEl.innerHTML =
      '<div class="canvas-view">' +
        '<h1 class="canvas-view-title">归档时间线</h1>' +
        '<p class="canvas-view-desc">累计活跃 ' + activeDays.length + ' 天 · 共 ' + total + ' 篇归档；点击热力图中有颜色的日期可筛选当天记录。</p>' +
        '<div class="heatmap-box">' +
          '<div class="heatmap-top">' +
            '<span>单日最高 <strong>' + maxCount + '</strong> 篇' + (state.timelineDate ? ' · 正在看 <strong>' + esc(state.timelineDate) + '</strong> <button type="button" class="text-action-link" id="clearTlDate">查看全部</button>' : '') + '</span>' +
            '<span class="heatmap-legend">少 <span class="heat-cell" data-level="0"></span><span class="heat-cell" data-level="1"></span><span class="heat-cell" data-level="2"></span><span class="heat-cell" data-level="3"></span><span class="heat-cell" data-level="4"></span> 多</span>' +
          '</div>' +
          '<div class="heatmap-scroll"><div class="heatmap-wrap">' +
            '<div class="heatmap-weekdays"><span>日</span><span></span><span>二</span><span></span><span>四</span><span></span><span>六</span></div>' +
            '<div class="heatmap-grid-col"><div class="heatmap-months" style="width:' + (weeks * 14.5) + 'px">' + monthsHtml + '</div><div class="heatmap-grid">' + cellsHtml + '</div></div>' +
          '</div></div>' +
          '<div class="cat-dist-bar">' + distBar + '</div>' +
          '<div class="cat-dist-legend">' + distLegend + '</div>' +
        '</div>' +
        timelineRows +
      '</div>';

    readerCanvasEl.scrollTop = 0;

    readerCanvasEl.querySelectorAll('[data-heat-date]').forEach(function (cell) {
      var dt = cell.getAttribute('data-heat-date');
      var cnt = Number(cell.getAttribute('data-heat-count'));
      cell.addEventListener('mouseenter', function (e) {
        heatmapTooltipEl.textContent = dt + ' · ' + (cnt > 0 ? '归档 ' + cnt + ' 篇' : '无归档');
        heatmapTooltipEl.hidden = false;
        positionTooltip(e);
      });
      cell.addEventListener('mousemove', positionTooltip);
      cell.addEventListener('mouseleave', function () { heatmapTooltipEl.hidden = true; });
      if (cnt > 0) {
        cell.addEventListener('click', function () {
          state.timelineDate = state.timelineDate === dt ? '' : dt;
          heatmapTooltipEl.hidden = true;
          openTimelineCanvas();
        });
      }
    });

    var clr = document.getElementById('clearTlDate');
    if (clr) clr.addEventListener('click', function () { state.timelineDate = ''; openTimelineCanvas(); });

    readerCanvasEl.querySelectorAll('[data-canvas-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.recallHistory = [];
        openPost(btn.getAttribute('data-canvas-open'), { enterMobileReading: true, scrollFeedToActive: true });
      });
    });
  }

  function positionTooltip(e) {
    var x = e.clientX + 12;
    var y = e.clientY - 34;
    if (x + 160 > window.innerWidth) x = e.clientX - 150;
    if (y < 8) y = e.clientY + 14;
    heatmapTooltipEl.style.left = x + 'px';
    heatmapTooltipEl.style.top = y + 'px';
  }

  function openTagsCanvas(initialKw) {
    cleanupPdfViewer();
    state.canvasMode = 'tags';
    if (typeof initialKw === 'string' && initialKw) state.tagHubSelected = initialKw;
    document.title = '关键词专题 · OpenHub';
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/tags');
    if (isMobileViewport()) setMobileReading(true);

    renderRail();
    highlightActiveFeedItem('');

    readerTopbarEl.innerHTML =
      '<div class="reader-topbar-left">' +
        '<button type="button" class="topbar-btn mobile-back-btn" id="mobileBackBtn">← 列表</button>' +
        '<span style="font-size:13px;font-weight:600;color:var(--ink-primary)">关键词专题</span>' +
      '</div>' +
      '<div class="reader-topbar-right">' +
        '<button type="button" class="topbar-btn focus-toggle-btn" id="focusToggleBtn">' + (state.focusMode ? '退出专注' : '宽屏查看') + '</button>' +
      '</div>';

    var mb = document.getElementById('mobileBackBtn');
    if (mb) mb.addEventListener('click', function () { setMobileReading(false); });
    var fb = document.getElementById('focusToggleBtn');
    if (fb) fb.addEventListener('click', function () { toggleFocusMode(); openTagsCanvas(); });

    var aggList = (state.data.keywords && state.data.keywords.length) ? state.data.keywords : state.data.tags.filter(function (t) { return t.count >= 2; });
    var rawList = state.data.tags;
    var list = (state.tagHubMode === 'agg' ? aggList : rawList).slice();
    if (state.tagHubSort === 'alpha') list.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });

    var q = state.tagHubQuery.trim().toLowerCase();
    var visible = q ? list.filter(function (t) { return t.name.toLowerCase().indexOf(q) !== -1; }) : list;
    var selected = state.tagHubSelected || (visible[0] ? visible[0].name : '');
    var matched = selected ? state.data.posts.filter(function (p) { return postMatchesKeyword(p, selected); }) : [];

    var cloudHtml = visible.length
      ? visible.map(function (t) {
          var on = selected && normalizeKw(t.name) === normalizeKw(selected);
          return '<button type="button" class="kw-cloud-btn' + (on ? ' active' : '') + '" data-hub-kw="' + esc(t.name) + '">#' + esc(t.name) + '<span class="cnt">' + t.count + '</span></button>';
        }).join('')
      : '<span style="color:var(--ink-muted);font-size:13px">没有匹配的关键词</span>';

    readerCanvasEl.innerHTML =
      '<div class="canvas-view">' +
        '<h1 class="canvas-view-title">关键词专题</h1>' +
        '<p class="canvas-view-desc">默认聚焦跨篇串联的聚合关键词（≥2 篇共 ' + aggList.length + ' 个），点选任意关键词串联回忆关联文章。</p>' +
        '<div class="kw-hub-toolbar">' +
          '<input type="text" class="kw-hub-input" id="kwHubSearch" placeholder="筛选关键词..." value="' + esc(state.tagHubQuery) + '" />' +
          '<div class="segmented">' +
            '<button type="button" class="seg-btn' + (state.tagHubMode === 'agg' ? ' active' : '') + '" data-hub-mode="agg">聚合 (' + aggList.length + ')</button>' +
            '<button type="button" class="seg-btn' + (state.tagHubMode === 'all' ? ' active' : '') + '" data-hub-mode="all">全部 (' + rawList.length + ')</button>' +
          '</div>' +
          '<div class="segmented">' +
            '<button type="button" class="seg-btn' + (state.tagHubSort === 'count' ? ' active' : '') + '" data-hub-sort="count">按频次</button>' +
            '<button type="button" class="seg-btn' + (state.tagHubSort === 'alpha' ? ' active' : '') + '" data-hub-sort="alpha">按名称</button>' +
          '</div>' +
        '</div>' +
        '<div class="kw-cloud-wrap">' + cloudHtml + '</div>' +
        (selected
          ? '<div class="timeline-day-label"><span>#' + esc(selected) + '</span><span style="color:var(--ink-muted);font-weight:400">' + matched.length + ' 篇关联归档</span></div>' +
            '<div class="recall-rows">' +
              matched.map(function (p) {
                return (
                  '<button type="button" class="recall-row" data-canvas-open="' + esc(p.id) + '">' +
                    '<div class="recall-row-head"><span class="recall-row-title">' + esc(p.title) + '</span><span class="recall-row-meta">' + esc(p.category) + ' · ' + esc(p.date) + '</span></div>' +
                    '<p class="recall-row-summary">' + esc(p.summary) + '</p>' +
                  '</button>'
                );
              }).join('') +
            '</div>'
          : '') +
      '</div>';

    var inp = document.getElementById('kwHubSearch');
    if (inp) {
      inp.addEventListener('input', function () {
        state.tagHubQuery = inp.value;
        var pos = inp.selectionStart;
        openTagsCanvas();
        var next = document.getElementById('kwHubSearch');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }

    readerCanvasEl.querySelectorAll('[data-hub-mode]').forEach(function (b) {
      b.addEventListener('click', function () { state.tagHubMode = b.getAttribute('data-hub-mode'); openTagsCanvas(); });
    });
    readerCanvasEl.querySelectorAll('[data-hub-sort]').forEach(function (b) {
      b.addEventListener('click', function () { state.tagHubSort = b.getAttribute('data-hub-sort'); openTagsCanvas(); });
    });
    readerCanvasEl.querySelectorAll('[data-hub-kw]').forEach(function (b) {
      b.addEventListener('click', function () { state.tagHubSelected = b.getAttribute('data-hub-kw'); openTagsCanvas(); });
    });
    readerCanvasEl.querySelectorAll('[data-canvas-open]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.recallHistory = [];
        openPost(b.getAttribute('data-canvas-open'), { enterMobileReading: true, scrollFeedToActive: true });
      });
    });
  }

  /* ========================================================================
     Command Palette (⌘K)
     ======================================================================== */
  function openSearchModal() {
    if (!state.data) return;
    state.cmdOpen = true;
    state.cmdSelectedIdx = 0;
    searchModalEl.hidden = false;
    searchModalEl.setAttribute('aria-hidden', 'false');
    cmdInputEl.focus();
    cmdInputEl.select();
    renderCmdResults();
  }

  function closeSearchModal() {
    state.cmdOpen = false;
    searchModalEl.hidden = true;
    searchModalEl.setAttribute('aria-hidden', 'true');
  }

  function renderCmdResults() {
    var q = cmdInputEl.value;
    cmdClearBtn.hidden = !q;
    var terms = tokenizeQuery(q);
    var items = !terms.length
      ? state.data.posts.slice(0, 8).map(function (p) { return { post: p, snippet: p.summary }; })
      : state.data.posts
          .map(function (p) { return { post: p, score: scorePost(p, terms) }; })
          .filter(function (x) { return x.score > 0; })
          .sort(function (a, b) { return b.score !== a.score ? b.score - a.score : b.post.date.localeCompare(a.post.date); })
          .slice(0, 24)
          .map(function (x) { return { post: x.post, snippet: extractSnippet(x.post, terms) }; });

    state.cmdItems = items;
    if (state.cmdSelectedIdx >= items.length) state.cmdSelectedIdx = 0;
    cmdCountEl.textContent = terms.length ? '找到 ' + items.length + ' 条' : '最近归档 · 共 ' + state.data.site.totalPosts + ' 篇';

    if (!items.length) {
      cmdResultsEl.innerHTML = '<div class="cmd-empty">未找到与「' + esc(q) + '」相关的归档</div>';
      return;
    }

    cmdResultsEl.innerHTML =
      '<div class="cmd-group-label">' + (terms.length ? '全文搜索结果' : '最近更新') + '</div>' +
      items.map(function (it, idx) {
        var p = it.post;
        return (
          '<button type="button" class="cmd-item' + (idx === state.cmdSelectedIdx ? ' selected' : '') + '" data-cmd-idx="' + idx + '">' +
            '<div class="cmd-item-top">' +
              '<span class="cmd-item-title">' + highlightText(p.title, terms) + '</span>' +
              '<span class="cmd-item-meta">' + esc(p.category) + ' · ' + esc(p.date) + '</span>' +
            '</div>' +
            '<div class="cmd-item-snippet">' + highlightText(it.snippet, terms) + '</div>' +
          '</button>'
        );
      }).join('');

    cmdResultsEl.querySelectorAll('[data-cmd-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () { selectCmdItem(Number(btn.getAttribute('data-cmd-idx'))); });
      btn.addEventListener('mouseenter', function () {
        state.cmdSelectedIdx = Number(btn.getAttribute('data-cmd-idx'));
        syncCmdSelection();
      });
    });
  }

  function syncCmdSelection() {
    cmdResultsEl.querySelectorAll('[data-cmd-idx]').forEach(function (el, idx) {
      var on = idx === state.cmdSelectedIdx;
      el.classList.toggle('selected', on);
      if (on) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectCmdItem(idx) {
    var item = state.cmdItems[idx];
    if (!item) return;
    closeSearchModal();
    state.recallHistory = [];
    openPost(item.post.id, { enterMobileReading: true, scrollFeedToActive: true });
  }

  /* ========================================================================
     Image Lightbox
     ======================================================================== */
  function setLightboxZoom(z) {
    state.lightboxZoom = Math.min(3, Math.max(0.5, Math.round(z * 100) / 100));
    lightboxImgEl.style.transform = 'scale(' + state.lightboxZoom + ')';
    if (lightboxZoomResetEl) lightboxZoomResetEl.textContent = Math.round(state.lightboxZoom * 100) + '%';
  }

  function openLightbox(src, caption) {
    lightboxImgEl.src = src;
    lightboxImgEl.alt = caption;
    lightboxCaptionEl.textContent = caption;
    if (lightboxOpenRawEl) lightboxOpenRawEl.href = src;
    setLightboxZoom(1);
    lightboxModalEl.hidden = false;
    lightboxModalEl.setAttribute('aria-hidden', 'false');
  }

  function closeLightbox() {
    lightboxModalEl.hidden = true;
    lightboxModalEl.setAttribute('aria-hidden', 'true');
    lightboxImgEl.src = '';
    setLightboxZoom(1);
  }

  /* ========================================================================
     Initial Route Handling & Global Listeners
     ======================================================================== */
  function applyInitialRoute() {
    var hash = window.location.hash || '#/';
    var raw = hash.startsWith('#') ? hash.slice(1) : '/';
    var qIdx = raw.indexOf('?');
    var path = (qIdx >= 0 ? raw.slice(0, qIdx) : raw).replace(/\/+$/, '') || '/';
    var params = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');

    renderRail();
    renderFilterPanel();
    renderFeed(false);

    if (path === '/series') {
      openSeriesCanvas();
    } else if (path === '/timeline') {
      openTimelineCanvas();
    } else if (path === '/tags') {
      openTagsCanvas(params.get('tag') || params.get('kw') || '');
    } else if (path.indexOf('/post/') === 0) {
      var id = decodeURIComponent(path.slice('/post/'.length));
      if (findPostMeta(id)) {
        openPost(id, { enterMobileReading: true, scrollFeedToActive: true, silentUrl: true });
      } else if (state.data.posts.length) {
        openPost(state.data.posts[0].id, { enterMobileReading: false, silentUrl: true });
      }
    } else if (state.data.posts.length && !isMobileViewport()) {
      openPost(state.data.posts[0].id, { enterMobileReading: false, silentUrl: true });
    }
  }

  function initListeners() {
    var isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    var kbdEl = document.getElementById('searchShortcutKbd');
    if (kbdEl && !isMac) kbdEl.textContent = 'Ctrl K';

    document.getElementById('mobileMenuBtn').addEventListener('click', openMobileRail);
    document.getElementById('railCloseBtn').addEventListener('click', closeMobileRail);
    railBackdropEl.addEventListener('click', closeMobileRail);

    document.getElementById('brandHomeLink').addEventListener('click', function (e) {
      e.preventDefault();
      state.railView = 'all';
      state.category = 'all';
      state.range = 'all';
      state.onlyFavs = false;
      state.subtype = 'all';
      state.series = '';
      state.keyword = '';
      state.feedQuery = '';
      state.canvasMode = 'post';
      feedSearchInputEl.value = '';
      feedSearchClearEl.hidden = true;
      closeMobileRail();
      setMobileReading(false);
      renderRail();
      renderFilterPanel();
      renderFeed(true);
    });

    document.getElementById('themeToggleBtn').addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') || 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      saveStorage('openhub-theme', next);
    });

    document.getElementById('openSearchBtn').addEventListener('click', openSearchModal);

    filterPopoverBtn.addEventListener('click', function () {
      state.filterPanelOpen = !state.filterPanelOpen;
      listFilterPanelEl.hidden = !state.filterPanelOpen;
      filterPopoverBtn.classList.toggle('is-open', state.filterPanelOpen);
    });

    feedSearchInputEl.addEventListener('input', function () {
      state.feedQuery = feedSearchInputEl.value;
      feedSearchClearEl.hidden = !state.feedQuery;
      var kbd = document.getElementById('searchShortcutKbd');
      if (kbd) kbd.hidden = !!state.feedQuery;
      renderFeed(false);
    });

    feedSearchClearEl.addEventListener('click', function () {
      state.feedQuery = '';
      feedSearchInputEl.value = '';
      feedSearchClearEl.hidden = true;
      var kbd = document.getElementById('searchShortcutKbd');
      if (kbd) kbd.hidden = false;
      renderFeed(false);
      feedSearchInputEl.focus();
    });

    // Command palette events
    cmdInputEl.addEventListener('input', function () { state.cmdSelectedIdx = 0; renderCmdResults(); });
    cmdClearBtn.addEventListener('click', function () { cmdInputEl.value = ''; cmdInputEl.focus(); renderCmdResults(); });
    searchModalEl.addEventListener('click', function (e) { if (e.target === searchModalEl) closeSearchModal(); });

    // Lightbox events
    document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
    document.getElementById('lightboxZoomIn').addEventListener('click', function () { setLightboxZoom(state.lightboxZoom + 0.25); });
    document.getElementById('lightboxZoomOut').addEventListener('click', function () { setLightboxZoom(state.lightboxZoom - 0.25); });
    document.getElementById('lightboxZoomReset').addEventListener('click', function () { setLightboxZoom(1); });
    lightboxStageEl.addEventListener('click', function (e) { if (e.target === lightboxStageEl) closeLightbox(); });
    lightboxStageEl.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setLightboxZoom(state.lightboxZoom + (e.deltaY < 0 ? 0.15 : -0.15));
      }
    }, { passive: false });

    // Global keyboard navigation
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (state.cmdOpen) closeSearchModal();
        else openSearchModal();
        return;
      }

      if (e.key === 'Escape') {
        if (!lightboxModalEl.hidden) { closeLightbox(); return; }
        var fs = document.querySelector('.doc-viewer.is-fullscreen');
        if (fs) {
          fs.classList.remove('is-fullscreen');
          var btn = fs.querySelector('[data-toggle-fs]');
          if (btn) btn.textContent = '全屏';
          return;
        }
        if (state.cmdOpen) { closeSearchModal(); return; }
        if (paneRailEl.classList.contains('is-open')) { closeMobileRail(); return; }
        if (state.focusMode) { toggleFocusMode(false); return; }
      }

      if (state.cmdOpen) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (state.cmdItems.length) { state.cmdSelectedIdx = (state.cmdSelectedIdx + 1) % state.cmdItems.length; syncCmdSelection(); }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (state.cmdItems.length) { state.cmdSelectedIdx = (state.cmdSelectedIdx - 1 + state.cmdItems.length) % state.cmdItems.length; syncCmdSelection(); }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          selectCmdItem(state.cmdSelectedIdx);
        }
        return;
      }

      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === '/') {
        e.preventDefault();
        openSearchModal();
        return;
      }

      if ((e.key === 'f' || e.key === 'F') && !isMobileViewport()) {
        toggleFocusMode();
        return;
      }

      if (state.canvasMode === 'post' && state.filteredIds.length) {
        var curIdx = state.filteredIds.indexOf(state.activePostId);
        if (e.key === 'j' || e.key === 'ArrowDown') {
          if (curIdx >= 0 && curIdx < state.filteredIds.length - 1) {
            e.preventDefault();
            state.recallHistory = [];
            openPost(state.filteredIds[curIdx + 1], { enterMobileReading: false, scrollFeedToActive: true });
          }
        } else if (e.key === 'k' || e.key === 'ArrowUp') {
          if (curIdx > 0) {
            e.preventDefault();
            state.recallHistory = [];
            openPost(state.filteredIds[curIdx - 1], { enterMobileReading: false, scrollFeedToActive: true });
          }
        }
      }
    });

    window.addEventListener('hashchange', function () {
      if (!state.data) return;
      var hash = window.location.hash || '#/';
      if (hash.indexOf('#/post/') === 0) {
        var id = decodeURIComponent(hash.slice('#/post/'.length));
        if (id && id !== state.activePostId) {
          openPost(id, { enterMobileReading: true, scrollFeedToActive: true, silentUrl: true });
        }
      } else if (hash === '#/series') {
        openSeriesCanvas();
      } else if (hash === '#/timeline') {
        openTimelineCanvas();
      } else if (hash.indexOf('#/tags') === 0) {
        openTagsCanvas();
      }
    });
  }

  function bootstrap() {
    initListeners();
    fetch('./data/index.json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        state.data = data;
        if (data.site && data.site.repoUrl) {
          var repoEl = document.getElementById('repoLink');
          if (repoEl) repoEl.href = data.site.repoUrl;
        }
        applyInitialRoute();
      })
      .catch(function (err) {
        feedListEl.innerHTML = '<div class="feed-empty"><p>无法加载知识库索引：' + esc(err.message) + '</p></div>';
        readerCanvasEl.innerHTML = '';
      });
  }

  bootstrap();
})();

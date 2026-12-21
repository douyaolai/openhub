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
    github: { label: 'GitHub', short: 'GitHub', icon: 'github' },
    web: { label: '网页文章', short: '网页', icon: 'globe' },
    text: { label: '文字笔记', short: '文字', icon: 'text' },
    image: { label: '图片截图', short: '图片', icon: 'image' },
    file: { label: '文档附件', short: '文档', icon: 'file' }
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
    category: 'all',
    subtype: 'all',
    range: 'all', // 'all' | '7d' | '30d'
    onlyFavs: false,
    tag: '',
    sort: 'latest',
    view: loadStorage('openhub-view', 'grid'),
    mobileFiltersOpen: false,
    favs: loadFavSet(),
    currentListIds: [],
    lastRandomId: '',
    homeScrollY: 0,
    timelineDate: '',
    tagHubQuery: '',
    tagHubMode: 'agg', // 'agg' (>=2 keywords) | 'all' (all raw tags)
    tagHubSort: 'count',
    tagHubSelected: '',
    drawerOpen: false,
    drawerPostId: '',
    drawerHistory: [], // [{ id, title }]
    cmdOpen: false,
    cmdSelectedIdx: 0,
    cmdItems: [],
    lightboxZoom: 1
  };

  var appEl = document.getElementById('app');
  var footerMetaEl = document.getElementById('footerMeta');
  var detailDrawerEl = document.getElementById('detailDrawer');
  var drawerTopbarEl = document.getElementById('drawerTopbar');
  var drawerBodyEl = document.getElementById('drawerBody');
  var fabTopBtn = document.getElementById('fabTopBtn');
  var fabSearchBtn = document.getElementById('fabSearchBtn');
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

  var tocObserver = null;

  /* ========================================================================
     Storage & Utilities
     ======================================================================== */
  function loadStorage(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }

  function saveStorage(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }

  function loadFavSet() {
    try {
      var raw = localStorage.getItem('openhub-favs');
      var arr = raw ? JSON.parse(raw) : [];
      var set = {};
      if (Array.isArray(arr)) arr.forEach(function (id) { set[id] = true; });
      return set;
    } catch (e) {
      return {};
    }
  }

  function saveFavSet() {
    try {
      localStorage.setItem('openhub-favs', JSON.stringify(Object.keys(state.favs)));
    } catch (e) {}
  }

  function isFav(postId) {
    return !!state.favs[postId];
  }

  function favCount() {
    return Object.keys(state.favs).length;
  }

  function toggleFav(postId) {
    if (state.favs[postId]) delete state.favs[postId];
    else state.favs[postId] = true;
    saveFavSet();
    syncFavButtons(postId);
  }

  function syncFavButtons(postId) {
    var active = isFav(postId);
    document.querySelectorAll('[data-toggle-fav="' + postId + '"]').forEach(function (btn) {
      btn.classList.toggle('is-fav', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.setAttribute('title', active ? '取消收藏' : '加入收藏');
      btn.innerHTML = starOutlineSvg(active) + (btn.hasAttribute('data-fav-label') ? '<span>' + (active ? '已收藏' : '收藏') + '</span>' : '');
    });
    var cntEl = document.getElementById('favCountBadge');
    if (cntEl) cntEl.textContent = String(favCount());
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
    if (s.length > 4 && s.endsWith('s') && !/(ss|us|is|js|ts|os|as|cs)$/.test(s)) {
      s = s.slice(0, -1);
    }
    return s;
  }

  function catColor(cat) {
    return CATEGORY_COLORS[cat] || 'var(--cat-other)';
  }

  function isLocalhost() {
    var h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || window.location.protocol === 'file:';
  }

  function postBadgeInfo(post) {
    if (post.subtype === 'file') {
      var ext = (post.docExt || '').toLowerCase();
      if (ext === 'pdf') return { text: 'PDF', cls: 'is-pdf', icon: 'file' };
      if (ext === 'docx' || ext === 'doc') return { text: 'DOCX', cls: 'is-docx', icon: 'file' };
      if (ext === 'md' || ext === 'markdown') return { text: 'MD', cls: 'is-md', icon: 'file' };
      if (ext === 'txt') return { text: 'TXT', cls: 'is-txt', icon: 'file' };
      if (ext) return { text: ext.toUpperCase(), cls: '', icon: 'file' };
      return { text: '文档', cls: '', icon: 'file' };
    }
    var m = SUBTYPE_META[post.subtype] || SUBTYPE_META.text;
    return { text: m.short, cls: post.subtype === 'github' ? 'is-github' : '', icon: m.icon };
  }

  function subtypeIconSvg(kind) {
    if (kind === 'github') {
      return '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
    }
    if (kind === 'globe') {
      return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2.5 8h11M8 2a9 9 0 0 1 0 12M8 2a9 9 0 0 0 0 12"/></svg>';
    }
    if (kind === 'image') {
      return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="5.8" cy="6" r="1.1"/><path d="M3 11.5l3.2-3 2.5 2.4 1.8-1.6L13.5 12"/></svg>';
    }
    if (kind === 'file' || kind === 'pdf') {
      return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 2h5.5L13 5.5V14H4V2z"/><path d="M9.5 2v3.5H13"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6.5" stroke-linecap="round"/></svg>';
  }

  function extLinkSvg() {
    return '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6.5 3.5h6v6M12.5 3.5l-7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function starSvg() {
    return '<svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M8 1.2l2.1 4.25 4.7.68-3.4 3.31.8 4.68L8 11.9l-4.2 2.22.8-4.68-3.4-3.31 4.7-.68L8 1.2z"/></svg>';
  }

  function starOutlineSvg(filled) {
    if (filled) {
      return '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 1.4l2.05 4.15 4.58.67-3.32 3.23.78 4.56L8 11.86l-4.09 2.15.78-4.56-3.32-3.23 4.58-.67L8 1.4z"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M8 1.8l1.85 3.76 4.15.6-3 2.93.71 4.13L8 11.27l-3.71 1.95.71-4.13-3-2.93 4.15-.6L8 1.8z" stroke-linejoin="round"/></svg>';
  }

  function parseRoute() {
    var hash = window.location.hash || '#/';
    if (!hash.startsWith('#')) hash = '#/';
    var raw = hash.slice(1);
    var qIdx = raw.indexOf('?');
    var path = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
    var queryStr = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
    var params = new URLSearchParams(queryStr);
    path = path.replace(/\/+$/, '') || '/';
    return { path: path, params: params };
  }

  function navigate(hash) {
    if (window.location.hash === hash) {
      renderRoute();
    } else {
      window.location.hash = hash;
    }
  }

  function syncHomeUrl() {
    var params = new URLSearchParams();
    if (state.category !== 'all') params.set('cat', state.category);
    if (state.subtype !== 'all') params.set('type', state.subtype);
    if (state.range !== 'all') params.set('range', state.range);
    if (state.onlyFavs) params.set('fav', '1');
    if (state.tag) params.set('kw', state.tag);
    if (state.sort !== 'latest') params.set('sort', state.sort);
    var qs = params.toString();
    var target = '#/' + (qs ? '?' + qs : '');
    if (window.location.hash !== target && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', target);
    }
  }

  function applyHomeParams(params) {
    if (params.has('cat')) state.category = params.get('cat') || 'all';
    if (params.has('type')) state.subtype = params.get('type') || 'all';
    if (params.has('range')) state.range = params.get('range') || 'all';
    if (params.has('fav')) state.onlyFavs = params.get('fav') === '1';
    if (params.has('kw')) state.tag = params.get('kw') || '';
    if (params.has('tag')) state.tag = params.get('tag') || '';
    if (params.has('sort')) state.sort = params.get('sort') || 'latest';
  }

  function updateNavHighlight(activeKey) {
    document.querySelectorAll('[data-nav]').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-nav') === activeKey);
    });
  }

  function highlightText(text, terms) {
    var safe = esc(text);
    if (!terms || !terms.length) return safe;
    terms.forEach(function (term) {
      if (!term) return;
      var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var re = new RegExp('(' + escaped + ')', 'gi');
      safe = safe.replace(re, '<mark>$1</mark>');
    });
    return safe;
  }

  function tokenizeQuery(q) {
    return (q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function postMatchesKeyword(post, kw) {
    if (!kw) return true;
    var target = normalizeKw(kw);
    var tags = post.tags || [];
    for (var i = 0; i < tags.length; i++) {
      if (normalizeKw(tags[i]) === target) return true;
    }
    var kws = post.keywords || [];
    for (var j = 0; j < kws.length; j++) {
      if (normalizeKw(kws[j]) === target) return true;
    }
    return false;
  }

  function scorePost(post, terms) {
    var score = 0;
    var titleL = post.title.toLowerCase();
    var sumL = post.summary.toLowerCase();
    var tagsL = (post.tags.join(' ') + ' ' + (post.keywords || []).join(' ')).toLowerCase();
    var bodyL = (post.searchText || '').toLowerCase();

    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      var hit = false;
      if (titleL.indexOf(t) !== -1) { score += titleL.startsWith(t) ? 14 : 10; hit = true; }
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
    if (terms.some(function (t) { return sumL.indexOf(t) !== -1; })) {
      return post.summary;
    }
    var body = post.searchText || '';
    var bodyL = body.toLowerCase();
    for (var i = 0; i < terms.length; i++) {
      var idx = bodyL.indexOf(terms[i]);
      if (idx !== -1) {
        var start = Math.max(0, idx - 32);
        var end = Math.min(body.length, idx + 96);
        return (start > 0 ? '…' : '') + body.slice(start, end) + (end < body.length ? '…' : '');
      }
    }
    return post.summary || '';
  }

  function withinRange(dateStr, range) {
    if (range === 'all' || !dateStr) return true;
    var days = range === '7d' ? 7 : (range === '30d' ? 30 : 0);
    if (!days) return true;
    var anchorStr = state.data && state.data.site && state.data.site.latestDate ? state.data.site.latestDate : '';
    var todayMs = Date.now();
    var anchorMs = anchorStr ? new Date(anchorStr + 'T23:59:59').getTime() : todayMs;
    var refMs = Math.max(todayMs, anchorMs);
    var postMs = new Date(dateStr + 'T12:00:00').getTime();
    return (refMs - postMs) <= days * 86400000;
  }

  /* ========================================================================
     Card & List Row Renderers
     ======================================================================== */
  function renderCardHtml(post) {
    var badge = postBadgeInfo(post);
    var extUrl = post.externalUrl || post.docUrl || '';
    var favActive = isFav(post.id);
    var thumbHtml = post.thumbnail
      ? '<div class="card-thumb-wrap"><img class="card-thumb" src="' + esc(post.thumbnail) + '" alt="' + esc(post.title) + '" loading="lazy" /></div>'
      : '';

    var starHtml = post.stars
      ? '<span class="star-chip" title="GitHub Stars">' + starSvg() + esc(post.stars) + '</span>'
      : '';

    var displayKws = (post.keywords && post.keywords.length ? post.keywords : post.tags).slice(0, 3);
    var tagsHtml = displayKws.map(function (t) {
      return '<button type="button" class="card-tag" data-filter-tag="' + esc(t) + '">#' + esc(t) + '</button>';
    }).join('');

    var favBtnHtml =
      '<button type="button" class="fav-btn' + (favActive ? ' is-fav' : '') + '" data-toggle-fav="' + esc(post.id) + '" data-stop-card aria-pressed="' + (favActive ? 'true' : 'false') + '" title="' + (favActive ? '取消收藏' : '加入收藏') + '">' +
        starOutlineSvg(favActive) +
      '</button>';

    var extHtml = extUrl
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接 / 原件" data-stop-card>' + extLinkSvg() + '</a>'
      : '';

    return (
      '<article class="post-card" data-open-drawer="' + esc(post.id) + '" tabindex="0" role="button">' +
        '<div class="card-meta-top">' +
          '<span class="card-cat-badge">' +
            '<span class="cat-dot" style="--cat-color:' + catColor(post.category) + '"></span>' +
            '<span>' + esc(post.category) + '</span>' +
          '</span>' +
          '<span class="card-right-meta">' +
            starHtml +
            '<span class="type-badge ' + badge.cls + '">' +
              subtypeIconSvg(badge.icon) + esc(badge.text) +
            '</span>' +
            '<span class="card-date">' + esc(post.date.slice(5)) + '</span>' +
          '</span>' +
        '</div>' +
        thumbHtml +
        '<h3 class="card-title">' + esc(post.title) + '</h3>' +
        '<p class="card-summary">' + esc(post.summary) + '</p>' +
        '<div class="card-footer">' +
          '<div class="card-tags">' + tagsHtml + '</div>' +
          '<div class="card-footer-actions">' + favBtnHtml + extHtml + '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function renderListRowHtml(post) {
    var badge = postBadgeInfo(post);
    var extUrl = post.externalUrl || post.docUrl || '';
    var favActive = isFav(post.id);
    var starHtml = post.stars
      ? '<span class="star-chip">' + starSvg() + esc(post.stars) + '</span>'
      : '';
    var favBtnHtml =
      '<button type="button" class="fav-btn' + (favActive ? ' is-fav' : '') + '" data-toggle-fav="' + esc(post.id) + '" data-stop-card aria-pressed="' + (favActive ? 'true' : 'false') + '" title="' + (favActive ? '取消收藏' : '加入收藏') + '">' +
        starOutlineSvg(favActive) +
      '</button>';
    var extHtml = extUrl
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接 / 原件" data-stop-card>' + extLinkSvg() + '</a>'
      : '';

    return (
      '<div class="list-row" data-open-drawer="' + esc(post.id) + '" tabindex="0" role="button">' +
        '<span class="list-date">' + esc(post.date) + '</span>' +
        '<span class="list-cat"><span class="cat-dot" style="--cat-color:' + catColor(post.category) + '"></span>' + esc(post.category) + '</span>' +
        '<div class="list-main">' +
          '<span class="list-title">' + esc(post.title) + '</span>' +
          '<span class="list-summary">' + esc(post.summary) + '</span>' +
        '</div>' +
        '<div class="list-badges">' +
          starHtml +
          '<span class="type-badge ' + badge.cls + '">' + subtypeIconSvg(badge.icon) + esc(badge.text) + '</span>' +
        '</div>' +
        '<div class="card-footer-actions">' + favBtnHtml + extHtml + '</div>' +
      '</div>'
    );
  }

  function renderCollectionHtml(posts, grouped) {
    state.currentListIds = posts.map(function (p) { return p.id; });

    if (!posts.length) {
      var emptyMsg = state.onlyFavs
        ? '点击任意卡片右下角的 ☆ 星标，即可把高频回看的内容收进收藏夹。'
        : '尝试放宽时间范围、行业分类或关键词筛选。';
      return (
        '<div class="empty-state">' +
          '<h3>' + (state.onlyFavs ? '收藏夹还是空的' : '没有找到匹配的归档内容') + '</h3>' +
          '<p>' + emptyMsg + '</p>' +
          '<button type="button" class="btn-primary" id="resetFiltersBtn">查看全部归档</button>' +
        '</div>'
      );
    }

    if (grouped) {
      var groups = {};
      var order = state.data.categories.map(function (c) { return c.name; });
      posts.forEach(function (p) {
        if (!groups[p.category]) groups[p.category] = [];
        groups[p.category].push(p);
      });
      var flatOrder = [];
      var html = order.filter(function (c) { return groups[c] && groups[c].length; }).map(function (c) {
        var list = groups[c];
        list.forEach(function (p) { flatOrder.push(p.id); });
        var inner = state.view === 'list'
          ? '<div class="posts-list">' + list.map(renderListRowHtml).join('') + '</div>'
          : '<div class="cards-grid">' + list.map(renderCardHtml).join('') + '</div>';
        return (
          '<section class="group-section">' +
            '<div class="group-header">' +
              '<span class="cat-dot" style="--cat-color:' + catColor(c) + ';width:9px;height:9px"></span>' +
              '<h2 class="group-title">' + esc(c) + '</h2>' +
              '<span class="group-count">' + list.length + '</span>' +
            '</div>' +
            inner +
          '</section>'
        );
      }).join('');
      state.currentListIds = flatOrder;
      return html;
    }

    if (state.view === 'list') {
      return '<div class="posts-list">' + posts.map(renderListRowHtml).join('') + '</div>';
    }
    return '<div class="cards-grid">' + posts.map(renderCardHtml).join('') + '</div>';
  }

  /* ========================================================================
     Home View (#/) — Slim Overview + Unified Controls + Mobile First
     ======================================================================== */
  function getFilteredPosts() {
    return state.data.posts.filter(function (p) {
      if (state.onlyFavs && !isFav(p.id)) return false;
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.subtype !== 'all' && p.subtype !== state.subtype) return false;
      if (!withinRange(p.date, state.range)) return false;
      if (state.tag && !postMatchesKeyword(p, state.tag)) return false;
      return true;
    });
  }

  function renderHome(restoreScroll) {
    updateNavHighlight('home');
    document.title = 'OpenHub · 个人知识库';
    syncHomeUrl();

    var site = state.data.site;
    var filtered = getFilteredPosts();
    var activeSecondaryCount =
      (state.subtype !== 'all' ? 1 : 0) +
      (state.range !== 'all' ? 1 : 0) +
      (state.tag ? 1 : 0);

    var catTabsHtml =
      '<button type="button" class="cat-tab' + (state.category === 'all' ? ' active' : '') + '" data-cat="all">' +
        '<span>全部</span><span class="tab-count">' + site.totalPosts + '</span>' +
      '</button>' +
      state.data.categories.map(function (c) {
        return (
          '<button type="button" class="cat-tab' + (state.category === c.name ? ' active' : '') + '" data-cat="' + esc(c.name) + '">' +
            '<span class="cat-dot" style="--cat-color:' + catColor(c.name) + '"></span>' +
            '<span>' + esc(c.name) + '</span>' +
            '<span class="tab-count">' + c.count + '</span>' +
          '</button>'
        );
      }).join('');

    var subtypes = ['all', 'github', 'web', 'text', 'image', 'file'];
    var subtypeHtml = subtypes.map(function (st) {
      var label = st === 'all' ? '全部类型' : SUBTYPE_META[st].label;
      var cnt = st === 'all' ? site.totalPosts : (state.data.subtypes[st] || 0);
      if (st !== 'all' && cnt === 0) return '';
      var icon = st === 'all' ? '' : subtypeIconSvg(SUBTYPE_META[st].icon);
      return (
        '<button type="button" class="filter-chip' + (state.subtype === st ? ' active' : '') + '" data-subtype="' + st + '">' +
          icon + '<span>' + label + '</span>' +
        '</button>'
      );
    }).join('');

    var rangeChipsHtml = [
      { key: 'all', label: '全部时间' },
      { key: '7d', label: '近 7 天' },
      { key: '30d', label: '近 30 天' }
    ].map(function (r) {
      return '<button type="button" class="filter-chip' + (state.range === r.key ? ' active' : '') + '" data-range="' + r.key + '">' + r.label + '</button>';
    }).join('');

    var kwSource = (state.data.keywords && state.data.keywords.length) ? state.data.keywords : state.data.tags;
    var hotKwsHtml = kwSource.slice(0, 10).map(function (t) {
      var active = state.tag && normalizeKw(state.tag) === normalizeKw(t.name) ? ' active' : '';
      return (
        '<button type="button" class="tag-pill' + active + '" data-hot-tag="' + esc(t.name) + '">' +
          '#' + esc(t.name) + '<span class="tag-cnt">' + t.count + '</span>' +
        '</button>'
      );
    }).join('');

    var hasActiveFilters = state.category !== 'all' || state.subtype !== 'all' || state.range !== 'all' || state.onlyFavs || !!state.tag;
    var favToolsHtml = state.onlyFavs
      ? '<span class="fav-tools-bar">' +
          '<button type="button" class="reset-link" id="exportFavsBtn">导出收藏</button>' +
          '<button type="button" class="reset-link" id="importFavsBtn">导入收藏</button>' +
          '<span style="color:var(--border-strong)">|</span>' +
        '</span>'
      : '';

    var activeSummaryHtml = hasActiveFilters
      ? '<div class="active-filters-banner">' +
          '<span>' +
            (state.onlyFavs ? '⭐ 收藏夹 · ' : '') +
            '命中 <strong>' + filtered.length + '</strong> / ' + site.totalPosts + ' 篇' +
            (state.range === '7d' ? ' · 近 7 天' : (state.range === '30d' ? ' · 近 30 天' : '')) +
            (state.tag ? ' · 关键词 <strong>#' + esc(state.tag) + '</strong>' : '') +
          '</span>' +
          '<div style="display:inline-flex;align-items:center;gap:10px">' +
            favToolsHtml +
            '<button type="button" class="reset-link" id="clearAllFiltersTop">重置筛选</button>' +
          '</div>' +
        '</div>'
      : '';

    appEl.innerHTML =
      '<section class="compact-overview">' +
        '<div class="overview-left">' +
          '<h1 class="overview-title">知识库</h1>' +
          '<div class="overview-meta">' +
            '<span><strong>' + site.totalPosts + '</strong> 篇归档</span>' +
            '<span>·</span>' +
            '<a href="#/timeline" title="查看归档热力图与时间线">更新 <strong>' + esc(site.latestDate) + '</strong></a>' +
          '</div>' +
        '</div>' +
        '<div class="overview-actions">' +
          '<button type="button" class="pill-action-btn' + (state.onlyFavs ? ' is-active' : '') + '" id="toggleFavFilterBtn">' +
            starOutlineSvg(state.onlyFavs) +
            '<span>收藏</span>' +
            '<span class="tab-count" id="favCountBadge">' + favCount() + '</span>' +
          '</button>' +
          '<button type="button" class="pill-action-btn" id="randomRecallBtn" title="从当前列表随机抽一篇回顾">' +
            '<span>🎲 随机回顾</span>' +
          '</button>' +
        '</div>' +
      '</section>' +

      '<section class="controls-bar">' +
        '<div class="controls-row is-primary-row">' +
          '<div class="category-tabs">' + catTabsHtml + '</div>' +
          '<button type="button" class="mobile-filter-toggle' + (activeSecondaryCount > 0 ? ' has-active' : '') + '" id="mobileFilterToggle">' +
            '<span>筛选' + (activeSecondaryCount > 0 ? ' (' + activeSecondaryCount + ')' : '') + (state.mobileFiltersOpen ? ' ▴' : ' ▾') + '</span>' +
          '</button>' +
          '<div class="view-controls view-controls-desktop">' +
            '<div class="segmented" role="group" aria-label="排序方式">' +
              '<button type="button" class="seg-btn' + (state.sort === 'latest' ? ' active' : '') + '" data-sort="latest">最新</button>' +
              '<button type="button" class="seg-btn' + (state.sort === 'grouped' ? ' active' : '') + '" data-sort="grouped">按行业</button>' +
            '</div>' +
            '<div class="segmented" role="group" aria-label="视图切换">' +
              '<button type="button" class="seg-btn' + (state.view === 'grid' ? ' active' : '') + '" data-view="grid" title="卡片网格">' +
                '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>' +
                '<span>卡片</span>' +
              '</button>' +
              '<button type="button" class="seg-btn' + (state.view === 'list' ? ' active' : '') + '" data-view="list" title="紧凑列表">' +
                '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke-linecap="round"/></svg>' +
                '<span>列表</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="secondary-filters' + (state.mobileFiltersOpen ? '' : ' is-mobile-collapsed') + '" id="secondaryFilters">' +
          '<div class="controls-row">' +
            '<div class="subtype-bar">' +
              subtypeHtml +
              '<span class="filter-divider"></span>' +
              rangeChipsHtml +
            '</div>' +
          '</div>' +
          '<div class="hot-tags-bar">' +
            '<span class="hot-tags-label">高频关键词：</span>' +
            hotKwsHtml +
            '<a href="#/tags" class="tag-pill" style="color:var(--accent)">全部专题 →</a>' +
          '</div>' +
        '</div>' +

        activeSummaryHtml +
      '</section>' +

      '<section id="postsContainer">' +
        renderCollectionHtml(filtered, state.sort === 'grouped' && state.category === 'all') +
      '</section>';

    bindHomeEvents();

    if (restoreScroll && state.homeScrollY > 0) {
      window.scrollTo({ top: state.homeScrollY, behavior: 'instant' });
    }
  }

  function bindHomeEvents() {
    appEl.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.category = btn.getAttribute('data-cat');
        renderHome(false);
      });
    });

    appEl.querySelectorAll('[data-subtype]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.subtype = btn.getAttribute('data-subtype');
        renderHome(false);
      });
    });

    appEl.querySelectorAll('[data-range]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.range = btn.getAttribute('data-range');
        renderHome(false);
      });
    });

    appEl.querySelectorAll('[data-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sort = btn.getAttribute('data-sort');
        renderHome(false);
      });
    });

    appEl.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.view = btn.getAttribute('data-view');
        saveStorage('openhub-view', state.view);
        renderHome(false);
      });
    });

    appEl.querySelectorAll('[data-hot-tag]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = btn.getAttribute('data-hot-tag');
        state.tag = (state.tag && normalizeKw(state.tag) === normalizeKw(t)) ? '' : t;
        renderHome(false);
      });
    });

    var mobToggle = document.getElementById('mobileFilterToggle');
    if (mobToggle) {
      mobToggle.addEventListener('click', function () {
        state.mobileFiltersOpen = !state.mobileFiltersOpen;
        var panel = document.getElementById('secondaryFilters');
        if (panel) panel.classList.toggle('is-mobile-collapsed', !state.mobileFiltersOpen);
        var span = mobToggle.querySelector('span');
        if (span) {
          span.textContent = span.textContent.replace(/[▾▴]$/, state.mobileFiltersOpen ? '▴' : '▾');
        }
      });
    }

    var favFilterBtn = document.getElementById('toggleFavFilterBtn');
    if (favFilterBtn) {
      favFilterBtn.addEventListener('click', function () {
        state.onlyFavs = !state.onlyFavs;
        renderHome(false);
      });
    }

    var randBtn = document.getElementById('randomRecallBtn');
    if (randBtn) {
      randBtn.addEventListener('click', function () {
        var pool = state.currentListIds.length ? state.currentListIds : state.data.posts.map(function (p) { return p.id; });
        if (!pool.length) return;
        var candidates = pool.length > 1 ? pool.filter(function (id) { return id !== state.lastRandomId; }) : pool;
        var pick = candidates[Math.floor(Math.random() * candidates.length)];
        state.lastRandomId = pick;
        openDrawer(pick, { resetHistory: true });
      });
    }

    var exportBtn = document.getElementById('exportFavsBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var payload = JSON.stringify(Object.keys(state.favs));
        navigator.clipboard.writeText(payload).then(function () {
          exportBtn.textContent = '已复制 JSON ✓';
          setTimeout(function () { exportBtn.textContent = '导出收藏'; }, 1800);
        }).catch(function () {
          window.prompt('复制以下收藏 JSON 并在另一台设备导入：', payload);
        });
      });
    }

    var importBtn = document.getElementById('importFavsBtn');
    if (importBtn) {
      importBtn.addEventListener('click', function () {
        var raw = window.prompt('粘贴之前导出的收藏 JSON 数组：');
        if (!raw) return;
        try {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            arr.forEach(function (id) { if (typeof id === 'string') state.favs[id] = true; });
            saveFavSet();
            renderHome(false);
          }
        } catch (e) {
          window.alert('JSON 格式不正确，请确认粘贴完整内容。');
        }
      });
    }

    var resetTop = document.getElementById('clearAllFiltersTop');
    if (resetTop) resetTop.addEventListener('click', resetAllHomeFilters);

    bindCardInteractions(appEl);
  }

  function resetAllHomeFilters() {
    state.category = 'all';
    state.subtype = 'all';
    state.range = 'all';
    state.onlyFavs = false;
    state.tag = '';
    renderHome(false);
  }

  function bindCardInteractions(root) {
    root.querySelectorAll('[data-stop-card]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.stopPropagation(); });
    });

    root.querySelectorAll('[data-toggle-fav]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-toggle-fav');
        toggleFav(id);
        if (state.onlyFavs && !isFav(id) && !state.drawerOpen) {
          renderHome(false);
        }
      });
    });

    root.querySelectorAll('[data-filter-tag]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var t = btn.getAttribute('data-filter-tag');
        closeDrawer();
        state.category = 'all';
        state.onlyFavs = false;
        state.tag = (state.tag && normalizeKw(state.tag) === normalizeKw(t)) ? '' : t;
        navigate('#/');
      });
    });

    root.querySelectorAll('[data-open-drawer]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-open-drawer');
        state.homeScrollY = window.scrollY || 0;
        openDrawer(id, { resetHistory: true });
      });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          var id = el.getAttribute('data-open-drawer');
          state.homeScrollY = window.scrollY || 0;
          openDrawer(id, { resetHistory: true });
        }
      });
    });

    var resetBtn = root.querySelector('#resetFiltersBtn');
    if (resetBtn) resetBtn.addEventListener('click', resetAllHomeFilters);
  }

  /* ========================================================================
     Timeline & Activity Heatmap View (#/timeline)
     ======================================================================== */
  function fmtDateISO(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function heatLevel(count, maxCount) {
    if (!count) return 0;
    if (count === 1) return 1;
    if (count <= 3) return 2;
    if (count <= Math.max(8, Math.floor(maxCount * 0.45))) return 3;
    return 4;
  }

  function renderTimeline() {
    updateNavHighlight('timeline');
    document.title = '时间线与活动热力图 · OpenHub';
    var activity = state.data.activity || {};
    var activeDays = Object.keys(activity).sort();
    var maxCount = Math.max.apply(null, [1].concat(activeDays.map(function (d) { return activity[d]; })));

    var anchorStr = state.data.site.latestDate || fmtDateISO(new Date());
    var anchorDate = new Date(anchorStr + 'T00:00:00');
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
        var lv = heatLevel(cnt, maxCount);
        var selected = state.timelineDate === iso ? ' selected' : '';
        var interactive = cnt > 0 ? ' interactive' : '';

        if (d === 0 && cur.getMonth() !== lastMonth) {
          lastMonth = cur.getMonth();
          monthLabels.push({ week: w, label: (cur.getMonth() + 1) + '月' });
        }

        cellsHtml +=
          '<div class="heat-cell' + interactive + selected + '" data-level="' + lv + '" data-heat-date="' + iso + '" data-heat-count="' + cnt + '"></div>';
      }
    }

    var monthsHtml = monthLabels.map(function (m) {
      return '<span class="heatmap-month-label" style="left:' + (m.week * 15) + 'px">' + m.label + '</span>';
    }).join('');

    var total = state.data.site.totalPosts || 1;
    var distBarHtml = state.data.categories.map(function (c) {
      var pct = ((c.count / total) * 100).toFixed(2);
      return '<div style="width:' + pct + '%;background:' + catColor(c.name) + '" title="' + esc(c.name) + '：' + c.count + ' 篇 (' + Math.round(c.count / total * 100) + '%)"></div>';
    }).join('');

    var distLegendHtml = state.data.categories.map(function (c) {
      return (
        '<span class="cat-dist-item">' +
          '<span class="cat-dot" style="--cat-color:' + catColor(c.name) + '"></span>' +
          '<span>' + esc(c.name) + '</span>' +
          '<span class="card-date">' + c.count + '</span>' +
        '</span>'
      );
    }).join('');

    var groupedByDate = {};
    var flatIds = [];
    state.data.posts.forEach(function (p) {
      if (state.timelineDate && p.date !== state.timelineDate) return;
      if (!groupedByDate[p.date]) groupedByDate[p.date] = [];
      groupedByDate[p.date].push(p);
    });
    var sortedDates = Object.keys(groupedByDate).sort().reverse();

    var timelineHtml = sortedDates.map(function (dt) {
      var list = groupedByDate[dt];
      list.forEach(function (p) { flatIds.push(p.id); });
      return (
        '<div class="timeline-day" id="day-' + dt + '">' +
          '<span class="timeline-day-dot"></span>' +
          '<div class="timeline-day-head">' +
            '<span class="timeline-date">' + esc(dt) + '</span>' +
            '<span class="group-count">' + list.length + ' 篇</span>' +
          '</div>' +
          '<div class="posts-list">' + list.map(renderListRowHtml).join('') + '</div>' +
        '</div>'
      );
    }).join('');
    state.currentListIds = flatIds;

    var dateFilterBanner = state.timelineDate
      ? '<div class="active-filters-banner" style="margin-bottom:20px">' +
          '<span>正在查看 <strong>' + esc(state.timelineDate) + '</strong> 的归档（共 ' + (activity[state.timelineDate] || 0) + ' 篇）</span>' +
          '<button type="button" class="reset-link" id="clearTimelineDateBtn">查看全部日期</button>' +
        '</div>'
      : '';

    appEl.innerHTML =
      '<div class="page-head">' +
        '<div>' +
          '<h1 class="page-title">归档时间线</h1>' +
          '<p class="page-desc">点击热力图中有颜色的日期可筛选当天内容；点击任意条目在右侧抽屉快速预览。</p>' +
        '</div>' +
      '</div>' +

      '<section class="heatmap-card">' +
        '<div class="heatmap-top">' +
          '<div class="heatmap-summary">' +
            '累计活跃 <strong>' + activeDays.length + '</strong> 天 · 共归档 <strong>' + state.data.site.totalPosts + '</strong> 篇 · 单日最高 <strong>' + maxCount + '</strong> 篇' +
          '</div>' +
          '<div class="heatmap-legend">' +
            '<span>少</span>' +
            '<span class="heat-cell" data-level="0"></span>' +
            '<span class="heat-cell" data-level="1"></span>' +
            '<span class="heat-cell" data-level="2"></span>' +
            '<span class="heat-cell" data-level="3"></span>' +
            '<span class="heat-cell" data-level="4"></span>' +
            '<span>多</span>' +
          '</div>' +
        '</div>' +
        '<div class="heatmap-scroll">' +
          '<div class="heatmap-wrap">' +
            '<div class="heatmap-weekdays"><span>日</span><span></span><span>二</span><span></span><span>四</span><span></span><span>六</span></div>' +
            '<div class="heatmap-grid-col">' +
              '<div class="heatmap-months" style="width:' + (weeks * 15) + 'px">' + monthsHtml + '</div>' +
              '<div class="heatmap-grid">' + cellsHtml + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="cat-dist-bar">' + distBarHtml + '</div>' +
        '<div class="cat-dist-legend">' + distLegendHtml + '</div>' +
      '</section>' +

      dateFilterBanner +
      '<section class="timeline-feed">' + timelineHtml + '</section>';

    appEl.querySelectorAll('[data-heat-date]').forEach(function (cell) {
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
          renderTimeline();
        });
      }
    });

    var clearDateBtn = document.getElementById('clearTimelineDateBtn');
    if (clearDateBtn) {
      clearDateBtn.addEventListener('click', function () {
        state.timelineDate = '';
        renderTimeline();
      });
    }

    bindCardInteractions(appEl);
  }

  function positionTooltip(e) {
    var x = e.clientX + 12;
    var y = e.clientY - 34;
    if (x + 160 > window.innerWidth) x = e.clientX - 150;
    if (y < 8) y = e.clientY + 14;
    heatmapTooltipEl.style.left = x + 'px';
    heatmapTooltipEl.style.top = y + 'px';
  }

  /* ========================================================================
     Tags / Keywords Hub View (#/tags) — Defaults to Aggregated (>=2) Topics
     ======================================================================== */
  function renderTagsHub(initialTag) {
    updateNavHighlight('tags');
    document.title = '关键词与标签专题 · OpenHub';
    if (typeof initialTag === 'string' && initialTag) {
      state.tagHubSelected = initialTag;
    }

    var aggList = (state.data.keywords && state.data.keywords.length) ? state.data.keywords : state.data.tags.filter(function (t) { return t.count >= 2; });
    var rawList = state.data.tags;
    var sourceList = state.tagHubMode === 'agg' ? aggList.slice() : rawList.slice();

    if (state.tagHubSort === 'alpha') {
      sourceList.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
    }

    var q = state.tagHubQuery.trim().toLowerCase();
    var visibleTags = q
      ? sourceList.filter(function (t) { return t.name.toLowerCase().indexOf(q) !== -1; })
      : sourceList;

    var selectedTag = state.tagHubSelected || (visibleTags[0] ? visibleTags[0].name : '');
    var matchingPosts = selectedTag
      ? state.data.posts.filter(function (p) { return postMatchesKeyword(p, selectedTag); })
      : [];
    state.currentListIds = matchingPosts.map(function (p) { return p.id; });

    var cloudHtml = visibleTags.length
      ? visibleTags.map(function (t) {
          var isHot = t.count >= 4 ? ' is-hot' : '';
          var active = selectedTag && normalizeKw(t.name) === normalizeKw(selectedTag) ? ' active' : '';
          return (
            '<button type="button" class="tag-cloud-btn' + isHot + active + '" data-hub-tag="' + esc(t.name) + '">' +
              '<span>#' + esc(t.name) + '</span>' +
              '<span class="cnt">' + t.count + '</span>' +
            '</button>'
          );
        }).join('')
      : '<span style="color:var(--text-muted);font-size:13px">没有匹配的关键词</span>';

    appEl.innerHTML =
      '<div class="page-head">' +
        '<div>' +
          '<h1 class="page-title">关键词专题</h1>' +
          '<p class="page-desc">默认聚焦跨篇串联的聚合关键词（≥2 篇共 ' + aggList.length + ' 个），可随时切换查看全部 ' + rawList.length + ' 个原始标签。</p>' +
        '</div>' +
        '<div class="tags-toolbar">' +
          '<input type="text" class="tags-search" id="tagHubSearch" placeholder="筛选关键词..." value="' + esc(state.tagHubQuery) + '" />' +
          '<div class="segmented">' +
            '<button type="button" class="seg-btn' + (state.tagHubMode === 'agg' ? ' active' : '') + '" data-tag-mode="agg">聚合 (' + aggList.length + ')</button>' +
            '<button type="button" class="seg-btn' + (state.tagHubMode === 'all' ? ' active' : '') + '" data-tag-mode="all">全部 (' + rawList.length + ')</button>' +
          '</div>' +
          '<div class="segmented">' +
            '<button type="button" class="seg-btn' + (state.tagHubSort === 'count' ? ' active' : '') + '" data-tag-sort="count">按频次</button>' +
            '<button type="button" class="seg-btn' + (state.tagHubSort === 'alpha' ? ' active' : '') + '" data-tag-sort="alpha">按名称</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<section class="tags-cloud-card" id="tagsCloudCard">' + cloudHtml + '</section>' +

      (selectedTag
        ? '<section>' +
            '<div class="group-header">' +
              '<h2 class="group-title">#' + esc(selectedTag) + '</h2>' +
              '<span class="group-count">' + matchingPosts.length + ' 篇串联归档</span>' +
            '</div>' +
            '<div class="cards-grid">' + matchingPosts.map(renderCardHtml).join('') + '</div>' +
          '</section>'
        : '');

    var searchInput = document.getElementById('tagHubSearch');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.tagHubQuery = searchInput.value;
        var pos = searchInput.selectionStart;
        renderTagsHub();
        var nextInput = document.getElementById('tagHubSearch');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    appEl.querySelectorAll('[data-tag-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tagHubMode = btn.getAttribute('data-tag-mode');
        renderTagsHub();
      });
    });

    appEl.querySelectorAll('[data-tag-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tagHubSort = btn.getAttribute('data-tag-sort');
        renderTagsHub();
      });
    });

    appEl.querySelectorAll('[data-hub-tag]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tagHubSelected = btn.getAttribute('data-hub-tag');
        renderTagsHub();
      });
    });

    bindCardInteractions(appEl);
  }

  /* ========================================================================
     Same-Origin Self-Hosted PDF.js Interactive Reader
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
        reject(new Error('未找到内置 PDF.js 资源（请切换到原生模式或下载查看）'));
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
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-prev title="上一页">‹ 上一页</button>' +
            '<span class="pdfjs-page-indicator" data-pdf-page-ind>1 / 1</span>' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-next title="下一页">下一页 ›</button>' +
          '</div>' +
          '<div class="pdfjs-ctrl-group">' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-zoom-out title="缩小">−</button>' +
            '<button type="button" class="pdfjs-ctrl-btn pdfjs-zoom-indicator" data-pdf-zoom-reset title="重置">100%</button>' +
            '<button type="button" class="pdfjs-ctrl-btn" data-pdf-zoom-in title="放大">+</button>' +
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
      var hostW = (scrollHost.clientWidth || 760) - 36;
      var baseW = Math.min(Math.max(hostW, 260), 820);
      return Math.round(baseW * zoom);
    }

    function renderSinglePage(entry, version) {
      if (destroyed || !pdfDoc || entry.rendering || entry.renderedVersion === version) return;
      entry.rendering = true;

      pdfDoc.getPage(entry.num).then(function (page) {
        if (destroyed || version !== renderVersion) {
          entry.rendering = false;
          return;
        }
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
      }).catch(function () {
        entry.rendering = false;
      });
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
              var item = pageEntries[num - 1];
              if (item) renderSinglePage(item, renderVersion);
            }
          });
        }, { root: scrollHost, rootMargin: '500px 0px' });

        activeObserver = new IntersectionObserver(function (entries) {
          var best = null;
          entries.forEach(function (ev) {
            if (ev.isIntersecting && (!best || ev.intersectionRatio > best.intersectionRatio)) {
              best = ev;
            }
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
        var loadingTask = pdfjsLib.getDocument({
          url: pdfUrl,
          cMapUrl: PDFJS_LOCAL_CMAPS,
          cMapPacked: true,
          standardFontDataUrl: PDFJS_LOCAL_FONTS
        });
        loadingTask.onProgress = function (prog) {
          if (destroyed || !progressBar) return;
          if (prog && prog.total > 0) {
            var pct = Math.min(100, Math.round((prog.loaded / prog.total) * 100));
            progressBar.style.width = pct + '%';
            if (statusText) statusText.textContent = '正在下载 PDF 文档... ' + pct + '%';
          }
        };
        return loadingTask.promise;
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
            '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">' +
              '<a class="btn-primary" href="' + esc(pdfUrl) + '" target="_blank" rel="noopener noreferrer">新标签打开 PDF ↗</a>' +
              '<a class="btn-secondary" href="' + esc(pdfUrl) + '" download>下载原件</a>' +
            '</div>' +
          '</div>';
      });
  }

  /* ========================================================================
     Shared Post Detail Builder (Used by Both Slide-Over Drawer & Full Page)
     ======================================================================== */
  function fetchPostDetail(postId) {
    if (state.postCache[postId]) {
      return Promise.resolve(state.postCache[postId]);
    }
    return fetch('./data/posts/' + encodeURIComponent(postId) + '.json')
      .then(function (res) {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then(function (post) {
        state.postCache[postId] = post;
        return post;
      });
  }

  function buildPrimaryStageHtml(post) {
    if (post.subtype === 'text') {
      var charCount = (post.rawText || '').replace(/\s+/g, '').length;
      return (
        '<section class="note-stage">' +
          '<div class="stage-toolbar">' +
            '<div class="stage-toolbar-left">' +
              subtypeIconSvg('text') +
              '<span>原稿内容</span>' +
              '<span class="stage-meta-muted">' + charCount + ' 字</span>' +
            '</div>' +
            '<div class="stage-toolbar-right">' +
              '<button type="button" class="stage-btn" data-copy-raw-text>复制原文</button>' +
            '</div>' +
          '</div>' +
          '<div class="note-stage-body prose">' + (post.originalHtml || '<p>（无正文内容）</p>') + '</div>' +
        '</section>'
      );
    }

    if (post.subtype === 'image') {
      var imgs = post.images || [];
      var firstImg = imgs[0];
      var mediaHtml = imgs.length
        ? '<section class="media-stage">' +
            '<div class="stage-toolbar">' +
              '<div class="stage-toolbar-left">' +
                subtypeIconSvg('image') +
                '<span>原图展示</span>' +
                '<span class="stage-meta-muted">点击图片全屏缩放</span>' +
              '</div>' +
              (firstImg
                ? '<div class="stage-toolbar-right">' +
                    '<button type="button" class="stage-btn" data-open-hero-lb>全屏放大</button>' +
                    '<a class="stage-btn" href="' + esc(firstImg.src) + '" target="_blank" rel="noopener noreferrer">新标签原图 ↗</a>' +
                    '<a class="stage-btn" href="' + esc(firstImg.src) + '" download>下载原图</a>' +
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

      var extraNotes = post.originalHtml
        ? '<div class="prose" data-article-prose>' + post.originalHtml + '</div>'
        : '';

      return mediaHtml + extraNotes;
    }

    if (post.subtype === 'file' && post.docUrl) {
      var ext = (post.docExt || '').toLowerCase();
      var extUpper = ext ? ext.toUpperCase() : 'FILE';
      var extCls = ext === 'pdf'
        ? 'is-pdf'
        : (ext === 'docx' || ext === 'doc'
          ? 'is-docx'
          : (ext === 'md' || ext === 'markdown' ? 'is-md' : (ext === 'txt' ? 'is-txt' : '')));
      var metaParts = [post.docSize, post.docMeta].filter(Boolean).join(' · ');

      var modeSwitchHtml = '';
      var extraToolsHtml = '';
      var bodyHtml = '';
      var usePdfjsDefault = !!(state.data && state.data.site && state.data.site.hasPdfjs);

      if (ext === 'pdf') {
        modeSwitchHtml =
          '<div class="segmented" role="group" aria-label="PDF 预览模式">' +
            '<button type="button" class="seg-btn' + (usePdfjsDefault ? ' active' : '') + '" data-pdf-mode="pdfjs">PDF.js 视图</button>' +
            '<button type="button" class="seg-btn' + (!usePdfjsDefault ? ' active' : '') + '" data-pdf-mode="native">原生模式</button>' +
          '</div>';
        bodyHtml = usePdfjsDefault
          ? '<div class="pdfjs-container"><div class="pdfjs-status">正在初始化同源 PDF.js 阅读器...</div></div>'
          : '<iframe class="pdf-embed-frame" src="' + esc(post.docUrl) + '#view=FitH&toolbar=1" title="' + esc(post.title) + '"></iframe>';
      } else if (ext === 'docx' && (post.docPreviewHtml || post.docxHtml)) {
        modeSwitchHtml =
          '<div class="segmented" role="group" aria-label="Word 预览模式">' +
            '<button type="button" class="seg-btn active" data-docx-mode="web">高清网页版</button>' +
            '<button type="button" class="seg-btn" data-docx-mode="office">Office 原版</button>' +
          '</div>';
        bodyHtml =
          '<div class="docx-paper-wrap"><div class="docx-paper">' + (post.docPreviewHtml || post.docxHtml) + '</div></div>';
      } else if ((ext === 'md' || ext === 'markdown' || ext === 'txt') && post.docPreviewHtml) {
        if (post.docRawText) {
          extraToolsHtml = '<button type="button" class="stage-btn" data-copy-doc-raw>复制全文</button>';
        }
        bodyHtml =
          '<div class="docx-paper-wrap"><div class="docx-paper prose">' + post.docPreviewHtml + '</div></div>';
      } else {
        bodyHtml =
          '<div class="office-notice">' +
            '<p>该格式（.' + esc(extUpper) + '）暂不支持直接内嵌渲染，请点击下载查看原件。</p>' +
            '<a class="btn-primary" href="' + esc(post.docUrl) + '" download>下载原件</a>' +
          '</div>';
      }

      var viewerHtml =
        '<section class="doc-viewer" data-doc-viewer>' +
          '<div class="stage-toolbar">' +
            '<div class="stage-toolbar-left">' +
              '<span class="doc-ext-pill ' + extCls + '">' + esc(extUpper) + '</span>' +
              '<span>' + esc(post.docName || post.title) + '</span>' +
              (metaParts ? '<span class="stage-meta-muted">' + esc(metaParts) + '</span>' : '') +
            '</div>' +
            '<div class="stage-toolbar-right">' +
              modeSwitchHtml +
              extraToolsHtml +
              '<button type="button" class="stage-btn" data-toggle-fs>全屏</button>' +
              (ext === 'pdf'
                ? '<a class="stage-btn" href="' + esc(post.docUrl) + '" target="_blank" rel="noopener noreferrer">新标签 ↗</a>'
                : '') +
              '<a class="stage-btn" href="' + esc(post.docUrl) + '" download>下载原件</a>' +
            '</div>' +
          '</div>' +
          '<div class="doc-viewer-body" data-doc-viewer-body>' + bodyHtml + '</div>' +
        '</section>';

      var fileMetaNotes = post.originalHtml
        ? '<div class="prose" data-article-prose>' + post.originalHtml + '</div>'
        : '';

      return viewerHtml + fileMetaNotes;
    }

    return '<div class="prose" data-article-prose>' + (post.originalHtml || '') + '</div>';
  }

  function buildKeywordsAndRecallHtml(post, inDrawer) {
    var kwItems = post.keywordItems && post.keywordItems.length
      ? post.keywordItems
      : (post.tags || []).map(function (t) { return { name: t, count: 1 }; });

    var kwPanelHtml = kwItems.length
      ? '<section class="keywords-panel">' +
          '<div class="keywords-panel-head">' +
            '<span>关键词 · 点击串联同类内容</span>' +
          '</div>' +
          '<div class="keywords-strip">' +
            kwItems.map(function (k) {
              var linkedCls = k.count >= 2 ? ' is-linked' : '';
              var cntBadge = k.count >= 2 ? '<span class="kw-cnt">' + k.count + '</span>' : '';
              return (
                '<button type="button" class="kw-chip' + linkedCls + '" data-jump-kw="' + esc(k.name) + '">' +
                  '<span>#' + esc(k.name) + '</span>' + cntBadge +
                '</button>'
              );
            }).join('') +
          '</div>' +
        '</section>'
      : '';

    var related = post.related || [];
    var recallHtml = related.length
      ? '<section class="recall-section">' +
          '<div class="recall-header">' +
            '<h3 class="recall-title">🔗 相似内容 · 关键词串联</h3>' +
            '<span class="recall-hint">帮你快速回忆关联资料</span>' +
          '</div>' +
          '<div class="recall-list">' +
            related.map(function (r) {
              var sharedHtml = (r.shared || []).map(function (sk) {
                return '<span class="shared-kw-pill">#' + esc(sk) + '</span>';
              }).join('');
              return (
                '<button type="button" class="recall-card" data-recall-open="' + esc(r.id) + '" data-in-drawer="' + (inDrawer ? '1' : '0') + '">' +
                  '<div class="recall-card-top">' +
                    '<span class="card-cat-badge"><span class="cat-dot" style="--cat-color:' + catColor(r.category) + '"></span>' + esc(r.category) + '</span>' +
                    '<span class="card-date">' + esc(r.date) + '</span>' +
                  '</div>' +
                  '<div class="recall-card-title">' + esc(r.title) + '</div>' +
                  '<p class="recall-card-summary">' + esc(r.summary) + '</p>' +
                  (sharedHtml
                    ? '<div class="recall-shared-row"><span class="shared-kw-label">共同点：</span>' + sharedHtml + '</div>'
                    : '') +
                '</button>'
              );
            }).join('') +
          '</div>' +
        '</section>'
      : '';

    return kwPanelHtml + recallHtml;
  }

  function buildArticleInnerHtml(post, opts) {
    var inDrawer = !!(opts && opts.inDrawer);
    var badge = postBadgeInfo(post);
    var favActive = isFav(post.id);

    var actionsHtml = '';
    if (post.externalUrl) {
      var ctaLabel = post.subtype === 'github' ? '访问 GitHub 仓库' : '打开原链接';
      actionsHtml +=
        '<a href="' + esc(post.externalUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-primary">' +
          subtypeIconSvg(badge.icon) + '<span>' + ctaLabel + '</span>' + extLinkSvg() +
        '</a>';
    }
    if (post.docUrl) {
      actionsHtml +=
        '<a href="' + esc(post.docUrl) + '" download class="btn-secondary">' +
          subtypeIconSvg('file') + '<span>下载 ' + esc((post.docExt || '原件').toUpperCase()) + '</span>' +
        '</a>';
    }
    if (!inDrawer) {
      actionsHtml +=
        '<button type="button" class="btn-secondary' + (favActive ? ' is-fav' : '') + '" data-toggle-fav="' + esc(post.id) + '" data-fav-label>' +
          starOutlineSvg(favActive) + '<span>' + (favActive ? '已收藏' : '收藏') + '</span>' +
        '</button>';
    }
    actionsHtml +=
      '<a href="' + esc(post.githubUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary">' +
        '<span>Markdown 源文件</span>' + extLinkSvg() +
      '</a>';

    var summaryHtml = post.summary
      ? '<div class="summary-callout">' +
          '<div class="summary-callout-label">一句话摘要</div>' +
          '<p class="summary-callout-text">' + esc(post.summary) + '</p>' +
        '</div>'
      : '';

    var primaryStageHtml = buildPrimaryStageHtml(post);

    var legacyAnalysisHtml = post.analysisHtml
      ? '<details class="md-details legacy-analysis">' +
          '<summary class="md-summary">' +
            '<span>历史归档附带：AI 核心分析与要点（点击展开）</span>' +
            '<svg class="details-chevron" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 4l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '</summary>' +
          '<div class="md-details-body prose">' + post.analysisHtml + '</div>' +
        '</details>'
      : '';

    var repoChips = '';
    if (post.repo) repoChips += '<span class="type-badge is-github">' + esc(post.repo) + '</span>';
    if (post.stars) repoChips += '<span class="star-chip">' + starSvg() + esc(post.stars) + '</span>';
    if (post.language) repoChips += '<span class="type-badge">' + esc(post.language) + '</span>';

    // Prev / Next pager in full-page mode
    var pagerHtml = '';
    if (!inDrawer) {
      var listIds = state.currentListIds.length ? state.currentListIds : state.data.posts.map(function (p) { return p.id; });
      var idx = listIds.indexOf(post.id);
      var prevPost = idx > 0 ? findPostSummaryById(listIds[idx - 1]) : null;
      var nextPost = (idx >= 0 && idx < listIds.length - 1) ? findPostSummaryById(listIds[idx + 1]) : null;
      if (prevPost || nextPost) {
        pagerHtml =
          '<nav class="article-pager" aria-label="上下篇切换">' +
            (prevPost
              ? '<a class="pager-btn" href="#/post/' + esc(prevPost.id) + '"><span class="pager-dir">← 上一篇</span><span class="pager-title">' + esc(prevPost.title) + '</span></a>'
              : '<div></div>') +
            (nextPost
              ? '<a class="pager-btn is-next" href="#/post/' + esc(nextPost.id) + '"><span class="pager-dir">下一篇 →</span><span class="pager-title">' + esc(nextPost.title) + '</span></a>'
              : '<div></div>') +
          '</nav>';
      }
    }

    return (
      '<header class="article-header">' +
        '<div class="article-meta-row">' +
          '<span class="card-cat-badge"><span class="cat-dot" style="--cat-color:' + catColor(post.category) + '"></span>' + esc(post.category) + '</span>' +
          '<span class="type-badge ' + badge.cls + '">' + subtypeIconSvg(badge.icon) + esc(badge.text) + '</span>' +
          repoChips +
          '<span class="card-date">' + esc(post.date) + '</span>' +
        '</div>' +
        '<h1 class="article-title">' + esc(post.title) + '</h1>' +
        '<div class="article-actions">' + actionsHtml + '</div>' +
      '</header>' +

      summaryHtml +
      primaryStageHtml +
      legacyAnalysisHtml +
      '<footer class="article-footer">' +
        buildKeywordsAndRecallHtml(post, inDrawer) +
        pagerHtml +
      '</footer>'
    );
  }

  function findPostSummaryById(id) {
    if (!state.data) return null;
    for (var i = 0; i < state.data.posts.length; i++) {
      if (state.data.posts[i].id === id) return state.data.posts[i];
    }
    return null;
  }

  function enhanceArticleInteractions(root, post, inDrawer) {
    // Auto-expand first <details> excerpt for URL/GitHub posts (avoid extra click!)
    if (post.subtype === 'github' || post.subtype === 'web') {
      var proseEl = root.querySelector('[data-article-prose]');
      if (proseEl) {
        var firstDetails = proseEl.querySelector('details.md-details');
        if (firstDetails) firstDetails.setAttribute('open', '');
      }
    }

    // Copy raw text
    var copyRawBtn = root.querySelector('[data-copy-raw-text]');
    if (copyRawBtn) {
      copyRawBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.rawText || '').then(function () {
          copyRawBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyRawBtn.textContent = '复制原文'; }, 1600);
        });
      });
    }

    // Copy attachment raw text (.md / .txt)
    var copyDocBtn = root.querySelector('[data-copy-doc-raw]');
    if (copyDocBtn) {
      copyDocBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.docRawText || '').then(function () {
          copyDocBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyDocBtn.textContent = '复制全文'; }, 1600);
        });
      });
    }

    // Hero image fullscreen
    var heroLbBtn = root.querySelector('[data-open-hero-lb]');
    if (heroLbBtn && post.images && post.images[0]) {
      heroLbBtn.addEventListener('click', function () {
        openLightbox(post.images[0].src, post.images[0].alt || post.title);
      });
    }

    // Document viewer fullscreen
    var docViewerEl = root.querySelector('[data-doc-viewer]');
    var fsBtn = root.querySelector('[data-toggle-fs]');
    if (docViewerEl && fsBtn) {
      fsBtn.addEventListener('click', function () {
        var on = docViewerEl.classList.toggle('is-fullscreen');
        fsBtn.textContent = on ? '退出全屏' : '全屏';
        if (!inDrawer) document.body.style.overflow = on ? 'hidden' : '';
      });
    }

    // PDF viewer init & toggle
    var viewerBody = root.querySelector('[data-doc-viewer-body]');
    if (post.subtype === 'file' && post.docExt === 'pdf' && viewerBody) {
      var usePdfjsDefault = !!(state.data && state.data.site && state.data.site.hasPdfjs);
      if (usePdfjsDefault) {
        mountPdfJsViewer(viewerBody, post.docUrl);
      }
      root.querySelectorAll('[data-pdf-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-pdf-mode');
          root.querySelectorAll('[data-pdf-mode]').forEach(function (b) {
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

    // DOCX mode toggle
    if (post.subtype === 'file' && post.docExt === 'docx' && viewerBody) {
      root.querySelectorAll('[data-docx-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-docx-mode');
          root.querySelectorAll('[data-docx-mode]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          if (mode === 'web') {
            viewerBody.innerHTML =
              '<div class="docx-paper-wrap"><div class="docx-paper">' + (post.docPreviewHtml || post.docxHtml) + '</div></div>';
            bindLightboxTriggers(viewerBody);
          } else if (isLocalhost()) {
            viewerBody.innerHTML =
              '<div class="office-notice">' +
                '<p>微软 Office Online 预览需要公网可访问的 HTTPS 地址，推送到 GitHub Pages 后即可启用。</p>' +
                '<button type="button" class="btn-primary" data-back-web-docx>切回高清网页版</button>' +
              '</div>';
            var backBtn = viewerBody.querySelector('[data-back-web-docx]');
            if (backBtn) {
              backBtn.addEventListener('click', function () {
                var webBtn = root.querySelector('[data-docx-mode="web"]');
                if (webBtn) webBtn.click();
              });
            }
          } else {
            var absDocUrl = new URL(post.docUrl, window.location.href).href;
            var embedSrc = 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(absDocUrl);
            viewerBody.innerHTML =
              '<iframe class="office-embed-frame" src="' + esc(embedSrc) + '" title="' + esc(post.title) + '"></iframe>';
          }
        });
      });
    }

    // Copy code blocks
    root.querySelectorAll('[data-copy-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pre = btn.closest('.code-block').querySelector('pre code');
        if (!pre) return;
        navigator.clipboard.writeText(pre.textContent || '').then(function () {
          btn.textContent = '已复制 ✓';
          setTimeout(function () { btn.textContent = '复制'; }, 1600);
        });
      });
    });

    // Keyword chip click -> jump to Home filtered by keyword
    root.querySelectorAll('[data-jump-kw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var kw = btn.getAttribute('data-jump-kw');
        closeDrawer();
        state.category = 'all';
        state.subtype = 'all';
        state.range = 'all';
        state.onlyFavs = false;
        state.tag = kw;
        navigate('#/');
      });
    });

    // Similar recall card click -> open in drawer (pushing history) or full page
    root.querySelectorAll('[data-recall-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-recall-open');
        if (inDrawer) {
          state.drawerHistory.push({ id: post.id, title: post.title });
          openDrawer(targetId, { resetHistory: false });
        } else {
          navigate('#/post/' + targetId);
        }
      });
    });

    // Fav button inside detail
    root.querySelectorAll('[data-toggle-fav]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleFav(btn.getAttribute('data-toggle-fav'));
      });
    });

    bindLightboxTriggers(root);
  }

  function bindLightboxTriggers(root) {
    root.querySelectorAll('[data-lightbox-img]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.getAttribute('src'), img.getAttribute('alt') || '');
      });
    });
  }

  /* ========================================================================
     Slide-Over Detail Drawer Controller
     ======================================================================== */
  function openDrawer(postId, opts) {
    if (!postId) return;
    if (opts && opts.resetHistory) {
      state.drawerHistory = [];
    }
    cleanupPdfViewer();
    state.drawerOpen = true;
    state.drawerPostId = postId;

    detailDrawerEl.hidden = false;
    detailDrawerEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    renderDrawerTopbar(postId);
    drawerBodyEl.scrollTop = 0;
    drawerBodyEl.innerHTML =
      '<div class="loading-shell"><div class="spinner"></div><span>正在加载归档内容...</span></div>';

    fetchPostDetail(postId)
      .then(function (post) {
        if (!state.drawerOpen || state.drawerPostId !== postId) return;
        renderDrawerTopbar(postId, post);
        drawerBodyEl.innerHTML = '<article class="article-main">' + buildArticleInnerHtml(post, { inDrawer: true }) + '</article>';
        drawerBodyEl.scrollTop = 0;
        enhanceArticleInteractions(drawerBodyEl, post, true);
      })
      .catch(function () {
        if (!state.drawerOpen) return;
        drawerBodyEl.innerHTML =
          '<div class="empty-state"><h3>加载失败</h3><p>未找到这篇归档内容。</p></div>';
      });
  }

  function renderDrawerTopbar(postId, loadedPost) {
    var listIds = state.currentListIds.length ? state.currentListIds : (state.data ? state.data.posts.map(function (p) { return p.id; }) : []);
    var idx = listIds.indexOf(postId);
    var prevId = idx > 0 ? listIds[idx - 1] : '';
    var nextId = (idx >= 0 && idx < listIds.length - 1) ? listIds[idx + 1] : '';
    var prevHist = state.drawerHistory.length ? state.drawerHistory[state.drawerHistory.length - 1] : null;
    var favActive = isFav(postId);

    drawerTopbarEl.innerHTML =
      '<div class="drawer-topbar-left">' +
        (prevHist
          ? '<button type="button" class="drawer-nav-btn drawer-back-chip" id="drawerHistBackBtn" title="返回刚才看的那篇">← 回到：' + esc(prevHist.title) + '</button>'
          : '<button type="button" class="drawer-nav-btn" id="drawerPrevBtn"' + (prevId ? '' : ' disabled') + ' title="上一篇 (←)">‹ <span class="drawer-hide-sm">上一篇</span></button>' +
            '<button type="button" class="drawer-nav-btn" id="drawerNextBtn"' + (nextId ? '' : ' disabled') + ' title="下一篇 (→)"><span class="drawer-hide-sm">下一篇</span> ›</button>') +
      '</div>' +
      '<div class="drawer-topbar-right">' +
        '<button type="button" class="drawer-nav-btn' + (favActive ? ' is-fav' : '') + '" data-toggle-fav="' + esc(postId) + '" data-fav-label>' +
          starOutlineSvg(favActive) + '<span>' + (favActive ? '已收藏' : '收藏') + '</span>' +
        '</button>' +
        '<a class="drawer-nav-btn" href="#/post/' + esc(postId) + '" id="drawerFullPageLink" title="独立整页打开（便于复制分享链接）">独立页 ↗</a>' +
        '<button type="button" class="drawer-nav-btn" id="drawerCloseBtn" aria-label="关闭抽屉" title="关闭 (ESC)">✕</button>' +
      '</div>';

    var histBtn = document.getElementById('drawerHistBackBtn');
    if (histBtn) {
      histBtn.addEventListener('click', function () {
        var last = state.drawerHistory.pop();
        if (last) openDrawer(last.id, { resetHistory: false });
      });
    }

    var pBtn = document.getElementById('drawerPrevBtn');
    if (pBtn && prevId) {
      pBtn.addEventListener('click', function () { openDrawer(prevId, { resetHistory: true }); });
    }

    var nBtn = document.getElementById('drawerNextBtn');
    if (nBtn && nextId) {
      nBtn.addEventListener('click', function () { openDrawer(nextId, { resetHistory: true }); });
    }

    var favBtn = drawerTopbarEl.querySelector('[data-toggle-fav]');
    if (favBtn) {
      favBtn.addEventListener('click', function () { toggleFav(postId); });
    }

    var fullLink = document.getElementById('drawerFullPageLink');
    if (fullLink) {
      fullLink.addEventListener('click', function () { closeDrawer(); });
    }

    var closeBtn = document.getElementById('drawerCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
  }

  function closeDrawer() {
    if (!state.drawerOpen) return;
    cleanupPdfViewer();
    state.drawerOpen = false;
    state.drawerPostId = '';
    state.drawerHistory = [];
    detailDrawerEl.hidden = true;
    detailDrawerEl.setAttribute('aria-hidden', 'true');
    drawerBodyEl.innerHTML = '';
    document.body.style.overflow = '';
    if (state.onlyFavs && parseRoute().path === '/') {
      renderHome(false);
    }
  }

  /* ========================================================================
     Standalone Article Detail View (#/post/<id>)
     ======================================================================== */
  function renderArticle(postId) {
    updateNavHighlight('');
    closeDrawer();
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }

    appEl.innerHTML =
      '<div class="loading-shell"><div class="spinner"></div><span>正在加载归档内容...</span></div>';

    fetchPostDetail(postId)
      .then(function (post) {
        mountStandaloneArticle(post);
      })
      .catch(function () {
        appEl.innerHTML =
          '<div class="empty-state">' +
            '<h3>未找到这篇归档</h3>' +
            '<p>链接可能已变更或该条目尚未构建。</p>' +
            '<a href="#/" class="btn-primary">返回知识库首页</a>' +
          '</div>';
      });
  }

  function mountStandaloneArticle(post) {
    document.title = post.title + ' · OpenHub';
    var hasToc = post.toc && post.toc.length >= 2;
    var isWideStage = !hasToc && (post.subtype === 'file' || post.subtype === 'image');

    var tocHtml = hasToc
      ? '<aside class="article-toc" aria-label="文章目录">' +
          '<div class="toc-title">本页目录</div>' +
          '<ul class="toc-list">' +
            post.toc.map(function (h) {
              return '<li><a class="toc-link level-' + h.level + '" href="#' + esc(h.id) + '" data-toc-id="' + esc(h.id) + '">' + esc(h.text) + '</a></li>';
            }).join('') +
          '</ul>' +
        '</aside>'
      : '';

    appEl.innerHTML =
      '<div class="article-nav-top">' +
        '<div class="breadcrumb">' +
          '<a href="#/" id="backHomeLink">← 返回知识库</a>' +
          '<span>/</span>' +
          '<a href="#/" id="breadcrumbCat">' + esc(post.category) + '</a>' +
        '</div>' +
      '</div>' +

      '<div class="article-layout' + (hasToc ? '' : ' no-toc') + (isWideStage ? ' wide-stage' : '') + '">' +
        '<article class="article-main">' + buildArticleInnerHtml(post, { inDrawer: false }) + '</article>' +
        tocHtml +
      '</div>';

    window.scrollTo({ top: 0, behavior: 'instant' });

    var bcCat = document.getElementById('breadcrumbCat');
    if (bcCat) {
      bcCat.addEventListener('click', function (e) {
        e.preventDefault();
        state.category = post.category;
        state.onlyFavs = false;
        navigate('#/');
      });
    }

    appEl.querySelectorAll('[data-toc-id]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        var target = document.getElementById(link.getAttribute('data-toc-id'));
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    if (hasToc && 'IntersectionObserver' in window) {
      var headings = post.toc.map(function (h) { return document.getElementById(h.id); }).filter(Boolean);
      tocObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var id = entry.target.id;
            appEl.querySelectorAll('[data-toc-id]').forEach(function (a) {
              a.classList.toggle('active', a.getAttribute('data-toc-id') === id);
            });
          }
        });
      }, { rootMargin: '-70px 0px -65% 0px' });
      headings.forEach(function (h) { tocObserver.observe(h); });
    }

    enhanceArticleInteractions(appEl, post, false);
  }

  /* ========================================================================
     Command Palette (⌘K) — Opens Results Directly in Slide-Over Drawer
     ======================================================================== */
  function openSearchModal() {
    if (!state.data) return;
    state.cmdOpen = true;
    state.cmdSelectedIdx = 0;
    searchModalEl.hidden = false;
    searchModalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    cmdInputEl.focus();
    cmdInputEl.select();
    renderCmdResults();
  }

  function closeSearchModal() {
    state.cmdOpen = false;
    searchModalEl.hidden = true;
    searchModalEl.setAttribute('aria-hidden', 'true');
    if (!state.drawerOpen) document.body.style.overflow = '';
  }

  function renderCmdResults() {
    var q = cmdInputEl.value;
    cmdClearBtn.hidden = !q;
    var terms = tokenizeQuery(q);
    var items = [];

    if (!terms.length) {
      items = state.data.posts.slice(0, 8).map(function (p) {
        return { post: p, snippet: p.summary };
      });
      cmdCountEl.textContent = '最近归档 · 共 ' + state.data.site.totalPosts + ' 篇';
    } else {
      items = state.data.posts
        .map(function (p) { return { post: p, score: scorePost(p, terms) }; })
        .filter(function (x) { return x.score > 0; })
        .sort(function (a, b) {
          if (b.score !== a.score) return b.score - a.score;
          return b.post.date.localeCompare(a.post.date);
        })
        .slice(0, 24)
        .map(function (x) {
          return { post: x.post, snippet: extractSnippet(x.post, terms) };
        });
      cmdCountEl.textContent = '找到 ' + items.length + ' 条结果';
    }

    state.cmdItems = items;
    if (state.cmdSelectedIdx >= items.length) state.cmdSelectedIdx = 0;

    if (!items.length) {
      cmdResultsEl.innerHTML = '<div class="cmd-empty">未找到与「' + esc(q) + '」相关的归档内容</div>';
      return;
    }

    var label = terms.length ? '搜索结果（回车快速预览）' : '最近更新';
    cmdResultsEl.innerHTML =
      '<div class="cmd-group-label">' + label + '</div>' +
      items.map(function (it, idx) {
        var p = it.post;
        var sel = idx === state.cmdSelectedIdx ? ' selected' : '';
        return (
          '<button type="button" class="cmd-item' + sel + '" data-cmd-idx="' + idx + '">' +
            '<div class="cmd-item-top">' +
              '<span class="cmd-item-title">' + highlightText(p.title, terms) + '</span>' +
              '<span class="cmd-item-meta">' +
                '<span class="cat-dot" style="--cat-color:' + catColor(p.category) + '"></span>' +
                '<span>' + esc(p.category) + '</span>' +
                '<span>' + esc(p.date) + '</span>' +
              '</span>' +
            '</div>' +
            '<div class="cmd-item-snippet">' + highlightText(it.snippet, terms) + '</div>' +
          '</button>'
        );
      }).join('');

    cmdResultsEl.querySelectorAll('[data-cmd-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectCmdItem(Number(btn.getAttribute('data-cmd-idx')));
      });
      btn.addEventListener('mouseenter', function () {
        state.cmdSelectedIdx = Number(btn.getAttribute('data-cmd-idx'));
        syncCmdSelection();
      });
    });
  }

  function syncCmdSelection() {
    var nodes = cmdResultsEl.querySelectorAll('[data-cmd-idx]');
    nodes.forEach(function (el, idx) {
      var active = idx === state.cmdSelectedIdx;
      el.classList.toggle('selected', active);
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectCmdItem(idx) {
    var item = state.cmdItems[idx];
    if (!item) return;
    closeSearchModal();
    openDrawer(item.post.id, { resetHistory: true });
  }

  /* ========================================================================
     Lightbox (with Zoom Controls)
     ======================================================================== */
  function setLightboxZoom(z) {
    state.lightboxZoom = Math.min(3, Math.max(0.5, Math.round(z * 100) / 100));
    lightboxImgEl.style.transform = 'scale(' + state.lightboxZoom + ')';
    if (lightboxZoomResetEl) {
      lightboxZoomResetEl.textContent = Math.round(state.lightboxZoom * 100) + '%';
    }
  }

  function openLightbox(src, caption) {
    lightboxImgEl.src = src;
    lightboxImgEl.alt = caption;
    lightboxCaptionEl.textContent = caption;
    if (lightboxOpenRawEl) lightboxOpenRawEl.href = src;
    setLightboxZoom(1);
    lightboxModalEl.hidden = false;
    lightboxModalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    lightboxModalEl.hidden = true;
    lightboxModalEl.setAttribute('aria-hidden', 'true');
    lightboxImgEl.src = '';
    setLightboxZoom(1);
    if (!state.drawerOpen) document.body.style.overflow = '';
  }

  /* ========================================================================
     Router & Bootstrap
     ======================================================================== */
  function renderRoute() {
    if (!state.data) return;
    cleanupPdfViewer();
    closeDrawer();
    document.body.style.overflow = '';
    var route = parseRoute();
    if (route.path === '/' || route.path === '') {
      applyHomeParams(route.params);
      renderHome(true);
    } else if (route.path === '/timeline') {
      renderTimeline();
    } else if (route.path === '/tags') {
      var qTag = route.params.get('tag') || route.params.get('kw') || '';
      renderTagsHub(qTag);
    } else if (route.path.indexOf('/post/') === 0) {
      var postId = decodeURIComponent(route.path.slice('/post/'.length));
      renderArticle(postId);
    } else {
      renderHome(false);
    }
  }

  function initGlobalListeners() {
    var isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    var kbdEl = document.getElementById('searchShortcutKbd');
    if (kbdEl && !isMac) kbdEl.textContent = 'Ctrl K';

    document.getElementById('openSearchBtn').addEventListener('click', openSearchModal);
    if (fabSearchBtn) fabSearchBtn.addEventListener('click', openSearchModal);
    if (fabTopBtn) {
      fabTopBtn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    window.addEventListener('scroll', function () {
      if (fabTopBtn) fabTopBtn.hidden = (window.scrollY || 0) < 320;
    }, { passive: true });

    document.getElementById('themeToggleBtn').addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') || 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      saveStorage('openhub-theme', next);
    });

    detailDrawerEl.addEventListener('click', function (e) {
      if (e.target === detailDrawerEl) closeDrawer();
    });

    cmdInputEl.addEventListener('input', function () {
      state.cmdSelectedIdx = 0;
      renderCmdResults();
    });

    cmdClearBtn.addEventListener('click', function () {
      cmdInputEl.value = '';
      cmdInputEl.focus();
      renderCmdResults();
    });

    searchModalEl.addEventListener('click', function (e) {
      if (e.target === searchModalEl) closeSearchModal();
    });

    document.getElementById('lightboxClose').addEventListener('click', closeLightbox);
    document.getElementById('lightboxZoomIn').addEventListener('click', function () {
      setLightboxZoom(state.lightboxZoom + 0.25);
    });
    document.getElementById('lightboxZoomOut').addEventListener('click', function () {
      setLightboxZoom(state.lightboxZoom - 0.25);
    });
    document.getElementById('lightboxZoomReset').addEventListener('click', function () {
      setLightboxZoom(1);
    });

    lightboxStageEl.addEventListener('click', function (e) {
      if (e.target === lightboxStageEl) closeLightbox();
    });
    lightboxStageEl.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setLightboxZoom(state.lightboxZoom + (e.deltaY < 0 ? 0.15 : -0.15));
      }
    }, { passive: false });

    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (state.cmdOpen) closeSearchModal();
        else openSearchModal();
        return;
      }

      if (e.key === 'Escape') {
        if (!lightboxModalEl.hidden) { closeLightbox(); return; }
        var fsViewer = document.querySelector('.doc-viewer.is-fullscreen');
        if (fsViewer) {
          fsViewer.classList.remove('is-fullscreen');
          var fsBtn = fsViewer.querySelector('[data-toggle-fs]');
          if (fsBtn) fsBtn.textContent = '全屏';
          if (!state.drawerOpen) document.body.style.overflow = '';
          return;
        }
        if (state.cmdOpen) { closeSearchModal(); return; }
        if (state.drawerOpen) { closeDrawer(); return; }
      }

      if (state.cmdOpen) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (state.cmdItems.length) {
            state.cmdSelectedIdx = (state.cmdSelectedIdx + 1) % state.cmdItems.length;
            syncCmdSelection();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (state.cmdItems.length) {
            state.cmdSelectedIdx = (state.cmdSelectedIdx - 1 + state.cmdItems.length) % state.cmdItems.length;
            syncCmdSelection();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          selectCmdItem(state.cmdSelectedIdx);
        }
        return;
      }

      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (state.drawerOpen && !state.drawerHistory.length) {
        if (e.key === 'ArrowLeft') {
          var prevBtn = document.getElementById('drawerPrevBtn');
          if (prevBtn && !prevBtn.disabled) { e.preventDefault(); prevBtn.click(); }
          return;
        }
        if (e.key === 'ArrowRight') {
          var nextBtn = document.getElementById('drawerNextBtn');
          if (nextBtn && !nextBtn.disabled) { e.preventDefault(); nextBtn.click(); }
          return;
        }
      }

      if (e.key === '/') {
        e.preventDefault();
        openSearchModal();
      }
    });

    window.addEventListener('hashchange', renderRoute);
  }

  function bootstrap() {
    initGlobalListeners();
    fetch('./data/index.json')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        state.data = data;
        if (data.site && data.site.repoUrl) {
          var repoEl = document.getElementById('repoLink');
          if (repoEl) repoEl.href = data.site.repoUrl;
        }
        if (footerMetaEl && data.site) {
          footerMetaEl.textContent = '共 ' + data.site.totalPosts + ' 篇 · 构建于 ' + data.site.builtAt;
        }
        renderRoute();
      })
      .catch(function (err) {
        appEl.innerHTML =
          '<div class="empty-state">' +
            '<h3>无法加载知识库索引</h3>' +
            '<p>请通过 HTTP 服务打开（或等待 GitHub Pages 部署完成）。详情：' + esc(err.message) + '</p>' +
          '</div>';
      });
  }

  bootstrap();
})();

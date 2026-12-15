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
    tag: '',
    query: '',
    sort: 'latest',
    view: loadStorage('openhub-view', 'grid'),
    timelineDate: '',
    tagHubQuery: '',
    tagHubSort: 'count',
    tagHubSelected: '',
    cmdOpen: false,
    cmdSelectedIdx: 0,
    cmdItems: [],
    lightboxZoom: 1
  };

  var appEl = document.getElementById('app');
  var footerMetaEl = document.getElementById('footerMeta');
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
     Utilities
     ======================================================================== */
  function loadStorage(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {}
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function catColor(cat) {
    return CATEGORY_COLORS[cat] || 'var(--cat-other)';
  }

  function isMobileBrowser() {
    return /Android|iPhone|iPad|iPod|MicroMessenger|Mobile/i.test(navigator.userAgent || '');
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
    return {
      text: m.short,
      cls: post.subtype === 'github' ? 'is-github' : '',
      icon: m.icon
    };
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

  function matchPost(post, terms) {
    if (!terms.length) return true;
    var haystack = (
      post.title + ' ' +
      post.summary + ' ' +
      post.category + ' ' +
      post.tags.join(' ') + ' ' +
      post.repo + ' ' +
      (post.searchText || '')
    ).toLowerCase();
    return terms.every(function (t) { return haystack.indexOf(t) !== -1; });
  }

  function scorePost(post, terms) {
    var score = 0;
    var titleL = post.title.toLowerCase();
    var sumL = post.summary.toLowerCase();
    var tagsL = post.tags.join(' ').toLowerCase();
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

  /* ========================================================================
     Card & List Row Renderers
     ======================================================================== */
  function renderCardHtml(post) {
    var badge = postBadgeInfo(post);
    var extUrl = post.externalUrl || post.docUrl || '';
    var thumbHtml = post.thumbnail
      ? '<div class="card-thumb-wrap"><img class="card-thumb" src="' + esc(post.thumbnail) + '" alt="' + esc(post.title) + '" loading="lazy" /></div>'
      : '';

    var starHtml = post.stars
      ? '<span class="star-chip" title="GitHub Stars">' + starSvg() + esc(post.stars) + '</span>'
      : '';

    var tagsHtml = post.tags.slice(0, 3).map(function (t) {
      return '<button type="button" class="card-tag" data-filter-tag="' + esc(t) + '">#' + esc(t) + '</button>';
    }).join('');

    var extHtml = extUrl
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接 / 原件" data-stop-card>' + extLinkSvg() + '</a>'
      : '';

    return (
      '<article class="post-card" data-open-post="' + esc(post.id) + '" tabindex="0" role="link">' +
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
          extHtml +
        '</div>' +
      '</article>'
    );
  }

  function renderListRowHtml(post) {
    var badge = postBadgeInfo(post);
    var extUrl = post.externalUrl || post.docUrl || '';
    var starHtml = post.stars
      ? '<span class="star-chip">' + starSvg() + esc(post.stars) + '</span>'
      : '';
    var extHtml = extUrl
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接 / 原件" data-stop-card>' + extLinkSvg() + '</a>'
      : '<span></span>';

    return (
      '<div class="list-row" data-open-post="' + esc(post.id) + '" tabindex="0" role="link">' +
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
        extHtml +
      '</div>'
    );
  }

  function renderCollectionHtml(posts, grouped) {
    if (!posts.length) {
      return (
        '<div class="empty-state">' +
          '<h3>没有找到匹配的归档内容</h3>' +
          '<p>尝试切换行业分类、放宽类型筛选或清除搜索词。</p>' +
          '<button type="button" class="btn-primary" id="resetFiltersBtn">重置全部筛选</button>' +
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
      return order.filter(function (c) { return groups[c] && groups[c].length; }).map(function (c) {
        var list = groups[c];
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
    }

    if (state.view === 'list') {
      return '<div class="posts-list">' + posts.map(renderListRowHtml).join('') + '</div>';
    }
    return '<div class="cards-grid">' + posts.map(renderCardHtml).join('') + '</div>';
  }

  /* ========================================================================
     Home View (#/)
     ======================================================================== */
  function getFilteredPosts() {
    var terms = tokenizeQuery(state.query);
    return state.data.posts.filter(function (p) {
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.subtype !== 'all' && p.subtype !== state.subtype) return false;
      if (state.tag && p.tags.indexOf(state.tag) === -1) return false;
      if (terms.length && !matchPost(p, terms)) return false;
      return true;
    });
  }

  function renderHome() {
    updateNavHighlight('home');
    document.title = 'OpenHub · 个人知识库';
    var site = state.data.site;
    var filtered = getFilteredPosts();
    var githubCount = state.data.subtypes.github || 0;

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

    var hotTagsHtml = state.data.tags.slice(0, 12).map(function (t) {
      var active = state.tag === t.name ? ' active' : '';
      return (
        '<button type="button" class="tag-pill' + active + '" data-hot-tag="' + esc(t.name) + '">' +
          '#' + esc(t.name) + '<span class="tag-cnt">' + t.count + '</span>' +
        '</button>'
      );
    }).join('');

    var hasActiveFilters = state.category !== 'all' || state.subtype !== 'all' || !!state.tag || !!state.query.trim();
    var activeSummaryHtml = hasActiveFilters
      ? '<div class="active-filters-banner">' +
          '<span>当前筛选命中 <strong>' + filtered.length + '</strong> / ' + site.totalPosts + ' 篇' +
            (state.tag ? ' · 标签 <strong>#' + esc(state.tag) + '</strong>' : '') +
            (state.query.trim() ? ' · 关键词 <strong>「' + esc(state.query.trim()) + '」</strong>' : '') +
          '</span>' +
          '<button type="button" class="reset-link" id="clearAllFiltersTop">清除全部筛选</button>' +
        '</div>'
      : '';

    appEl.innerHTML =
      '<section class="hero-strip">' +
        '<div>' +
          '<h1 class="hero-title">知识库总览</h1>' +
          '<p class="hero-subtitle">按行业沉淀的开源项目、文章、原稿笔记与 PDF/Word 文档，随 Git Push 自动更新。</p>' +
        '</div>' +
        '<div class="hero-stats">' +
          '<div class="stat-item"><span class="stat-value">' + site.totalPosts + '</span><span class="stat-label">篇归档</span></div>' +
          '<span class="stat-divider"></span>' +
          '<div class="stat-item"><span class="stat-value">' + githubCount + '</span><span class="stat-label">开源项目</span></div>' +
          '<span class="stat-divider"></span>' +
          '<div class="stat-item"><span class="stat-value">' + site.totalTags + '</span><span class="stat-label">个标签</span></div>' +
          '<span class="stat-divider"></span>' +
          '<a href="#/timeline" class="stat-item" title="查看归档热力图与时间线"><span class="stat-value">' + esc(site.latestDate) + '</span><span class="stat-label">最近更新 →</span></a>' +
        '</div>' +
      '</section>' +

      '<section class="controls-bar">' +
        '<div class="controls-row">' +
          '<div class="category-tabs">' + catTabsHtml + '</div>' +
          '<div class="view-controls">' +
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

        '<div class="controls-row">' +
          '<div class="subtype-bar">' + subtypeHtml + '</div>' +
          '<div class="inline-filter-wrap">' +
            '<svg class="inline-filter-icon" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L13.5 13.5" stroke-linecap="round"/></svg>' +
            '<input type="text" class="inline-filter-input" id="inlineFilterInput" placeholder="快速过滤当前列表..." value="' + esc(state.query) + '" />' +
            (state.query ? '<button type="button" class="inline-filter-clear" id="inlineFilterClear" aria-label="清除">✕</button>' : '') +
          '</div>' +
        '</div>' +

        '<div class="hot-tags-bar">' +
          '<span class="hot-tags-label">高频标签：</span>' +
          hotTagsHtml +
          '<a href="#/tags" class="tag-pill" style="color:var(--accent)">全部 ' + site.totalTags + ' 个 →</a>' +
        '</div>' +
        activeSummaryHtml +
      '</section>' +

      '<section id="postsContainer">' +
        renderCollectionHtml(filtered, state.sort === 'grouped' && state.category === 'all') +
      '</section>';

    bindHomeEvents();
  }

  function bindHomeEvents() {
    appEl.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.category = btn.getAttribute('data-cat');
        renderHome();
      });
    });

    appEl.querySelectorAll('[data-subtype]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.subtype = btn.getAttribute('data-subtype');
        renderHome();
      });
    });

    appEl.querySelectorAll('[data-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sort = btn.getAttribute('data-sort');
        renderHome();
      });
    });

    appEl.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.view = btn.getAttribute('data-view');
        saveStorage('openhub-view', state.view);
        renderHome();
      });
    });

    appEl.querySelectorAll('[data-hot-tag]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = btn.getAttribute('data-hot-tag');
        state.tag = state.tag === t ? '' : t;
        renderHome();
      });
    });

    var inlineInput = document.getElementById('inlineFilterInput');
    if (inlineInput) {
      inlineInput.addEventListener('input', function () {
        state.query = inlineInput.value;
        var filtered = getFilteredPosts();
        var container = document.getElementById('postsContainer');
        if (container) {
          container.innerHTML = renderCollectionHtml(filtered, state.sort === 'grouped' && state.category === 'all');
          bindCardInteractions(container);
        }
      });
    }

    var inlineClear = document.getElementById('inlineFilterClear');
    if (inlineClear) {
      inlineClear.addEventListener('click', function () {
        state.query = '';
        renderHome();
      });
    }

    var resetTop = document.getElementById('clearAllFiltersTop');
    if (resetTop) resetTop.addEventListener('click', resetAllHomeFilters);

    bindCardInteractions(appEl);
  }

  function resetAllHomeFilters() {
    state.category = 'all';
    state.subtype = 'all';
    state.tag = '';
    state.query = '';
    renderHome();
  }

  function bindCardInteractions(root) {
    root.querySelectorAll('[data-stop-card]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
      });
    });

    root.querySelectorAll('[data-filter-tag]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var t = btn.getAttribute('data-filter-tag');
        state.tag = state.tag === t ? '' : t;
        navigate('#/');
      });
    });

    root.querySelectorAll('[data-open-post]').forEach(function (el) {
      el.addEventListener('click', function () {
        navigate('#/post/' + el.getAttribute('data-open-post'));
      });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate('#/post/' + el.getAttribute('data-open-post'));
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
      var leftPx = m.week * 15;
      return '<span class="heatmap-month-label" style="left:' + leftPx + 'px">' + m.label + '</span>';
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
    state.data.posts.forEach(function (p) {
      if (state.timelineDate && p.date !== state.timelineDate) return;
      if (!groupedByDate[p.date]) groupedByDate[p.date] = [];
      groupedByDate[p.date].push(p);
    });
    var sortedDates = Object.keys(groupedByDate).sort().reverse();

    var timelineHtml = sortedDates.map(function (dt) {
      var list = groupedByDate[dt];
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
          '<p class="page-desc">直观追踪知识库的积累节奏；点击热力图中有颜色的日期可筛选当天内容。</p>' +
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
      cell.addEventListener('mouseleave', function () {
        heatmapTooltipEl.hidden = true;
      });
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
     Tags Hub View (#/tags)
     ======================================================================== */
  function renderTagsHub(initialTag) {
    updateNavHighlight('tags');
    document.title = '标签专题 · OpenHub';
    if (typeof initialTag === 'string' && initialTag) {
      state.tagHubSelected = initialTag;
    }

    var q = state.tagHubQuery.trim().toLowerCase();
    var allTags = state.data.tags.slice();
    if (state.tagHubSort === 'alpha') {
      allTags.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-CN'); });
    }
    var visibleTags = q
      ? allTags.filter(function (t) { return t.name.toLowerCase().indexOf(q) !== -1; })
      : allTags;

    var selectedTag = state.tagHubSelected || (visibleTags[0] ? visibleTags[0].name : '');
    var matchingPosts = selectedTag
      ? state.data.posts.filter(function (p) { return p.tags.indexOf(selectedTag) !== -1; })
      : [];

    var cloudHtml = visibleTags.length
      ? visibleTags.map(function (t) {
          var isHot = t.count >= 3 ? ' is-hot' : '';
          var active = t.name === selectedTag ? ' active' : '';
          return (
            '<button type="button" class="tag-cloud-btn' + isHot + active + '" data-hub-tag="' + esc(t.name) + '">' +
              '<span>#' + esc(t.name) + '</span>' +
              '<span class="cnt">' + t.count + '</span>' +
            '</button>'
          );
        }).join('')
      : '<span style="color:var(--text-muted);font-size:13px">没有匹配的标签</span>';

    appEl.innerHTML =
      '<div class="page-head">' +
        '<div>' +
          '<h1 class="page-title">标签专题</h1>' +
          '<p class="page-desc">共聚合 ' + state.data.site.totalTags + ' 个主题标签，跨行业串联关联知识。</p>' +
        '</div>' +
        '<div class="tags-toolbar">' +
          '<input type="text" class="tags-search" id="tagHubSearch" placeholder="筛选标签..." value="' + esc(state.tagHubQuery) + '" />' +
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
              '<span class="group-count">' + matchingPosts.length + ' 篇相关归档</span>' +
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
        reject(new Error('未找到内置 PDF.js 资源（本地预览请先运行含 pdfjs 的构建，或切换到原生模式）'));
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
        '<div class="pdfjs-controls" id="pdfjsControls" hidden>' +
          '<div class="pdfjs-ctrl-group">' +
            '<button type="button" class="pdfjs-ctrl-btn" id="pdfPrevBtn" title="上一页">‹ 上一页</button>' +
            '<span class="pdfjs-page-indicator" id="pdfPageIndicator">1 / 1</span>' +
            '<button type="button" class="pdfjs-ctrl-btn" id="pdfNextBtn" title="下一页">下一页 ›</button>' +
          '</div>' +
          '<div class="pdfjs-ctrl-group">' +
            '<button type="button" class="pdfjs-ctrl-btn" id="pdfZoomOutBtn" title="缩小">−</button>' +
            '<button type="button" class="pdfjs-ctrl-btn pdfjs-zoom-indicator" id="pdfZoomResetBtn" title="重置为适应宽度">100%</button>' +
            '<button type="button" class="pdfjs-ctrl-btn" id="pdfZoomInBtn" title="放大">+</button>' +
          '</div>' +
        '</div>' +
        '<div class="pdfjs-container" id="pdfjsScrollHost">' +
          '<div class="pdfjs-status" id="pdfjsStatus">' +
            '<div id="pdfjsStatusText">正在加载 PDF 引擎与文档...</div>' +
            '<div class="pdfjs-progress-wrap"><div class="pdfjs-progress-bar" id="pdfjsProgressBar"></div></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    var controlsEl = container.querySelector('#pdfjsControls');
    var scrollHost = container.querySelector('#pdfjsScrollHost');
    var statusText = container.querySelector('#pdfjsStatusText');
    var progressBar = container.querySelector('#pdfjsProgressBar');
    var prevBtn = container.querySelector('#pdfPrevBtn');
    var nextBtn = container.querySelector('#pdfNextBtn');
    var pageIndicator = container.querySelector('#pdfPageIndicator');
    var zoomOutBtn = container.querySelector('#pdfZoomOutBtn');
    var zoomResetBtn = container.querySelector('#pdfZoomResetBtn');
    var zoomInBtn = container.querySelector('#pdfZoomInBtn');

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
      var hostW = (scrollHost.clientWidth || 840) - 36;
      var baseW = Math.min(Math.max(hostW, 280), 860);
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

        pageEntries.push({
          num: p,
          wrap: wrap,
          host: host,
          rendering: false,
          renderedVersion: -1
        });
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

      // Immediately render first 2 pages for instant first paint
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
      // Re-render current page and neighbors immediately
      var start = Math.max(0, currentPage - 2);
      var end = Math.min(pageEntries.length - 1, currentPage + 1);
      for (var i = start; i <= end; i++) {
        renderSinglePage(pageEntries[i], renderVersion);
      }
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
     Article Detail View (#/post/<id>) — Primary Original Content First
     ======================================================================== */
  function findRelatedPosts(current) {
    var curTags = {};
    current.tags.forEach(function (t) { curTags[t] = true; });
    return state.data.posts
      .filter(function (p) { return p.id !== current.id; })
      .map(function (p) {
        var score = p.category === current.category ? 1.5 : 0;
        p.tags.forEach(function (t) { if (curTags[t]) score += 3; });
        return { post: p, score: score };
      })
      .filter(function (item) { return item.score > 0; })
      .sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return b.post.date.localeCompare(a.post.date);
      })
      .slice(0, 4)
      .map(function (item) { return item.post; });
  }

  function renderArticle(postId) {
    updateNavHighlight('');
    if (tocObserver) {
      tocObserver.disconnect();
      tocObserver = null;
    }

    var cached = state.postCache[postId];
    if (cached) {
      mountArticle(cached);
      return;
    }

    appEl.innerHTML =
      '<div class="loading-shell"><div class="spinner"></div><span>正在加载归档内容...</span></div>';

    fetch('./data/posts/' + encodeURIComponent(postId) + '.json')
      .then(function (res) {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then(function (post) {
        state.postCache[postId] = post;
        mountArticle(post);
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

  function buildPrimaryStageHtml(post) {
    // 1. Text Note Editorial Card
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
              '<button type="button" class="stage-btn" id="copyRawTextBtn">复制原文</button>' +
            '</div>' +
          '</div>' +
          '<div class="note-stage-body prose">' + (post.originalHtml || '<p>（无正文内容）</p>') + '</div>' +
        '</section>'
      );
    }

    // 2. Image Hero Media Stage
    if (post.subtype === 'image') {
      var imgs = post.images || [];
      var firstImg = imgs[0];
      var mediaHtml = imgs.length
        ? '<section class="media-stage">' +
            '<div class="stage-toolbar">' +
              '<div class="stage-toolbar-left">' +
                subtypeIconSvg('image') +
                '<span>原图展示</span>' +
                '<span class="stage-meta-muted">点击图片可全屏缩放查看</span>' +
              '</div>' +
              (firstImg
                ? '<div class="stage-toolbar-right">' +
                    '<button type="button" class="stage-btn" id="openHeroLightboxBtn">全屏放大</button>' +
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
        ? '<div class="prose" id="articleProse">' + post.originalHtml + '</div>'
        : '';

      return mediaHtml + extraNotes;
    }

    // 3. File Online Document Viewer (PDF / Word .docx / Markdown .md / Text .txt)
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
          extraToolsHtml = '<button type="button" class="stage-btn" id="copyDocRawBtn">复制全文</button>';
        }
        bodyHtml =
          '<div class="docx-paper-wrap"><div class="docx-paper prose">' + post.docPreviewHtml + '</div></div>';
      } else {
        bodyHtml =
          '<div class="office-notice">' +
            '<p>该格式（.' + esc(extUpper) + '）暂不支持直接内嵌渲染，请点击下载或新标签打开查看原件。</p>' +
            '<a class="btn-primary" href="' + esc(post.docUrl) + '" download>下载原件</a>' +
          '</div>';
      }

      var viewerHtml =
        '<section class="doc-viewer" id="docViewer">' +
          '<div class="stage-toolbar">' +
            '<div class="stage-toolbar-left">' +
              '<span class="doc-ext-pill ' + extCls + '">' + esc(extUpper) + '</span>' +
              '<span>' + esc(post.docName || post.title) + '</span>' +
              (metaParts ? '<span class="stage-meta-muted">' + esc(metaParts) + '</span>' : '') +
            '</div>' +
            '<div class="stage-toolbar-right">' +
              modeSwitchHtml +
              extraToolsHtml +
              '<button type="button" class="stage-btn" id="toggleViewerFullscreen">全屏</button>' +
              (ext === 'pdf'
                ? '<a class="stage-btn" href="' + esc(post.docUrl) + '" target="_blank" rel="noopener noreferrer">新标签 ↗</a>'
                : '') +
              '<a class="stage-btn" href="' + esc(post.docUrl) + '" download>下载原件</a>' +
            '</div>' +
          '</div>' +
          '<div class="doc-viewer-body" id="docViewerBody">' + bodyHtml + '</div>' +
        '</section>';

      var fileMetaNotes = post.originalHtml
        ? '<div class="prose" id="articleProse">' + post.originalHtml + '</div>'
        : '';

      return viewerHtml + fileMetaNotes;
    }

    // 4. URL / GitHub / Fallback
    return '<div class="prose" id="articleProse">' + (post.originalHtml || '') + '</div>';
  }

  function mountArticle(post) {
    document.title = post.title + ' · OpenHub';
    var badge = postBadgeInfo(post);
    var hasToc = post.toc && post.toc.length >= 2;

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
    actionsHtml +=
      '<a href="' + esc(post.githubUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary">' +
        '<span>查看 Markdown 源文件</span>' + extLinkSvg() +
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

    var tagsHtml = post.tags.map(function (t) {
      return '<a href="#/tags?tag=' + encodeURIComponent(t) + '" class="tag-pill">#' + esc(t) + '</a>';
    }).join('');

    var related = findRelatedPosts(post);
    var relatedHtml = related.length
      ? '<section class="related-section">' +
          '<h3 class="related-heading">相关归档</h3>' +
          '<div class="related-grid">' + related.map(renderCardHtml).join('') + '</div>' +
        '</section>'
      : '';

    var repoChips = '';
    if (post.repo) repoChips += '<span class="type-badge is-github">' + esc(post.repo) + '</span>';
    if (post.stars) repoChips += '<span class="star-chip">' + starSvg() + esc(post.stars) + '</span>';
    if (post.language) repoChips += '<span class="type-badge">' + esc(post.language) + '</span>';

    var isWideStage = !hasToc && (post.subtype === 'file' || post.subtype === 'image');

    appEl.innerHTML =
      '<div class="article-nav-top">' +
        '<div class="breadcrumb">' +
          '<a href="#/">← 返回知识库</a>' +
          '<span>/</span>' +
          '<a href="#/" id="breadcrumbCat">' + esc(post.category) + '</a>' +
        '</div>' +
      '</div>' +

      '<div class="article-layout' + (hasToc ? '' : ' no-toc') + (isWideStage ? ' wide-stage' : '') + '">' +
        '<article class="article-main">' +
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
            '<div class="article-tags-row">' + tagsHtml + '</div>' +
            relatedHtml +
          '</footer>' +
        '</article>' +
        tocHtml +
      '</div>';

    window.scrollTo({ top: 0, behavior: 'instant' });

    // Bind interactive controls
    var bcCat = document.getElementById('breadcrumbCat');
    if (bcCat) {
      bcCat.addEventListener('click', function (e) {
        e.preventDefault();
        state.category = post.category;
        navigate('#/');
      });
    }

    // Copy raw text button
    var copyRawBtn = document.getElementById('copyRawTextBtn');
    if (copyRawBtn) {
      copyRawBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.rawText || '').then(function () {
          copyRawBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyRawBtn.textContent = '复制原文'; }, 1600);
        });
      });
    }

    // Hero image fullscreen button
    var heroLbBtn = document.getElementById('openHeroLightboxBtn');
    if (heroLbBtn && post.images && post.images[0]) {
      heroLbBtn.addEventListener('click', function () {
        openLightbox(post.images[0].src, post.images[0].alt || post.title);
      });
    }

    // Document viewer fullscreen toggle
    var docViewerEl = document.getElementById('docViewer');
    var fsBtn = document.getElementById('toggleViewerFullscreen');
    if (docViewerEl && fsBtn) {
      fsBtn.addEventListener('click', function () {
        var on = docViewerEl.classList.toggle('is-fullscreen');
        fsBtn.textContent = on ? '退出全屏' : '全屏';
        document.body.style.overflow = on ? 'hidden' : '';
      });
    }

    // Copy attachment raw text (.md / .txt)
    var copyDocBtn = document.getElementById('copyDocRawBtn');
    if (copyDocBtn) {
      copyDocBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(post.docRawText || '').then(function () {
          copyDocBtn.textContent = '已复制 ✓';
          setTimeout(function () { copyDocBtn.textContent = '复制全文'; }, 1600);
        });
      });
    }

    // PDF mode toggle (Same-Origin PDF.js default vs Native iframe)
    var viewerBody = document.getElementById('docViewerBody');
    if (post.subtype === 'file' && post.docExt === 'pdf' && viewerBody) {
      var usePdfjsDefault = !!(state.data && state.data.site && state.data.site.hasPdfjs);
      if (usePdfjsDefault) {
        mountPdfJsViewer(viewerBody, post.docUrl);
      }
      appEl.querySelectorAll('[data-pdf-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-pdf-mode');
          appEl.querySelectorAll('[data-pdf-mode]').forEach(function (b) {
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

    // DOCX mode toggle (High-fidelity HTML vs Office Online)
    if (post.subtype === 'file' && post.docExt === 'docx' && viewerBody) {
      appEl.querySelectorAll('[data-docx-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-docx-mode');
          appEl.querySelectorAll('[data-docx-mode]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          if (mode === 'web') {
            viewerBody.innerHTML =
              '<div class="docx-paper-wrap"><div class="docx-paper">' + post.docxHtml + '</div></div>';
            bindLightboxTriggers(viewerBody);
          } else {
            if (isLocalhost()) {
              viewerBody.innerHTML =
                '<div class="office-notice">' +
                  '<p>微软 Office Online 预览需要公网可访问的 HTTPS 地址，在本地预览环境下无法直接加载；推送到 GitHub Pages 后即可自动启用。</p>' +
                  '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">' +
                    '<button type="button" class="btn-primary" id="backToWebDocx">切回高清网页版</button>' +
                    (post.docPublicUrl
                      ? '<a class="btn-secondary" href="https://view.officeapps.live.com/op/view.aspx?src=' + encodeURIComponent(post.docPublicUrl) + '" target="_blank" rel="noopener noreferrer">打开线上 Office 预览 ↗</a>'
                      : '') +
                  '</div>' +
                '</div>';
              var backBtn = document.getElementById('backToWebDocx');
              if (backBtn) {
                backBtn.addEventListener('click', function () {
                  var webBtn = appEl.querySelector('[data-docx-mode="web"]');
                  if (webBtn) webBtn.click();
                });
              }
            } else {
              var absDocUrl = new URL(post.docUrl, window.location.href).href;
              var embedSrc = 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(absDocUrl);
              viewerBody.innerHTML =
                '<iframe class="office-embed-frame" src="' + esc(embedSrc) + '" title="' + esc(post.title) + '"></iframe>';
            }
          }
        });
      });
    }

    // TOC smooth scroll & spy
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

    // Copy code buttons
    appEl.querySelectorAll('[data-copy-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pre = btn.closest('.code-block').querySelector('pre code');
        if (!pre) return;
        navigator.clipboard.writeText(pre.textContent || '').then(function () {
          btn.textContent = '已复制 ✓';
          setTimeout(function () { btn.textContent = '复制'; }, 1600);
        });
      });
    });

    bindLightboxTriggers(appEl);
    bindCardInteractions(appEl);
  }

  function bindLightboxTriggers(root) {
    root.querySelectorAll('[data-lightbox-img]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.getAttribute('src'), img.getAttribute('alt') || '');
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
    document.body.style.overflow = 'hidden';
    cmdInputEl.focus();
    cmdInputEl.select();
    renderCmdResults();
  }

  function closeSearchModal() {
    state.cmdOpen = false;
    searchModalEl.hidden = true;
    searchModalEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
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
        .slice(0, 20)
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

    var label = terms.length ? '搜索结果' : '最近更新';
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
    navigate('#/post/' + item.post.id);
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
    document.body.style.overflow = '';
  }

  /* ========================================================================
     Router & Bootstrap
     ======================================================================== */
  function renderRoute() {
    if (!state.data) return;
    cleanupPdfViewer();
    document.body.style.overflow = '';
    var route = parseRoute();
    if (route.path === '/' || route.path === '') {
      renderHome();
    } else if (route.path === '/timeline') {
      renderTimeline();
    } else if (route.path === '/tags') {
      var qTag = route.params.get('tag') || '';
      renderTagsHub(qTag);
    } else if (route.path.indexOf('/post/') === 0) {
      var postId = decodeURIComponent(route.path.slice('/post/'.length));
      renderArticle(postId);
    } else {
      renderHome();
    }
  }

  function initGlobalListeners() {
    var isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    var kbdEl = document.getElementById('searchShortcutKbd');
    if (kbdEl && !isMac) kbdEl.textContent = 'Ctrl K';

    document.getElementById('openSearchBtn').addEventListener('click', openSearchModal);

    document.getElementById('themeToggleBtn').addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') || 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      saveStorage('openhub-theme', next);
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
          var fsBtn = document.getElementById('toggleViewerFullscreen');
          if (fsBtn) fsBtn.textContent = '全屏';
          document.body.style.overflow = '';
          return;
        }
        if (state.cmdOpen) { closeSearchModal(); return; }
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
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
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

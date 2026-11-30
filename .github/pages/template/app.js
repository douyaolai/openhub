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
    pdf: { label: 'PDF 文件', short: 'PDF', icon: 'pdf' }
  };

  var state = {
    data: null,
    postCache: {},
    category: 'all',
    subtype: 'all',
    tag: '',
    query: '',
    sort: 'latest', // 'latest' | 'grouped'
    view: loadStorage('openhub-view', 'grid'), // 'grid' | 'list'
    showAllHotTags: false,
    timelineDate: '',
    tagHubQuery: '',
    tagHubSort: 'count', // 'count' | 'alpha'
    tagHubSelected: '',
    cmdOpen: false,
    cmdSelectedIdx: 0,
    cmdItems: []
  };

  var appEl = document.getElementById('app');
  var footerMetaEl = document.getElementById('footerMeta');
  var searchModalEl = document.getElementById('searchModal');
  var cmdInputEl = document.getElementById('cmdInput');
  var cmdClearBtn = document.getElementById('cmdClearBtn');
  var cmdResultsEl = document.getElementById('cmdResults');
  var cmdCountEl = document.getElementById('cmdCount');
  var lightboxModalEl = document.getElementById('lightboxModal');
  var lightboxImgEl = document.getElementById('lightboxImg');
  var lightboxCaptionEl = document.getElementById('lightboxCaption');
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
    if (kind === 'pdf') {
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
    var meta = SUBTYPE_META[post.subtype] || SUBTYPE_META.text;
    var extUrl = post.externalUrl || post.pdfUrl || '';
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
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接" data-stop-card>' + extLinkSvg() + '</a>'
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
            '<span class="type-badge' + (post.subtype === 'github' ? ' is-github' : '') + '">' +
              subtypeIconSvg(meta.icon) + esc(meta.short) +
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
    var meta = SUBTYPE_META[post.subtype] || SUBTYPE_META.text;
    var extUrl = post.externalUrl || post.pdfUrl || '';
    var starHtml = post.stars
      ? '<span class="star-chip">' + starSvg() + esc(post.stars) + '</span>'
      : '';
    var extHtml = extUrl
      ? '<a class="ext-icon-link" href="' + esc(extUrl) + '" target="_blank" rel="noopener noreferrer" title="直达源链接" data-stop-card>' + extLinkSvg() + '</a>'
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
          '<span class="type-badge">' + subtypeIconSvg(meta.icon) + esc(meta.short) + '</span>' +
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

    // Category tabs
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

    // Subtype chips
    var subtypes = ['all', 'github', 'web', 'text', 'image', 'pdf'];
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

    // Hot tags
    var hotLimit = state.showAllHotTags ? 28 : 12;
    var hotTagsHtml = state.data.tags.slice(0, hotLimit).map(function (t) {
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
          '<p class="hero-subtitle">按行业沉淀的开源项目、文章、观点与附件笔记，随 Git Push 自动更新。</p>' +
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

    // Build 52-week (1 year) heatmap ending on Saturday of latestDate's week
    var anchorStr = state.data.site.latestDate || fmtDateISO(new Date());
    var anchorDate = new Date(anchorStr + 'T00:00:00');
    // Move to end of week (Saturday = 6)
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

    // Category distribution bar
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

    // Group posts by date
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

    // Bind heatmap hover & click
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
     Article Detail View (#/post/<id>)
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
      '<div class="loading-shell"><div class="spinner"></div><span>正在加载归档正文...</span></div>';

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

  function mountArticle(post) {
    document.title = post.title + ' · OpenHub';
    var meta = SUBTYPE_META[post.subtype] || SUBTYPE_META.text;
    var hasToc = post.toc && post.toc.length > 0;

    // Action buttons
    var actionsHtml = '';
    if (post.externalUrl) {
      var ctaLabel = post.subtype === 'github' ? '访问 GitHub 仓库' : '打开原链接';
      actionsHtml +=
        '<a href="' + esc(post.externalUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-primary">' +
          subtypeIconSvg(meta.icon) + '<span>' + ctaLabel + '</span>' + extLinkSvg() +
        '</a>';
    }
    if (post.pdfUrl) {
      actionsHtml +=
        '<a href="' + esc(post.pdfUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-primary">' +
          subtypeIconSvg('pdf') + '<span>在线预览 PDF</span>' + extLinkSvg() +
        '</a>' +
        '<a href="' + esc(post.pdfUrl) + '" download class="btn-secondary">下载原件</a>';
    }
    actionsHtml +=
      '<a href="' + esc(post.githubUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary">' +
        '<span>查看 Markdown 源文件</span>' + extLinkSvg() +
      '</a>';

    // PDF Banner
    var pdfBannerHtml = post.pdfUrl
      ? '<div class="pdf-banner">' +
          '<div class="pdf-banner-info">' +
            '<span class="pdf-icon-box">PDF</span>' +
            '<div>' +
              '<div style="font-weight:600;font-size:13.5px">' + esc(post.title) + '.pdf</div>' +
              '<div style="font-size:12px;color:var(--text-muted)">' + esc(post.pdfMeta || '本地归档 PDF 原件') + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px">' +
            '<a href="' + esc(post.pdfUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary">新标签打开 ↗</a>' +
            '<a href="' + esc(post.pdfUrl) + '" download class="btn-secondary">下载</a>' +
          '</div>' +
        '</div>'
      : '';

    // Summary Callout
    var summaryHtml = post.summary
      ? '<div class="summary-callout">' +
          '<div class="summary-callout-label">一句话摘要</div>' +
          '<p class="summary-callout-text">' + esc(post.summary) + '</p>' +
        '</div>'
      : '';

    // TOC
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

    // Tags
    var tagsHtml = post.tags.map(function (t) {
      return '<a href="#/tags?tag=' + encodeURIComponent(t) + '" class="tag-pill">#' + esc(t) + '</a>';
    }).join('');

    // Related posts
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

    appEl.innerHTML =
      '<div class="article-nav-top">' +
        '<div class="breadcrumb">' +
          '<a href="#/">← 返回知识库</a>' +
          '<span>/</span>' +
          '<a href="#/" id="breadcrumbCat">' + esc(post.category) + '</a>' +
        '</div>' +
      '</div>' +

      '<div class="article-layout' + (hasToc ? '' : ' no-toc') + '">' +
        '<article class="article-main">' +
          '<header class="article-header">' +
            '<div class="article-meta-row">' +
              '<span class="card-cat-badge"><span class="cat-dot" style="--cat-color:' + catColor(post.category) + '"></span>' + esc(post.category) + '</span>' +
              '<span class="type-badge">' + subtypeIconSvg(meta.icon) + esc(meta.label) + '</span>' +
              repoChips +
              '<span class="card-date">' + esc(post.date) + '</span>' +
              '<span class="card-date">约 ' + post.readMinutes + ' 分钟阅读</span>' +
            '</div>' +
            '<h1 class="article-title">' + esc(post.title) + '</h1>' +
            '<div class="article-actions">' + actionsHtml + '</div>' +
          '</header>' +

          summaryHtml +
          pdfBannerHtml +
          '<div class="prose" id="articleProse">' + post.html + '</div>' +

          '<footer class="article-footer">' +
            '<div class="article-tags-row">' + tagsHtml + '</div>' +
            relatedHtml +
          '</footer>' +
        '</article>' +
        tocHtml +
      '</div>';

    window.scrollTo({ top: 0, behavior: 'instant' });

    // Breadcrumb category filter shortcut
    var bcCat = document.getElementById('breadcrumbCat');
    if (bcCat) {
      bcCat.addEventListener('click', function (e) {
        e.preventDefault();
        state.category = post.category;
        navigate('#/');
      });
    }

    // Smooth TOC anchor click (without breaking hash route)
    appEl.querySelectorAll('[data-toc-id]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        var target = document.getElementById(link.getAttribute('data-toc-id'));
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    // TOC scroll-spy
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

    // Lightbox for images
    appEl.querySelectorAll('[data-lightbox-img]').forEach(function (img) {
      img.addEventListener('click', function () {
        openLightbox(img.getAttribute('src'), img.getAttribute('alt') || '');
      });
    });

    bindCardInteractions(appEl);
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
        var idx = Number(btn.getAttribute('data-cmd-idx'));
        selectCmdItem(idx);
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
     Lightbox
     ======================================================================== */
  function openLightbox(src, caption) {
    lightboxImgEl.src = src;
    lightboxImgEl.alt = caption;
    lightboxCaptionEl.textContent = caption;
    lightboxModalEl.hidden = false;
    lightboxModalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    lightboxModalEl.hidden = true;
    lightboxModalEl.setAttribute('aria-hidden', 'true');
    lightboxImgEl.src = '';
    document.body.style.overflow = '';
  }

  /* ========================================================================
     Router & Bootstrap
     ======================================================================== */
  function renderRoute() {
    if (!state.data) return;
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
    // Platform-appropriate shortcut hint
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
    lightboxModalEl.addEventListener('click', function (e) {
      if (e.target === lightboxModalEl) closeLightbox();
    });

    document.addEventListener('keydown', function (e) {
      // Open search: Cmd+K / Ctrl+K or '/' outside inputs
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (state.cmdOpen) closeSearchModal();
        else openSearchModal();
        return;
      }

      if (e.key === 'Escape') {
        if (!lightboxModalEl.hidden) { closeLightbox(); return; }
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

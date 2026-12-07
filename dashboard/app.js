(function () {
  "use strict";

  var DATA = window.RADAR || {};
  var board = document.getElementById("board");
  if (!board) {
    return;
  }

  var rows = DATA.rows || [];
  var live = DATA.live || [];
  var refs = DATA.category_refs || {};
  var categoryRefs = refs.byCategory || {};
  var floor = Number(DATA.floor_usd) || 50000000;
  var state = {
    q: "",
    category: "",
    scope: "",
    p: "",
    tab: "pre",
    sort: "implied",
    direction: -1,
    limit: 60
  };
  var selectedSlug = "";
  var categories = [];
  var categorySeen = {};
  var watchCount = 0;
  var dialogNative;
  var searchInput;
  var categorySelect;
  var scopeSelect;
  var preTab;
  var liveTab;
  var count;
  var results;
  var modelPanel;
  var dialog;
  var dialogBody;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function add(parent, tag, className, text) {
    var node = el(tag, className, text);
    parent.appendChild(node);
    return node;
  }

  function clear(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function button(text, className, handler) {
    var node = el("button", className || "button", text);
    node.type = "button";
    if (handler) {
      node.addEventListener("click", handler);
    }
    return node;
  }

  function validNumber(value) {
    return value !== null && value !== undefined &&
      value !== "" && isFinite(Number(value));
  }

  function money(value) {
    var n;
    var absolute;
    var suffix;
    var divisor;
    if (!validNumber(value)) {
      return "n/a";
    }
    n = Number(value);
    absolute = Math.abs(n);
    suffix = "";
    divisor = 1;
    if (absolute >= 1000000000) {
      suffix = "B";
      divisor = 1000000000;
    } else if (absolute >= 1000000) {
      suffix = "M";
      divisor = 1000000;
    } else if (absolute >= 1000) {
      suffix = "K";
      divisor = 1000;
    }
    return (n < 0 ? "-$" : "$") +
      (absolute / divisor).toFixed(suffix ? 1 : 0) + suffix;
  }

  function fullMoney(value) {
    if (!validNumber(value)) {
      return "n/a";
    }
    return "$" + Math.round(Number(value)).toLocaleString("en-US");
  }

  function fixed(value) {
    return validNumber(value) ? Number(value).toFixed(2) : "n/a";
  }

  function growth(value) {
    if (!validNumber(value)) {
      return "n/a";
    }
    return (Number(value) > 0 ? "+" : "") + Number(value).toFixed(1) + "%";
  }

  function growthClass(value) {
    if (!validNumber(value)) {
      return "num";
    }
    return "num" + (Number(value) > 0 ? " pos" :
      Number(value) < 0 ? " neg" : "");
  }

  function age(value) {
    var days;
    if (!validNumber(value) || Number(value) < 0) {
      return "unknown";
    }
    days = Number(value);
    return days >= 365 ? (days / 365).toFixed(1) + "y" :
      Math.round(days) + "d";
  }

  function chainsOf(row) {
    return row.chains || [];
  }

  function isWatch(row) {
    return Number(row.tvl_usd) >= floor;
  }

  function impliedOf(row) {
    return Math.max(1, Math.round(
      row.tvl_usd *
      row.category_multiple *
      row.growth_multiplier *
      row.maturity_multiplier *
      row.chain_multiplier
    ));
  }

  function findRow(slug) {
    var i;
    for (i = 0; i < rows.length; i += 1) {
      if (rows[i].slug === slug) {
        return rows[i];
      }
    }
    return null;
  }

  function decode(value) {
    try {
      return decodeURIComponent(value.replace(/\+/g, " "));
    } catch (error) {
      return value;
    }
  }

  function readHash() {
    var parts = window.location.hash.replace(/^#/, "").split("&");
    var values = {};
    var i;
    var index;
    var key;
    for (i = 0; i < parts.length; i += 1) {
      index = parts[i].indexOf("=");
      if (index >= 0) {
        key = decode(parts[i].slice(0, index));
        if (key === "q" || key === "category" ||
            key === "scope" || key === "p") {
          values[key] = decode(parts[i].slice(index + 1));
        }
      }
    }
    state.q = values.q || "";
    state.category = values.category || "";
    state.scope = values.scope === "watchlist" || values.scope === "early" ?
      values.scope : "";
    state.p = values.p || "";
    state.limit = 60;
  }

  function writeHash() {
    var hash = "#q=" + encodeURIComponent(state.q) +
      "&category=" + encodeURIComponent(state.category) +
      "&scope=" + encodeURIComponent(state.scope) +
      "&p=" + encodeURIComponent(state.p);
    if (window.location.hash === hash) {
      return;
    }
    try {
      window.history.replaceState(null, "", hash);
    } catch (error) {
      window.location.hash = hash;
    }
  }

  function syncControls() {
    searchInput.value = state.q;
    categorySelect.value = state.category;
    scopeSelect.value = state.scope;
    preTab.setAttribute("aria-selected", String(state.tab === "pre"));
    liveTab.setAttribute("aria-selected", String(state.tab === "live"));
    preTab.className = "button" + (state.tab === "pre" ? " primary" : "");
    liveTab.className = "button" + (state.tab === "live" ? " primary" : "");
    modelPanel.hidden = state.tab !== "pre";
  }

  function applyFilters() {
    state.q = searchInput.value;
    state.category = categorySelect.value;
    state.scope = scopeSelect.value;
    state.limit = 60;
    writeHash();
    render();
  }

  function clearFilters() {
    state.q = "";
    state.category = "";
    state.scope = "";
    state.limit = 60;
    syncControls();
    writeHash();
    render();
    searchInput.focus();
  }

  function matches(row) {
    var haystack;
    var query = state.q.toLowerCase().replace(/^\s+|\s+$/g, "");
    if (state.category && row.category !== state.category) {
      return false;
    }
    if (state.tab === "pre") {
      if (state.scope === "watchlist" && !isWatch(row)) {
        return false;
      }
      if (state.scope === "early" && isWatch(row)) {
        return false;
      }
    }
    haystack = [
      row.name || "",
      row.slug || "",
      row.category || "",
      chainsOf(row).join(" ")
    ].join(" ").toLowerCase();
    return !query || haystack.indexOf(query) !== -1;
  }

  function sortValue(row) {
    if (state.sort === "name") {
      return String(row.name || row.slug || "").toLowerCase();
    }
    if (state.sort === "tvl") {
      return row.tvl_usd;
    }
    if (state.sort === "growth") {
      return row.change_7d;
    }
    if (state.sort === "age") {
      return validNumber(row.age_days) && Number(row.age_days) >= 0 ?
        row.age_days : null;
    }
    return row.implied_value_usd;
  }

  function compare(a, b) {
    var av = sortValue(a);
    var bv = sortValue(b);
    var result;
    if (state.sort !== "name") {
      if (!validNumber(av) && !validNumber(bv)) {
        return String(a.name || "").localeCompare(String(b.name || ""));
      }
      if (!validNumber(av)) {
        return 1;
      }
      if (!validNumber(bv)) {
        return -1;
      }
      av = Number(av);
      bv = Number(bv);
    }
    result = av < bv ? -1 : av > bv ? 1 : 0;
    return result ? result * state.direction :
      String(a.name || "").localeCompare(String(b.name || ""));
  }

  function sortHeader(tr, label, key, numeric) {
    var th = add(tr, "th", numeric ? "num" : "");
    var active = state.sort === key;
    var control = button(label, "button", function () {
      if (state.sort === key) {
        state.direction *= -1;
      } else {
        state.sort = key;
        state.direction = key === "name" ? 1 : -1;
      }
      render();
    });
    th.scope = "col";
    th.setAttribute("aria-sort", active ?
      (state.direction === 1 ? "ascending" : "descending") : "none");
    control.title = "Sort by " + label;
    th.appendChild(control);
  }

  function plainHeader(tr, label, className) {
    var th = add(tr, "th", className || "", label);
    th.scope = "col";
  }

  function protocolCell(tr, row) {
    var td = add(tr, "td", "");
    var chains = chainsOf(row).slice(0, 2);
    add(td, "span", "name", row.name || row.slug);
    add(td, "div", "sub", (row.category || "Uncategorized") +
      (chains.length ? " · " + chains.join(", ") : ""));
    return td;
  }

  function rankBadge(parent, row) {
    return add(parent, "span",
      "status rank" + (Number(row.rank) <= 3 ? " gold" : ""),
      "#" + row.rank);
  }

  function emptyState() {
    var box = add(results, "div", "empty");
    add(box, "h2", "", "No protocols match these filters");
    add(box, "p", "sub", "Try a different search, category, or scope.");
    box.appendChild(button("Clear filters", "button primary", clearFilters));
  }

  function renderPre(filtered) {
    var visible = filtered.slice(0, state.limit);
    var maxValue = 1;
    var wrap;
    var table;
    var head;
    var body;
    var i;

    count.textContent = filtered.length + " matching pre-token " +
      (filtered.length === 1 ? "protocol" : "protocols") +
      " · showing " + visible.length;
    if (!filtered.length) {
      emptyState();
      return;
    }

    for (i = 0; i < visible.length; i += 1) {
      maxValue = Math.max(maxValue, Number(visible[i].implied_value_usd) || 0);
    }

    wrap = add(results, "div", "table-wrap");
    table = add(wrap, "table", "");
    add(table, "caption", "sub", "Pre-token protocols ranked by implied launch value");
    head = add(add(table, "thead", ""), "tr", "");
    sortHeader(head, "Rank", "implied", true);
    sortHeader(head, "Protocol", "name", false);
    sortHeader(head, "TVL", "tvl", true);
    sortHeader(head, "7d growth", "growth", true);
    sortHeader(head, "Age", "age", true);
    sortHeader(head, "Implied value", "implied", true);
    plainHeader(head, "Why", "why");
    plainHeader(head, "Status");
    body = add(table, "tbody", "");

    visible.forEach(function (row) {
      var tr = add(body, "tr", "");
      var td;
      var bar;
      var fill;
      var value = Number(row.implied_value_usd) || 0;

      tr.tabIndex = 0;
      tr.setAttribute("aria-label", "Open details for " + (row.name || row.slug));
      tr.setAttribute("aria-haspopup", "dialog");
      tr.addEventListener("click", function () {
        openDetail(row.slug);
      });
      tr.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " " ||
            event.keyCode === 13 || event.keyCode === 32) {
          event.preventDefault();
          openDetail(row.slug);
        }
      });

      td = add(tr, "td", "num");
      rankBadge(td, row);
      protocolCell(tr, row);
      td = add(tr, "td", "num", money(row.tvl_usd));
      td.title = fullMoney(row.tvl_usd);
      add(tr, "td", growthClass(row.change_7d), growth(row.change_7d));
      add(tr, "td", "num", age(row.age_days));
      td = add(tr, "td", "num implied");
      add(td, "span", "", money(row.implied_value_usd));
      td.title = fullMoney(row.implied_value_usd);
      bar = add(td, "div", "bar");
      bar.setAttribute("aria-hidden", "true");
      bar.style.display = "block";
      bar.style.height = "4px";
      bar.style.backgroundColor = "rgba(127,127,127,0.2)";
      fill = add(bar, "span", "bar-fill");
      fill.style.display = "block";
      fill.style.height = "100%";
      fill.style.width = Math.max(0, Math.min(100, value / maxValue * 100)) + "%";
      fill.style.backgroundColor = "currentColor";
      add(tr, "td", "why", "TVL x " + fixed(row.category_multiple) +
        " x " + fixed(row.growth_multiplier) +
        " x " + fixed(row.maturity_multiplier) +
        " x " + fixed(row.chain_multiplier));
      td = add(tr, "td", "");
      add(td, "span", "status " + (isWatch(row) ? "watch" : "early"),
        isWatch(row) ? "Watchlist" : "Early");
    });

    if (visible.length < filtered.length) {
      results.appendChild(button(
        "Show more (" + Math.min(60, filtered.length - visible.length) + ")",
        "button show-more",
        function () {
          state.limit += 60;
          render();
        }
      ));
    }
  }

  function renderLive(filtered) {
    var wrap;
    var table;
    var head;
    var body;

    count.textContent = filtered.length + " matching live " +
      (filtered.length === 1 ? "protocol" : "protocols") +
      " · scope applies to Pre-token";
    if (!filtered.length) {
      emptyState();
      return;
    }

    wrap = add(results, "div", "table-wrap");
    table = add(wrap, "table", "");
    add(table, "caption", "sub",
      "Tokens in this set already trade. Market cap is a snapshot fact, not a model.");
    head = add(add(table, "thead", ""), "tr", "");
    plainHeader(head, "Status");
    plainHeader(head, "Protocol");
    plainHeader(head, "TVL", "num");
    plainHeader(head, "7d", "num");
    plainHeader(head, "Market cap", "num");
    plainHeader(head, "Token");
    body = add(table, "tbody", "");

    filtered.forEach(function (row) {
      var tr = add(body, "tr", "");
      var td = add(tr, "td", "");
      add(td, "span", "status", "live");
      protocolCell(tr, row);
      td = add(tr, "td", "num", money(row.tvl_usd));
      td.title = fullMoney(row.tvl_usd);
      add(tr, "td", growthClass(row.change_7d), growth(row.change_7d));
      td = add(tr, "td", "num", money(row.mcap_usd));
      td.title = fullMoney(row.mcap_usd);
      add(tr, "td", "sub", "already trades");
    });
  }

  function render() {
    var source = state.tab === "pre" ? rows : live;
    var filtered = source.filter(matches);
    syncControls();
    clear(results);
    if (state.tab === "pre") {
      filtered.sort(compare);
      renderPre(filtered);
    } else {
      renderLive(filtered);
    }
  }

  function equationItem(grid, label, value, note) {
    var item = add(grid, "div", "fact");
    add(item, "dt", "sub", label);
    add(item, "dd", "num", value);
    if (note) {
      add(item, "dd", "sub", note);
    }
  }

  function closeDetail() {
    state.p = "";
    writeHash();
    if (dialogNative && dialog.open) {
      dialog.close();
    } else if (!dialogNative) {
      dialog.hidden = true;
      dialog.removeAttribute("open");
    }
    restoreFocus();
  }

  function restoreFocus() {
    var items = results.querySelectorAll("tbody tr");
    var i;
    var row = findRow(selectedSlug);
    if (!row) {
      return;
    }
    for (i = 0; i < items.length; i += 1) {
      if (items[i].getAttribute("aria-label") ===
          "Open details for " + (row.name || row.slug)) {
        items[i].focus();
        break;
      }
    }
  }

  function openDetail(slug) {
    var row = findRow(slug);
    var head;
    var titleBox;
    var close;
    var facts;
    var section;
    var grid;
    var reference;
    var sampleCount;
    var sampleNote;
    var computed;
    var list;

    if (!row) {
      state.p = "";
      writeHash();
      if ((dialogNative && dialog.open) || (!dialogNative && !dialog.hidden)) {
        closeDetail();
      }
      return;
    }

    selectedSlug = slug;
    state.p = slug;
    writeHash();
    clear(dialogBody);

    head = add(dialogBody, "div", "detail-head");
    titleBox = add(head, "div", "");
    rankBadge(titleBox, row);
    add(titleBox, "h2", "name", row.name || row.slug).id = "radar-detail-title";
    add(titleBox, "p", "sub", (row.category || "Uncategorized") +
      (chainsOf(row).length ? " · " + chainsOf(row).join(", ") : ""));
    close = button("Close", "button close", closeDetail);
    close.setAttribute("aria-label", "Close protocol details");
    head.appendChild(close);

    facts = add(dialogBody, "dl", "facts");
    equationItem(facts, "TVL", fullMoney(row.tvl_usd));
    equationItem(facts, "7d growth", growth(row.change_7d));
    equationItem(facts, "Age", age(row.age_days));
    equationItem(facts, "Implied value", fullMoney(row.implied_value_usd));

    section = add(dialogBody, "section", "detail-section");
    add(section, "h3", "", "Implied value equation");
    add(section, "p", "formula",
      "TVL x category multiple x growth x maturity x chains");
    grid = add(section, "dl", "equation");

    reference = categoryRefs[row.category];
    sampleCount = reference && validNumber(reference.n) ? Number(reference.n) : 0;
    sampleNote = sampleCount >= 3 ?
      sampleCount + " category samples" :
      "global median (" + sampleCount + " category samples; fewer than 3)";
    computed = impliedOf(row);

    equationItem(grid, "TVL", fullMoney(row.tvl_usd));
    equationItem(grid, "Category multiple", fixed(row.category_multiple) + "x",
      sampleNote);
    equationItem(grid, "Growth multiplier", fixed(row.growth_multiplier) + "x");
    equationItem(grid, "Maturity multiplier", fixed(row.maturity_multiplier) + "x");
    equationItem(grid, "Chain multiplier", fixed(row.chain_multiplier) + "x");
    equationItem(grid, "Recomputed implied value", fullMoney(computed),
      "Rounded to whole dollars, with a minimum of $1.");

    add(section, "p", "sub", computed === Number(row.implied_value_usd) ?
      "The recomputed implied value matches board.json." :
      "The recomputed implied value differs from board.json, which records " +
        fullMoney(row.implied_value_usd) + ".");

    section = add(dialogBody, "section", "detail-section");
    add(section, "h3", "", "Farm plan");
    list = add(section, "ol", "steps");
    (row.farm_steps || []).forEach(function (step) {
      var text = String(step);
      var index = text.indexOf(" Cost: ");
      var li = add(list, "li", "");
      add(li, "strong", "", index >= 0 ? text.slice(0, index) : text);
      if (index >= 0) {
        add(li, "span", "cost sub", " Cost: " + text.slice(index + 7));
      }
    });
    if (!(row.farm_steps || []).length) {
      add(section, "p", "sub", "No farm steps recorded in this snapshot.");
    }

    add(dialogBody, "p", "sub",
      "Records no token in the snapshot; this is an estimate, not a price, " +
      "and activity does not guarantee rewards.");

    if (dialogNative) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.hidden = false;
      dialog.setAttribute("open", "");
    }
    close.focus();
  }

  function buildModel(parent) {
    var panel = add(parent, "section", "panel model");
    var globalMedian = validNumber(refs.global) ?
      Number(refs.global).toFixed(4) : "0.2138";
    add(panel, "h2", "", "How implied value is computed");
    add(panel, "p", "formula",
      "implied = TVL x category multiple x growth x maturity x chains");
    add(panel, "p", "",
      "TVL is the protocol's total value locked in the snapshot.");
    add(panel, "p", "",
      "The category multiple is the median market-cap/TVL of token-bearing " +
      "protocols in the same category, with ratios winsorised at 2x and shrunk " +
      "toward the global median " + globalMedian +
      "; categories with fewer than 3 samples use the global median.");
    add(panel, "p", "",
      "Growth is the 7-day TVL change damped with a log scale and clamped " +
      "to -60..+120% before becoming a multiplier.");
    add(panel, "p", "",
      "Maturity rewards longer operation with no token, starting at 0.70 " +
      "and rising toward 1.15.");
    add(panel, "p", "",
      "Chains adds 0.04 per extra chain, up to 5 extra chains.");
    add(panel, "p", "sub",
      "No protocol name is special-cased. Implied value is a model, not a promise.");
    return panel;
  }

  function field(parent, labelText, id) {
    var container = add(parent, "div", "field");
    var label = add(container, "label", "", labelText);
    label.htmlFor = id;
    return container;
  }

  function option(select, value, text) {
    var node = add(select, "option", "", text);
    node.value = value;
  }

  function fact(parent, label, value) {
    var box = add(parent, "div", "fact");
    add(box, "dt", "sub", label);
    add(box, "dd", "num", value);
  }

  function setTab(tab) {
    state.tab = tab;
    state.limit = 60;
    render();
  }

  function build() {
    var shell;
    var top;
    var brand;
    var meta;
    var lede;
    var facts;
    var controls;
    var container;
    var tabs;
    var panel;
    var watchTotal = DATA.watchlist_size !== undefined ?
      DATA.watchlist_size : watchCount;
    var boardTotal = DATA.board_size !== undefined ? DATA.board_size : rows.length;
    var earlyTotal = DATA.early_size !== undefined ?
      DATA.early_size : rows.length - watchCount;
    var liveTotal = DATA.live_size !== undefined ? DATA.live_size : live.length;

    clear(board);
    shell = add(board, "div", "shell");
    top = add(shell, "header", "top");
    brand = add(top, "div", "brand");
    add(brand, "span", "mark", "TR").setAttribute("aria-hidden", "true");
    add(brand, "span", "brand-name", "Token Radar");
    meta = add(top, "div", "top-meta");
    add(meta, "span", "", "Snapshot " + (DATA.as_of || "2026-11-14"));
    add(meta, "span", "", "DefiLlama protocol index");
    add(meta, "span", "", (DATA.model_version || "radar-2") + " model");

    lede = add(shell, "section", "lede");
    add(lede, "h1", "", boardTotal +
      " pre-token protocols, ranked by what a launch would be worth");
    add(lede, "p", "",
      "The watchlist is the floor: " + watchTotal + " protocols at or above " +
      money(floor).replace(".0M", "M") + " TVL recording no token. " +
      "Early radar adds " + earlyTotal + " protocols below that floor. " +
      "Implied value is a model, not a promise. A token that already trades " +
      "is set aside in Live.");

    facts = add(shell, "dl", "facts");
    fact(facts, "Watchlist covered", watchCount + "/" + watchTotal);
    fact(facts, "Board rows", boardTotal);
    fact(facts, "Early rows", earlyTotal);
    fact(facts, "Live set aside", liveTotal);

    controls = add(shell, "section", "controls");
    controls.setAttribute("aria-label", "Protocol filters");
    container = field(controls, "Search protocols", "radar-search");
    searchInput = add(container, "input", "");
    searchInput.id = "radar-search";
    searchInput.type = "search";
    searchInput.placeholder = "Name, slug, category, or chain";
    searchInput.autocomplete = "off";
    searchInput.addEventListener("input", applyFilters);

    container = field(controls, "Category", "radar-category");
    categorySelect = add(container, "select", "");
    categorySelect.id = "radar-category";
    option(categorySelect, "", "All categories");
    categories.sort(function (a, b) {
      return a.localeCompare(b);
    }).forEach(function (category) {
      option(categorySelect, category, category);
    });
    categorySelect.addEventListener("change", applyFilters);

    container = field(controls, "Scope", "radar-scope");
    scopeSelect = add(container, "select", "");
    scopeSelect.id = "radar-scope";
    option(scopeSelect, "", "All rows");
    option(scopeSelect, "watchlist", "Watchlist only");
    option(scopeSelect, "early", "Early radar only");
    scopeSelect.addEventListener("change", applyFilters);

    tabs = add(controls, "div", "tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Token status");
    preTab = button("Pre-token", "button primary", function () {
      setTab("pre");
    });
    liveTab = button("Live token", "button", function () {
      setTab("live");
    });
    preTab.id = "radar-pre-tab";
    liveTab.id = "radar-live-tab";
    preTab.setAttribute("role", "tab");
    liveTab.setAttribute("role", "tab");
    preTab.setAttribute("aria-controls", "radar-results");
    liveTab.setAttribute("aria-controls", "radar-results");
    tabs.appendChild(preTab);
    tabs.appendChild(liveTab);
    tabs.addEventListener("keydown", function (event) {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight" ||
          event.keyCode === 37 || event.keyCode === 39) {
        event.preventDefault();
        setTab(state.tab === "pre" ? "live" : "pre");
        (state.tab === "pre" ? preTab : liveTab).focus();
      }
    });

    count = add(controls, "p", "count");
    count.setAttribute("role", "status");
    count.setAttribute("aria-live", "polite");
    panel = add(shell, "section", "panel");
    results = add(panel, "div", "");
    results.id = "radar-results";
    modelPanel = buildModel(shell);

    dialog = add(shell, "dialog", "detail");
    dialog.setAttribute("aria-labelledby", "radar-detail-title");
    dialogBody = add(dialog, "div", "");
    dialogNative = typeof dialog.showModal === "function";
    if (!dialogNative) {
      dialog.hidden = true;
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
    }

    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeDetail();
    });
    dialog.addEventListener("close", function () {
      if (!dialog.open) {
        state.p = "";
        writeHash();
        restoreFocus();
      }
    });

    document.addEventListener("keydown", function (event) {
      var opened = dialogNative ? dialog.open : !dialog.hidden;
      var focusable;
      var first;
      var last;
      if (!opened) {
        return;
      }
      if (event.key === "Escape" || event.keyCode === 27) {
        event.preventDefault();
        closeDetail();
      } else if (!dialogNative &&
          (event.key === "Tab" || event.keyCode === 9)) {
        focusable = dialog.querySelectorAll(
          "button, input, select, textarea, [tabindex='0']"
        );
        first = focusable[0];
        last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
  }

  rows.concat(live).forEach(function (row) {
    var category = row.category;
    var key = "$" + category;
    if (category && !Object.prototype.hasOwnProperty.call(categorySeen, key)) {
      categorySeen[key] = true;
      categories.push(category);
    }
  });
  rows.forEach(function (row) {
    if (isWatch(row)) {
      watchCount += 1;
    }
  });

  readHash();
  build();
  render();
  if (state.p) {
    openDetail(state.p);
  }

  window.addEventListener("hashchange", function () {
    readHash();
    render();
    if (state.p) {
      openDetail(state.p);
    } else if ((dialogNative && dialog.open) ||
        (!dialogNative && !dialog.hidden)) {
      closeDetail();
    }
  });
}());

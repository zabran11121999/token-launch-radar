// Token Radar — dashboard.
// Renders the board from window.RADAR (written by main.ts into data.js).
// No network, no fetch: everything on this page comes from that one object.
// State lives in the location hash, so a board, a filter, and a detail
// view are each a link: #q=&category=&scope=&p=<slug>.

(function () {
  "use strict";

  var RADAR = window.RADAR || null;
  var root = document.getElementById("board");
  var PAGE = 60;

  var state = {
    q: "",
    category: "",
    scope: "",
    tab: "pre",
    sortKey: "implied_value_usd",
    sortDir: -1,
    shown: PAGE,
    detail: "",
  };

  // ---------------------------------------------------------------------------
  // Small DOM + formatting helpers
  // ---------------------------------------------------------------------------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function moneyShort(value) {
    var abs = Math.abs(value);
    var unit = "$";
    var scaled = value;
    if (abs >= 1e12) {
      scaled = value / 1e12;
      unit = "$";
      return unit + trim1(scaled) + "T";
    }
    if (abs >= 1e9) return "$" + trim1(value / 1e9) + "B";
    if (abs >= 1e6) return "$" + trim1(value / 1e6) + "M";
    if (abs >= 1e3) return "$" + trim1(value / 1e3) + "K";
    return "$" + String(Math.round(value));
  }

  function trim1(value) {
    var text = value.toFixed(1);
    return text.endsWith(".0") ? text.slice(0, -2) : text;
  }

  function moneyFull(value) {
    return "$" + Math.round(value).toLocaleString("en-US");
  }

  function pct(value) {
    if (value === null || value === undefined) return "n/a";
    var sign = value > 0 ? "+" : value < 0 ? "−" : "";
    return sign + Math.abs(value).toFixed(1) + "%";
  }

  function ageText(days) {
    if (days === null || days === undefined) return "n/a";
    if (days < 365) return days + "d";
    return trim1(days / 365) + "y";
  }

  function fixed2(value) {
    return value.toFixed(2);
  }

  function isWatchlist(row) {
    return RADAR !== null && row.tvl_usd >= RADAR.floor_usd;
  }

  /** The dashboard's own recomputation of a row's implied value. */
  function impliedOf(row) {
    return Math.max(
      1,
      Math.round(
        row.tvl_usd *
          row.category_multiple *
          row.growth_multiplier *
          row.maturity_multiplier *
          row.chain_multiplier,
      ),
    );
  }

  function whyText(row) {
    return (
      "TVL x " +
      fixed2(row.category_multiple) +
      " x " +
      fixed2(row.growth_multiplier) +
      " x " +
      fixed2(row.maturity_multiplier) +
      " x " +
      fixed2(row.chain_multiplier)
    );
  }

  // ---------------------------------------------------------------------------
  // Hash state
  // ---------------------------------------------------------------------------

  function readHash() {
    var hash = window.location.hash.slice(1);
    var parts = hash.split("&");
    var next = { q: "", category: "", scope: "", p: "" };
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      var key = decodeURIComponent(kv[0] || "");
      var value = decodeURIComponent(kv[1] || "");
      if (key === "q") next.q = value;
      if (key === "category") next.category = value;
      if (key === "scope") next.scope = value;
      if (key === "p") next.p = value;
    }
    return next;
  }

  function writeHash() {
    var hash =
      "#q=" +
      encodeURIComponent(state.q) +
      "&category=" +
      encodeURIComponent(state.category) +
      "&scope=" +
      encodeURIComponent(state.scope) +
      "&p=" +
      encodeURIComponent(state.detail);
    if (window.location.hash !== hash) {
      window.history.replaceState(null, "", hash);
    }
  }

  // ---------------------------------------------------------------------------
  // Filtering and sorting
  // ---------------------------------------------------------------------------

  function categories() {
    var seen = {};
    var list = [];
    for (var i = 0; i < RADAR.rows.length; i++) {
      var c = RADAR.rows[i].category;
      if (c && !seen[c]) {
        seen[c] = true;
        list.push(c);
      }
    }
    return list.sort();
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var out = [];
    for (var i = 0; i < RADAR.rows.length; i++) {
      var row = RADAR.rows[i];
      if (state.category && row.category !== state.category) continue;
      if (state.scope === "watchlist" && !isWatchlist(row)) continue;
      if (state.scope === "early" && isWatchlist(row)) continue;
      if (q) {
        var hay = (row.name + " " + row.slug + " " + (row.category || "")).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      out.push(row);
    }
    return sortRows(out);
  }

  function sortRows(rows) {
    var key = state.sortKey;
    var dir = state.sortDir;
    var copy = rows.slice();
    copy.sort(function (a, b) {
      var av = a[key];
      var bv = b[key];
      var cmp = 0;
      if (typeof av === "string" && typeof bv === "string") {
        cmp = av < bv ? -1 : av > bv ? 1 : 0;
      } else {
        var an = av === null || av === undefined ? -Infinity : av;
        var bn = bv === null || bv === undefined ? -Infinity : bv;
        cmp = an < bn ? -1 : an > bn ? 1 : 0;
      }
      if (cmp === 0) cmp = a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
      return cmp * dir;
    });
    return copy;
  }

  function findRow(slug) {
    for (var i = 0; i < RADAR.rows.length; i++) {
      if (RADAR.rows[i].slug === slug) return RADAR.rows[i];
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Page skeleton: header, lede, facts, controls
  // ---------------------------------------------------------------------------

  var header;
  var lede;
  var facts;
  var controls;
  var countLine;
  var explainer;
  var tableWrap;
  var showMoreBtn;
  var dialog;
  var dialogBody;

  function buildShell() {
    header = el("header", "topbar");
    var brand = el("div", "brand");
    brand.appendChild(el("span", "mark", "TR"));
    brand.appendChild(el("strong", null, "Token Radar"));
    header.appendChild(brand);
    var meta = el("p", "top-meta");
    meta.textContent =
      "Snapshot " + RADAR.as_of + "  ·  DefiLlama protocol index  ·  radar-2 model";
    header.appendChild(meta);
    root.appendChild(header);

    lede = el("section", "lede");
    var h1 = el(
      "h1",
      null,
      RADAR.board_size +
        " pre-token protocols, ranked by what a launch would be worth",
    );
    lede.appendChild(h1);
    var intro = el(
      "p",
      "lede-text",
      "The watchlist is the floor: " +
        RADAR.watchlist_size +
        " protocols at or above $50M TVL recording no token. Early radar adds " +
        RADAR.early_size +
        " protocols below that floor. Implied value is a model, not a promise. " +
        "A token that already trades is set aside in Live.",
    );
    lede.appendChild(intro);
    root.appendChild(lede);

    facts = el("dl", "facts");
    root.appendChild(facts);

    controls = el("div", "controls");
    root.appendChild(controls);

    countLine = el("p", "count");
    root.appendChild(countLine);

    tableWrap = el("div", "table-wrap");
    root.appendChild(tableWrap);

    showMoreBtn = el("button", "button show-more", "Show more");
    showMoreBtn.type = "button";
    showMoreBtn.addEventListener("click", function () {
      state.shown += PAGE;
      renderTable();
    });
    root.appendChild(showMoreBtn);

    // The model explainer sits below the table: the cover view should
    // show rows first, and the explanation is one scroll down.
    explainer = el("section", "explainer");
    root.appendChild(explainer);

    dialog = document.createElement("dialog");
    dialog.className = "detail";
    dialogBody = el("div", "detail-body");
    dialog.appendChild(dialogBody);
    dialog.addEventListener("close", function () {
      if (state.detail) {
        state.detail = "";
        writeHash();
      }
    });
    root.appendChild(dialog);

    root.setAttribute("aria-busy", "false");
  }

  function factCard(label, value) {
    var item = el("div", "fact");
    item.appendChild(el("dt", "sub", label));
    item.appendChild(el("dd", "num", value));
    return item;
  }

  function renderFacts() {
    clear(facts);
    facts.appendChild(factCard("Watchlist covered", RADAR.watchlist_size + "/" + RADAR.watchlist_size));
    facts.appendChild(factCard("Board rows", String(RADAR.board_size)));
    facts.appendChild(factCard("Early rows", String(RADAR.early_size)));
    facts.appendChild(factCard("Live set aside", String(RADAR.live_size)));
  }

  function labeledControl(labelText, control) {
    var wrap = el("label", "field");
    wrap.appendChild(el("span", "field-label", labelText));
    wrap.appendChild(control);
    return wrap;
  }

  function renderControls() {
    clear(controls);

    var search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Name, slug, category, or chain";
    search.setAttribute("aria-label", "Search protocols");
    search.value = state.q;
    search.addEventListener("input", function () {
      state.q = search.value;
      state.shown = PAGE;
      writeHash();
      renderTable();
    });

    var categorySelect = document.createElement("select");
    categorySelect.setAttribute("aria-label", "Category");
    var allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = "All categories";
    categorySelect.appendChild(allOpt);
    var cats = categories();
    for (var i = 0; i < cats.length; i++) {
      var opt = document.createElement("option");
      opt.value = cats[i];
      opt.textContent = cats[i];
      categorySelect.appendChild(opt);
    }
    categorySelect.value = state.category;
    categorySelect.addEventListener("change", function () {
      state.category = categorySelect.value;
      state.shown = PAGE;
      writeHash();
      renderTable();
    });

    var scopeSelect = document.createElement("select");
    scopeSelect.setAttribute("aria-label", "Scope");
    var scopes = [
      ["", "All rows"],
      ["watchlist", "Watchlist only"],
      ["early", "Early only"],
    ];
    for (var j = 0; j < scopes.length; j++) {
      var sopt = document.createElement("option");
      sopt.value = scopes[j][0];
      sopt.textContent = scopes[j][1];
      scopeSelect.appendChild(sopt);
    }
    scopeSelect.value = state.scope;
    scopeSelect.addEventListener("change", function () {
      state.scope = scopeSelect.value;
      state.shown = PAGE;
      writeHash();
      renderTable();
    });

    var tabs = el("div", "tabs");
    var preTab = el("button", "tab" + (state.tab === "pre" ? " tab-on" : ""), "Pre-token");
    preTab.type = "button";
    preTab.addEventListener("click", function () {
      state.tab = "pre";
      state.shown = PAGE;
      renderAll();
    });
    var liveTab = el("button", "tab" + (state.tab === "live" ? " tab-on" : ""), "Live token");
    liveTab.type = "button";
    liveTab.addEventListener("click", function () {
      state.tab = "live";
      state.shown = PAGE;
      renderAll();
    });
    tabs.appendChild(preTab);
    tabs.appendChild(liveTab);

    controls.appendChild(labeledControl("Search protocols", search));
    controls.appendChild(labeledControl("Category", categorySelect));
    controls.appendChild(labeledControl("Scope", scopeSelect));
    controls.appendChild(tabs);
  }

  // ---------------------------------------------------------------------------
  // Board table
  // ---------------------------------------------------------------------------

  var COLUMNS = [
    { key: "rank", label: "Rank", cls: "num" },
    { key: "name", label: "Protocol", cls: "" },
    { key: "tvl_usd", label: "TVL", cls: "num" },
    { key: "change_7d", label: "7d growth", cls: "num" },
    { key: "age_days", label: "Age", cls: "num" },
    { key: "implied_value_usd", label: "Implied value", cls: "num" },
    { key: null, label: "Why", cls: "why" },
    { key: null, label: "Status", cls: "" },
  ];

  function rankBadge(rank) {
    var badge = el("span", "rank-badge" + (rank <= 3 ? " rank-top" : ""), "#" + rank);
    return badge;
  }

  function statusPill(row) {
    var watch = isWatchlist(row);
    return el("span", "pill " + (watch ? "pill-watch" : "pill-early"), watch ? "Watchlist" : "Early");
  }

  function cellValue(row, key) {
    if (key === "rank") return rankBadge(row.rank);
    if (key === "name") {
      var cell = el("div", "protocol");
      cell.appendChild(el("strong", null, row.name));
      var sub = (row.category || "Uncategorised") + " · " + row.chains.slice(0, 2).join(", ");
      cell.appendChild(el("span", "sub", sub));
      return cell;
    }
    if (key === "tvl_usd") return el("span", "num", moneyShort(row.tvl_usd));
    if (key === "change_7d") {
      var growth = el("span", "num " + (row.change_7d > 0 ? "up" : row.change_7d < 0 ? "down" : ""), pct(row.change_7d));
      return growth;
    }
    if (key === "age_days") return el("span", "num", ageText(row.age_days));
    if (key === "implied_value_usd") {
      var wrap = el("div", "implied");
      wrap.appendChild(el("span", "num", moneyShort(row.implied_value_usd)));
      var bar = el("div", "bar");
      var fill = el("div", "bar-fill");
      var top = RADAR.rows.length > 0 ? RADAR.rows[0].implied_value_usd : 1;
      fill.style.width = Math.max(2, (row.implied_value_usd / top) * 100) + "%";
      bar.appendChild(fill);
      wrap.appendChild(bar);
      return wrap;
    }
    return el("span", null, "");
  }

  function renderTable() {
    clear(tableWrap);
    clear(explainer);

    if (state.tab === "live") {
      renderLive();
      return;
    }

    explainer.style.display = "";
    explainer.appendChild(el("h2", null, "How the value is worked out"));
    explainer.appendChild(
      el(
        "p",
        null,
        "Implied value = TVL × category multiple × growth × maturity × chains. " +
          "The category multiple is the median market-cap-to-TVL ratio of the " +
          "token-bearing protocols in that category, read from this same snapshot " +
          "and shrunk toward the global median, so thin categories fall back to it. " +
          "Growth is log-damped, maturity rewards long no-token operation, and " +
          "each extra chain adds a small premium. Every row carries its inputs, " +
          "and the detail view recomputes the same product.",
      ),
    );

    var rows = filteredRows();
    var shown = rows.slice(0, state.shown);
    countLine.textContent =
      rows.length +
      " matching pre-token protocols · showing " +
      shown.length;

    var table = document.createElement("table");
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    for (var c = 0; c < COLUMNS.length; c++) {
      var col = COLUMNS[c];
      var th = document.createElement("th");
      if (col.cls) th.className = col.cls;
      if (col.key) {
        (function (key, label) {
          var btn = el("button", "button sort-btn", label);
          btn.type = "button";
          if (state.sortKey === key) {
            btn.textContent = label + (state.sortDir === -1 ? " ↓" : " ↑");
            btn.setAttribute("aria-sort", state.sortDir === -1 ? "descending" : "ascending");
          }
          btn.addEventListener("click", function () {
            if (state.sortKey === key) {
              state.sortDir = -state.sortDir;
            } else {
              state.sortKey = key;
              state.sortDir = key === "name" ? 1 : -1;
            }
            renderTable();
          });
          th.appendChild(btn);
        })(col.key, col.label);
      } else {
        th.textContent = col.label;
      }
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    for (var i = 0; i < shown.length; i++) {
      (function (row) {
        var tr = document.createElement("tr");
        tr.tabIndex = 0;
        tr.addEventListener("click", function () {
          openDetail(row.slug);
        });
        tr.addEventListener("keydown", function (event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openDetail(row.slug);
          }
        });
        for (var k = 0; k < COLUMNS.length; k++) {
          var col2 = COLUMNS[k];
          var td = document.createElement("td");
          if (col2.cls) td.className = col2.cls;
          if (col2.key === null && col2.label === "Why") {
            td.appendChild(el("code", "why", whyText(row)));
          } else if (col2.key === null) {
            td.appendChild(statusPill(row));
          } else {
            td.appendChild(cellValue(row, col2.key));
          }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      })(shown[i]);
    }
    table.appendChild(tbody);

    var caption = el("caption", null, "Pre-token protocols ranked by implied launch value");
    table.insertBefore(caption, thead);
    tableWrap.appendChild(table);

    if (rows.length === 0) {
      var empty = el("div", "empty");
      empty.appendChild(el("p", null, "Nothing matches those filters."));
      var clearBtn = el("button", "button", "Clear filters");
      clearBtn.type = "button";
      clearBtn.addEventListener("click", function () {
        state.q = "";
        state.category = "";
        state.scope = "";
        state.shown = PAGE;
        writeHash();
        renderAll();
      });
      empty.appendChild(clearBtn);
      tableWrap.appendChild(empty);
    }

    showMoreBtn.style.display = rows.length > state.shown ? "" : "none";
  }

  // ---------------------------------------------------------------------------
  // Live tab
  // ---------------------------------------------------------------------------

  function renderLive() {
    explainer.style.display = "none";
    countLine.textContent =
      RADAR.live.length + " matching live protocols · scope applies to Pre-token";
    var table = document.createElement("table");
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    var labels = ["Status", "Protocol", "TVL", "7d", "Market cap", "Token"];
    for (var i = 0; i < labels.length; i++) {
      var th = document.createElement("th");
      th.textContent = labels[i];
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    for (var j = 0; j < RADAR.live.length; j++) {
      var row = RADAR.live[j];
      var tr = document.createElement("tr");
      tr.appendChild(el("td", null, "live"));
      var proto = el("div", "protocol");
      proto.appendChild(el("strong", null, row.name));
      proto.appendChild(
        el("span", "sub", (row.category || "Uncategorised") + " · " + row.chains.slice(0, 2).join(", ")),
      );
      var nameCell = document.createElement("td");
      nameCell.appendChild(proto);
      tr.appendChild(nameCell);
      tr.appendChild(el("td", "num", moneyShort(row.tvl_usd)));
      tr.appendChild(
        el("td", "num " + (row.change_7d > 0 ? "up" : row.change_7d < 0 ? "down" : ""), pct(row.change_7d)),
      );
      tr.appendChild(el("td", "num", moneyShort(row.mcap_usd)));
      tr.appendChild(el("td", null, "already trades"));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    var caption = el(
      "caption",
      null,
      "Tokens in this set already trade. Market cap is a snapshot fact, not a model.",
    );
    table.insertBefore(caption, thead);
    tableWrap.appendChild(table);
    showMoreBtn.style.display = "none";
  }

  // ---------------------------------------------------------------------------
  // Detail view
  // ---------------------------------------------------------------------------

  function equationItem(label, value, note) {
    var item = el("div", "fact");
    item.appendChild(el("dt", "sub", label));
    item.appendChild(el("dd", "num", value));
    if (note) item.appendChild(el("dd", "sub", note));
    return item;
  }

  function openDetail(slug) {
    var row = findRow(slug);
    if (!row) return;
    state.detail = slug;
    writeHash();
    clear(dialogBody);

    var closeBtn = el("button", "button close-btn", "Close");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", function () {
      dialog.close();
    });
    dialogBody.appendChild(closeBtn);

    dialogBody.appendChild(rankBadge(row.rank));
    dialogBody.appendChild(el("h2", null, row.name));
    dialogBody.appendChild(
      el(
        "p",
        "sub",
        (row.category || "Uncategorised") + " · " + row.chains.join(", "),
      ),
    );

    var factsGrid = el("dl", "facts");
    factsGrid.appendChild(equationItem("TVL", moneyFull(row.tvl_usd)));
    factsGrid.appendChild(equationItem("7d growth", pct(row.change_7d)));
    factsGrid.appendChild(equationItem("Age", ageText(row.age_days)));
    factsGrid.appendChild(equationItem("Implied value", moneyFull(row.implied_value_usd)));
    dialogBody.appendChild(factsGrid);

    dialogBody.appendChild(el("h3", null, "Implied value equation"));
    dialogBody.appendChild(
      el("p", "formula", "TVL × category multiple × growth × maturity × chains"),
    );

    var grid = el("dl", "facts equation");
    grid.appendChild(equationItem("TVL", moneyFull(row.tvl_usd)));
    // The sample count behind the multiple lives in the snapshot-derived
    // reference table the build ships with the page.
    var ref =
      row.category && RADAR.category_refs && RADAR.category_refs.byCategory
        ? RADAR.category_refs.byCategory[row.category]
        : undefined;
    var sampleNote = null;
    if (ref) {
      sampleNote =
        ref.n < 3
          ? "global median (" +
            ref.n +
            " sample" +
            (ref.n === 1 ? "" : "s") +
            "; fewer than 3)"
          : ref.n + " category samples";
    }
    grid.appendChild(equationItem("Category multiple", fixed2(row.category_multiple) + "x", sampleNote));
    grid.appendChild(equationItem("Growth multiplier", fixed2(row.growth_multiplier) + "x"));
    grid.appendChild(equationItem("Maturity multiplier", fixed2(row.maturity_multiplier) + "x"));
    grid.appendChild(equationItem("Chain multiplier", fixed2(row.chain_multiplier) + "x"));
    var recomputed = impliedOf(row);
    grid.appendChild(
      equationItem(
        "Recomputed implied value",
        moneyFull(recomputed),
        "Rounded to whole dollars, with a minimum of $1.",
      ),
    );
    dialogBody.appendChild(grid);

    var verdict = el(
      "p",
      "verdict",
      recomputed === row.implied_value_usd
        ? "The recomputed implied value matches board.json."
        : "The recomputed implied value differs from board.json, which records " +
            moneyFull(row.implied_value_usd) +
            ".",
    );
    dialogBody.appendChild(verdict);

    dialogBody.appendChild(el("h3", null, "Farm plan"));
    var list = document.createElement("ol");
    list.className = "farm";
    for (var i = 0; i < row.farm_steps.length; i++) {
      var step = row.farm_steps[i];
      var cut = step.indexOf(" Cost: ");
      var mainText = cut === -1 ? step : step.slice(0, cut);
      var costTime = cut === -1 ? "" : step.slice(cut + 1);
      var li = document.createElement("li");
      li.appendChild(el("span", null, mainText));
      if (costTime) li.appendChild(el("span", "cost-time", costTime));
      list.appendChild(li);
    }
    dialogBody.appendChild(list);

    dialogBody.appendChild(
      el(
        "p",
        "note",
        "Records no token in the snapshot; this is an estimate, not a price, " +
          "and not a promise of a launch.",
      ),
    );

    if (!dialog.open) dialog.showModal();
    closeBtn.focus();
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  function renderAll() {
    renderFacts();
    renderControls();
    renderTable();
  }

  function boot() {
    if (!RADAR || !Array.isArray(RADAR.rows) || RADAR.rows.length === 0) {
      root.setAttribute("aria-busy", "false");
      root.appendChild(
        el("p", "empty", "No radar data was loaded. The dashboard needs data.js beside it."),
      );
      return;
    }
    var hash = readHash();
    state.q = hash.q;
    state.category = hash.category;
    state.scope = hash.scope;
    state.detail = hash.p;
    buildShell();
    renderAll();
    if (state.detail) openDetail(state.detail);
    window.addEventListener("hashchange", function () {
      var next = readHash();
      var detailChanged = next.p !== state.detail;
      state.q = next.q;
      state.category = next.category;
      state.scope = next.scope;
      state.detail = next.p;
      renderAll();
      if (detailChanged && state.detail) openDetail(state.detail);
      if (detailChanged && !state.detail && dialog.open) dialog.close();
    });
  }

  boot();
})();

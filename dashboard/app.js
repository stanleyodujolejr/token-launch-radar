// SIGNAL — the token launch radar.
//
// One boot script for dashboard/index.html. It renders the board from window.SIGNAL (written to
// ../data.js by main.ts) and makes every number reachable: sort any column, filter by text, category,
// chain, TVL band and tokenless age, and open a protocol for its derivation and farm plan.
//
// No network, no imports, no dependencies: everything here reads the object data.js already put on
// window and writes DOM. Every string taken from the data is escaped before it reaches innerHTML.

(function () {
  "use strict";

  var S = window.SIGNAL;
  var byId = function (id) { return document.getElementById(id); };

  if (!S || !Array.isArray(S.rows) || !Array.isArray(S.live)) {
    var host = byId("board");
    if (host) {
      host.innerHTML =
        '<p class="empty">The board could not load: <code>data.js</code> did not put ' +
        "<code>window.SIGNAL</code> on the page.</p>";
    }
    return;
  }

  var ROWS = S.rows;
  var LIVE = S.live;
  var MAX_IMPLIED = ROWS.length ? ROWS[0].implied_value_usd : 1;

  // ---------- formatting ----------

  var ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (c) {
      return ESCAPES[c];
    });
  }

  function compact(usd) {
    if (usd === null || usd === undefined) return "—";
    var v = Number(usd);
    if (!isFinite(v)) return "—";
    if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (Math.abs(v) >= 1e3) return "$" + Math.round(v / 1e3) + "K";
    return "$" + Math.round(v);
  }

  function exact(usd) {
    if (usd === null || usd === undefined) return "—";
    return "$" + Math.round(Number(usd)).toLocaleString("en-US");
  }

  function pct(value) {
    if (value === null || value === undefined) return "—";
    var v = Number(value);
    if (!isFinite(v)) return "—";
    return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  }

  function age(days) {
    if (days === null || days === undefined) return "not recorded";
    if (days < 60) return days + " days";
    if (days < 730) return Math.round(days / 30) + " months";
    return (days / 365).toFixed(1) + " years";
  }

  function chains(list) {
    if (!Array.isArray(list) || !list.length) return "—";
    if (list.length <= 2) return list.join(", ");
    return list.slice(0, 2).join(", ") + " +" + (list.length - 2);
  }

  function signedClass(value) {
    if (value === null || value === undefined) return "null";
    return Number(value) >= 0 ? "pos" : "neg";
  }

  // ---------- state ----------

  var state = { tab: "pre", sort: "rank", dir: 1, q: "", category: "", chain: "", tvl: "all", age: "all" };

  var COLUMNS = {
    pre: [
      { key: "rank", label: "#", cls: "col-rank col-num", num: true },
      { key: "name", label: "Protocol", cls: "col-name" },
      { key: "category", label: "Category", cls: "" },
      { key: "chains", label: "Chains", cls: "", sort: "chainCount" },
      { key: "tvl", label: "TVL", cls: "col-num", num: true },
      { key: "growth", label: "7d TVL", cls: "col-num", num: true },
      { key: "implied", label: "Implied value", cls: "col-num cell-implied", num: true }
    ],
    live: [
      { key: "name", label: "Protocol", cls: "col-name" },
      { key: "category", label: "Category", cls: "" },
      { key: "chains", label: "Chains", cls: "", sort: "chainCount" },
      { key: "tvl", label: "TVL", cls: "col-num", num: true },
      { key: "growth", label: "7d TVL", cls: "col-num", num: true },
      { key: "mcap", label: "Market cap", cls: "col-num", num: true }
    ]
  };

  function records() {
    return state.tab === "pre" ? ROWS : LIVE;
  }

  function sortValue(row, key) {
    switch (key) {
      case "rank": return row.rank;
      case "name": return row.name.toLowerCase();
      case "category": return (row.category || "").toLowerCase();
      case "chainCount": return Array.isArray(row.chains) ? row.chains.length : 0;
      case "tvl": return row.tvl_usd;
      case "growth": return row.change_7d;
      case "implied": return row.implied_value_usd;
      case "mcap": return row.mcap_usd;
      default: return null;
    }
  }

  function inTvlBand(tvl, band) {
    if (band === "all") return true;
    if (band === "under10") return tvl < 1e7;
    if (band === "10to50") return tvl >= 1e7 && tvl < 5e7;
    if (band === "50to250") return tvl >= 5e7 && tvl < 2.5e8;
    if (band === "250to1000") return tvl >= 2.5e8 && tvl < 1e9;
    if (band === "over1000") return tvl >= 1e9;
    return true;
  }

  function inAgeBand(days, band) {
    if (band === "all") return true;
    if (band === "unknown") return days === null || days === undefined;
    if (days === null || days === undefined) return false;
    if (band === "u6") return days < 180;
    if (band === "6to12") return days >= 180 && days < 365;
    if (band === "1to3") return days >= 365 && days < 1095;
    if (band === "o3") return days >= 1095;
    return true;
  }

  function visible() {
    var q = state.q.trim().toLowerCase();
    var out = records().filter(function (row) {
      if (state.category && (row.category || "") !== state.category) return false;
      if (state.chain && !(Array.isArray(row.chains) && row.chains.indexOf(state.chain) >= 0)) return false;
      if (!inTvlBand(row.tvl_usd, state.tvl)) return false;
      if (!inAgeBand(row.age_days, state.age)) return false;
      if (!q) return true;
      var hay = [row.name, row.slug, row.category || "", (row.chains || []).join(" "), row.symbol || ""]
        .join(" ")
        .toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var key = state.sort;
    out.sort(function (a, b) {
      var av = sortValue(a, key);
      var bv = sortValue(b, key);
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "string") return av < bv ? -state.dir : state.dir;
      return av < bv ? -state.dir : state.dir;
    });
    return out;
  }

  // ---------- filters ----------

  function fillSelect(select, values, allLabel) {
    if (!select) return;
    var current = select.value;
    select.innerHTML = '<option value="">' + esc(allLabel) + "</option>";
    values.forEach(function (value) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    if (values.indexOf(current) >= 0) select.value = current;
  }

  function buildFilters() {
    var categories = {};
    var chainsSeen = {};
    ROWS.concat(LIVE).forEach(function (row) {
      if (row.category) categories[row.category] = true;
      (row.chains || []).forEach(function (chain) { chainsSeen[chain] = true; });
    });
    fillSelect(byId("category"), Object.keys(categories).sort(), "All categories");
    fillSelect(byId("chain"), Object.keys(chainsSeen).sort(), "All chains");
  }

  // ---------- board ----------

  var SORT_LABEL = {
    rank: "rank",
    name: "name",
    category: "category",
    chainCount: "chain count",
    tvl: "TVL",
    growth: "seven-day change",
    implied: "implied value",
    mcap: "market cap"
  };

  function renderHead() {
    var head = byId("board-head");
    if (!head) return;
    var row = document.createElement("tr");
    COLUMNS[state.tab].forEach(function (col) {
      var th = document.createElement("th");
      th.className = col.cls || "";
      var sortKey = col.sort || col.key;
      if (sortKey === "rank" && state.tab !== "pre") return;
      var button = document.createElement("button");
      button.type = "button";
      button.setAttribute("data-sort", sortKey);
      button.innerHTML = esc(col.label) +
        (state.sort === sortKey ? '<span class="sort-mark" aria-hidden="true">' + (state.dir > 0 ? "↑" : "↓") + "</span>" : "");
      if (state.sort === sortKey) {
        th.setAttribute("aria-sort", state.dir > 0 ? "ascending" : "descending");
        button.setAttribute("aria-label", col.label + ", sorted " + (state.dir > 0 ? "ascending" : "descending"));
      }
      th.appendChild(button);
      row.appendChild(th);
    });
    head.innerHTML = "";
    head.appendChild(row);
  }

  function rowMarkup(row) {
    var pre = state.tab === "pre";
    var cells = [];
    if (pre) cells.push('<td class="col-rank">' + row.rank + "</td>");
    cells.push(
      '<td class="col-name"><span class="nm">' + esc(row.name) + "</span>" +
        '<span class="sub">' + esc(row.slug) + (row.symbol ? " · " + esc(row.symbol) : "") + "</span></td>"
    );
    cells.push('<td class="col-muted">' + esc(row.category || "—") + "</td>");
    cells.push('<td class="col-muted">' + esc(chains(row.chains)) + "</td>");
    cells.push('<td class="col-num">' + compact(row.tvl_usd) + "</td>");
    cells.push(
      '<td class="col-num ' + signedClass(row.change_7d) + '">' + pct(row.change_7d) + "</td>"
    );
    if (pre) {
      var width = Math.max(2, Math.round((row.implied_value_usd / MAX_IMPLIED) * 100));
      cells.push(
        '<td class="col-num cell-implied"><span class="v">' + compact(row.implied_value_usd) + "</span>" +
          '<span class="bar" aria-hidden="true"><i style="width:' + width + '%"></i></span></td>'
      );
    } else {
      cells.push(
        '<td class="col-num"><span class="num-strong">' + compact(row.mcap_usd) + "</span>" +
          (row.symbol ? ' <span class="badge live">' + esc(row.symbol) + "</span>" : "") + "</td>"
      );
    }
    return cells.join("");
  }

  function render() {
    var body = byId("board-body");
    var empty = byId("empty");
    var shown = byId("shown");
    var note = byId("table-note");
    if (!body) return;

    var list = visible();
    body.innerHTML = "";
    var fragment = document.createDocumentFragment();
    list.forEach(function (row) {
      var tr = document.createElement("tr");
      tr.setAttribute("data-slug", row.slug);
      tr.setAttribute("tabindex", "0");
      tr.setAttribute("role", "button");
      tr.setAttribute("aria-label", "Open " + row.name);
      tr.innerHTML = rowMarkup(row);
      fragment.appendChild(tr);
    });
    body.appendChild(fragment);
    body.setAttribute("data-tab", state.tab);

    if (empty) empty.hidden = list.length !== 0;
    if (shown) {
      shown.textContent = list.length === records().length
        ? list.length + " rows"
        : list.length + " of " + records().length + " rows";
    }
    if (note) {
      note.textContent =
        "Sorted by " + SORT_LABEL[state.sort] + " " + (state.dir > 0 ? "ascending" : "descending") +
        " · " + (state.tab === "pre"
          ? "implied value is this board's own claim, not a forecast"
          : "these protocols record a trading token, so they stay out of the ranking");
    }
    byId("tab-pre").setAttribute("aria-selected", String(state.tab === "pre"));
    byId("tab-live").setAttribute("aria-selected", String(state.tab === "live"));
    byId("tab-pre").classList.toggle("is-on", state.tab === "pre");
    byId("tab-live").classList.toggle("is-on", state.tab === "live");
  }

  // ---------- detail ----------

  function stepMarkup(step) {
    var text = String(step);
    var cost = /Cost:\s*([^]*?)(?:\s*Time:|$)/i.exec(text);
    var time = /Time:\s*([^]*)$/i.exec(text);
    var body = text.replace(/\s*Cost:[\s\S]*$/, "").trim();
    var meta = "";
    if (cost) meta += "<span>Cost: " + esc(cost[1].trim().replace(/\.$/, "")) + "</span>";
    if (time) meta += "<span>Time: " + esc(time[1].trim().replace(/\.$/, "")) + "</span>";
    return (
      '<li><span class="step-text">' + esc(body || text) + "</span>" +
      (meta ? '<span class="step-meta">' + meta + "</span>" : "") + "</li>"
    );
  }

  function derivation(row) {
    var m = S.model;
    var ageDays = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    return (
      '<dl class="deriv">' +
      '<div class="deriv-row"><dt>Base</dt><dd class="calc">TVL × ' + m.base_multiple + "</dd><dd>" + exact(row.base_usd) + "</dd></div>" +
      '<div class="deriv-row"><dt>Momentum</dt><dd class="calc">1 + ' + m.growth_weight + " × tanh(clamp(" + pct(row.growth_pct) + ", " +
        m.growth_floor + ", " + m.growth_cap + ") / " + m.growth_scale + ")</dd><dd>" + row.momentum.toFixed(4) + "</dd></div>" +
      '<div class="deriv-row"><dt>Tenure</dt><dd class="calc">' + m.tenure_floor + " + " + m.tenure_range +
        " × sqrt(min(" + ageDays + ", " + m.tenure_days + ") / " + m.tenure_days + ")</dd><dd>" + row.tenure.toFixed(4) + "</dd></div>" +
      '<div class="deriv-row"><dt>Reach</dt><dd class="calc">1 + min(' + (row.chains || []).length + ", " + m.chain_cap + ") × " +
        m.chain_weight + "</dd><dd>" + row.reach.toFixed(4) + "</dd></div>" +
      '<div class="deriv-row"><dt>Category</dt><dd class="calc">' + esc(row.category || "no category recorded") + "</dd><dd>" +
        row.category_tilt.toFixed(2) + "</dd></div>" +
      "</dl>" +
      '<p class="d-eq">implied = round(' + exact(row.base_usd).replace("$", "") + " × " + row.momentum.toFixed(4) + " × " +
        row.tenure.toFixed(4) + " × " + row.reach.toFixed(4) + " × " + row.category_tilt.toFixed(2) + ") = <b>" +
        exact(row.implied_value_usd) + "</b></p>"
    );
  }

  function openDetail(slug) {
    var dialog = byId("detail");
    var inner = byId("detail-inner");
    if (!dialog || !inner) return;
    var pre = state.tab === "pre";
    var row = (pre ? ROWS : LIVE).filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;

    var head =
      '<div class="d-head"><div>' +
      '<span class="d-kicker">' + (pre ? "Rank " + row.rank + " · pre-token" : "Live token · set aside") + "</span>" +
      "<h2 id=\"detail-name\">" + esc(row.name) + "</h2>" +
      '<div class="d-tags">' +
      "<span>" + esc(row.category || "no category recorded") + "</span>" +
      "<span>" + esc((row.chains || []).length + " chain" + ((row.chains || []).length === 1 ? "" : "s")) + "</span>" +
      "<span>listed " + esc(row.listed_at || "not recorded") + "</span>" +
      "<span>tokenless " + esc(age(row.age_days)) + "</span>" +
      "</div></div>" +
      '<div class="d-value">' +
      '<span class="big">' + (pre ? compact(row.implied_value_usd) : compact(row.mcap_usd)) + "</span>" +
      '<span class="cap">' + (pre ? "implied value" : "market cap") + "</span>" +
      '<span class="rankline">' + (pre ? "rank " + row.rank + " of " + ROWS.length : esc(row.symbol || "trades under no recorded symbol")) + "</span>" +
      "</div></div>";

    var figures =
      '<dl class="d-figures">' +
      "<div><dt>TVL</dt><dd>" + compact(row.tvl_usd) + "</dd></div>" +
      "<div><dt>7d TVL change</dt><dd class=\"" + signedClass(row.change_7d) + "\">" + pct(row.change_7d) + "</dd></div>" +
      "<div><dt>Chains</dt><dd>" + esc((row.chains || []).length) + "</dd></div>" +
      "<div><dt>" + (pre ? "Tokenless age" : "Symbol") + "</dt><dd>" + (pre ? esc(age(row.age_days)) : esc(row.symbol || "—")) + "</dd></div>" +
      "</dl>";

    var left =
      '<div class="d-col"><h3>Record</h3>' + figures +
      (pre
        ? "<h3>How the number is made</h3>" + derivation(row) +
          '<p class="d-note">Every input is the snapshot\'s own record: TVL, seven-day change, tokenless age, chain count and category. ' +
          "No protocol name is hardcoded anywhere in the model.</p>"
        : "") +
      "</div>";

    var right = pre
      ? '<div class="d-col"><h3>Farm plan</h3><ol class="plan">' +
        (row.farm_steps || []).map(stepMarkup).join("") + "</ol></div>"
      : '<div class="d-col"><h3>Why it is not ranked</h3><div class="d-live"><b>This protocol records a trading token.</b> ' +
        "A launch radar ranks what does not exist yet, so a live token stays out of the board and is shown only with the market's own figures. " +
        "Its market cap of " + compact(row.mcap_usd) + (row.symbol ? " under " + esc(row.symbol) : "") +
        " is context, not an implied value.</div>" +
        '<p class="d-note">DefiLlama records a token here; a protocol may still have another token its record does not carry.</p></div>';

    inner.innerHTML = head + '<div class="d-cols">' + left + right + "</div>";
    if (!dialog.open) dialog.showModal();
  }

  // ---------- chrome ----------

  function renderChrome() {
    var date = byId("meta-date");
    if (date) date.textContent = S.as_of;
    var model = byId("meta-model");
    if (model) model.textContent = S.model_version;
    var foot = byId("foot-meta");
    if (foot) {
      foot.textContent =
        S.protocol_count + " protocols · " + ROWS.length + " ranked · " + LIVE.length +
        " live · snapshot " + S.as_of + " · " + S.model_version;
    }

    var rail = byId("rail");
    if (rail) {
      var facts = [
        ["Ranked rows", ROWS.length, "by implied value"],
        ["Pre-token scored", S.pre_token_count, "of " + S.protocol_count + " protocols"],
        ["Watchlist covered", S.watchlist_size, "the gate's floor"],
        ["Live set aside", LIVE.length, "token already trades"]
      ];
      rail.innerHTML = facts
        .map(function (f) {
          return "<div><dt>" + esc(f[0]) + "</dt><dd>" + esc(f[1]) + "<small>" + esc(f[2]) + "</small></dd></div>";
        })
        .join("");
    }

    var pre = byId("n-pre");
    if (pre) pre.textContent = ROWS.length;
    var live = byId("n-live");
    if (live) live.textContent = LIVE.length;

    var section = byId("model");
    if (section) {
      var m = S.model;
      var tilts = Object.keys(S.category_tilt || {});
      section.innerHTML =
        "<div><h2>One arithmetic model, every row.</h2>" +
        "<p>The board is not a list of favourites. Each pre-token protocol's TVL becomes a <b>base</b>, then four " +
        "transparent adjustments move it: <b>momentum</b> from seven-day TVL change, <b>tenure</b> from how long the " +
        "protocol has run without a token, <b>reach</b> from how many chains it is on, and a <b>category tilt</b>.</p>" +
        '<pre class="formula"><span class="op">base     </span>= tvl_usd × <span class="lime">' + m.base_multiple + "</span>\n" +
        '<span class="op">momentum </span>= 1 + ' + m.growth_weight + " × tanh(clamp(change_7d, " + m.growth_floor + ", " + m.growth_cap + ") / " + m.growth_scale + ")\n" +
        '<span class="op">tenure   </span>= ' + m.tenure_floor + " + " + m.tenure_range + " × sqrt(min(age_days, " + m.tenure_days + ") / " + m.tenure_days + ")\n" +
        '<span class="op">reach    </span>= 1 + min(chains, ' + m.chain_cap + ") × " + m.chain_weight + "\n" +
        '<span class="op">implied  </span>= round(base × momentum × tenure × reach × tilt)' + "</pre>" +
        "<p>An unknown age is held at " + m.unknown_age_days + " days, never treated as new. Protocols that already trade " +
        "keep their market's figures and stay out of the ranking entirely.</p></div>" +
        "<div><p class=\"model-sub\">Constants</p><dl class=\"consts\">" +
        "<div><dt>base_multiple</dt><dd>" + m.base_multiple + "</dd></div>" +
        "<div><dt>growth_weight</dt><dd>" + m.growth_weight + "</dd></div>" +
        "<div><dt>growth_scale</dt><dd>" + m.growth_scale + "</dd></div>" +
        "<div><dt>tenure_floor</dt><dd>" + m.tenure_floor + "</dd></div>" +
        "<div><dt>tenure_range</dt><dd>" + m.tenure_range + "</dd></div>" +
        "<div><dt>tenure_days</dt><dd>" + m.tenure_days + "</dd></div>" +
        "<div><dt>chain_weight</dt><dd>" + m.chain_weight + "</dd></div>" +
        "<div><dt>category tilts</dt><dd>" + tilts.length + " named</dd></div></dl>" +
        '<p class="tilts">Category tilts run from ' + Math.min.apply(null, tilts.map(function (k) { return S.category_tilt[k]; })).toFixed(2) +
        " to " + Math.max.apply(null, tilts.map(function (k) { return S.category_tilt[k]; })).toFixed(2) +
        " across the snapshot's categories; one with no category uses " + m.category_default_tilt + ".</p></div>";
    }
  }

  // ---------- wiring ----------

  function bind() {
    var form = byId("controls");
    if (form) {
      form.addEventListener("input", function (event) {
        var target = event.target;
        if (!target || !target.id) return;
        if (target.id === "q") state.q = target.value;
        else if (target.id === "category") state.category = target.value;
        else if (target.id === "chain") state.chain = target.value;
        else if (target.id === "tvl") state.tvl = target.value;
        else if (target.id === "age") state.age = target.value;
        else return;
        render();
      });
      form.addEventListener("submit", function (event) { event.preventDefault(); });
      form.addEventListener("reset", function () {
        state.q = "";
        state.category = "";
        state.chain = "";
        state.tvl = "all";
        state.age = "all";
        setTimeout(render, 0);
      });
    }

    var head = byId("board-head");
    if (head) {
      head.addEventListener("click", function (event) {
        var button = event.target.closest("button[data-sort]");
        if (!button) return;
        var key = button.getAttribute("data-sort");
        if (state.sort === key) state.dir = -state.dir;
        else {
          state.sort = key;
          state.dir = key === "rank" || key === "name" || key === "category" ? 1 : -1;
        }
        renderHead();
        render();
      });
    }

    var body = byId("board-body");
    if (body) {
      function open(event) {
        var tr = event.target.closest("tr[data-slug]");
        if (!tr) return;
        if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
        if (event.type === "keydown") event.preventDefault();
        openDetail(tr.getAttribute("data-slug"));
      }
      body.addEventListener("click", open);
      body.addEventListener("keydown", open);
    }

    var tabs = [byId("tab-pre"), byId("tab-live")];
    tabs.forEach(function (tab) {
      if (!tab) return;
      tab.addEventListener("click", function () {
        var next = tab.id === "tab-live" ? "live" : "pre";
        if (next === state.tab) return;
        state.tab = next;
        state.sort = next === "pre" ? "rank" : "tvl";
        state.dir = next === "pre" ? 1 : -1;
        renderHead();
        render();
      });
    });

    var clear = byId("clear-empty");
    if (clear) {
      clear.addEventListener("click", function () {
        if (form) form.reset();
        state.q = "";
        state.category = "";
        state.chain = "";
        state.tvl = "all";
        state.age = "all";
        render();
      });
    }

    var dialog = byId("detail");
    var close = byId("detail-close");
    if (close && dialog) close.addEventListener("click", function () { dialog.close(); });
    if (dialog) {
      dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close();
      });
    }
  }

  buildFilters();
  renderChrome();
  renderHead();
  render();
  bind();
})();

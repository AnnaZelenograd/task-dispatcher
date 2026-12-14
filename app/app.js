/* Командный центр входящих задач — логика приложения.
   Данные: window.DASH_DATA (app/data.js) — 24 запроса из input/requests.md.
   Правила приоритета: AGENTS.md, раздел 4.
   Отсутствующие сведения отображаются как «требует уточнения».
   Возможные дубли — только предположение с объяснением. */

(function () {
  "use strict";

  var data = window.DASH_DATA;
  var NO = "требует уточнения";

  /* ---------- утилиты ---------- */

  function esc(value) {
    return String(value).replace(/[&<>"]/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch];
    });
  }

  function uniqueValues(field) {
    var seen = Object.create(null);
    var out = [];
    data.requests.forEach(function (req) {
      var v = req[field];
      if (v && !seen[v]) {
        seen[v] = true;
        out.push(v);
      }
    });
    return out;
  }

  /* ---------- производные поля ---------- */

  /* Приоритет по AGENTS.md §4: «срочно»/«сегодня»/«завтра» либо блокировка
     → высокий; срок «не указан» и нет блокировки → низкий; иначе средний. */
  function priorityOf(req) {
    var hay = req.text + " " + req.deadline;
    var reasons = [];
    if (/срочно/i.test(hay)) reasons.push("слово «срочно»");
    if (/сегодня/i.test(hay)) reasons.push("срок «сегодня»");
    if (/завтра/i.test(hay)) reasons.push("срок «завтра»");
    var block = data.blocking[req.id];
    if (block) reasons.push("блокирует: " + block);
    if (reasons.length) {
      return { level: "high", label: "Высокий", reason: reasons.join("; ") };
    }
    if (req.deadline === "не указан") {
      return { level: "low", label: "Низкий", reason: "срока нет, блокировки нет" };
    }
    var mediumReason = /недели/.test(req.deadline)
      ? "срок до конца недели, блокировки нет"
      : "указан ближайший день, блокировки нет";
    return { level: "medium", label: "Средний", reason: mediumReason };
  }

  function statusOf(req) {
    var missing = [];
    if (!req.assignee) missing.push("нет ответственного");
    if (req.deadline === "не указан") missing.push("нет срока");
    return {
      full: missing.length === 0,
      text: missing.length ? missing.join(", ") : "данные полные"
    };
  }

  /* Группа фокуса: сегодня / завтра / «срочно» (срок шире). */
  function focusOf(req) {
    if (/^сегодня/i.test(req.deadline)) return "today";
    if (/^завтра/i.test(req.deadline) || /^до завтрашней/i.test(req.deadline)) return "tomorrow";
    if (/срочно/i.test(req.text)) return "urgent";
    return null;
  }

  function timeOf(req) {
    var m = req.deadline.match(/\b\d{1,2}:\d{2}\b/);
    return m ? m[0] : null;
  }

  var dupeIndex = Object.create(null);
  data.duplicateGroups.forEach(function (group) {
    group.ids.forEach(function (id) {
      dupeIndex[id] = group;
    });
  });

  var items = data.requests.map(function (req) {
    return {
      req: req,
      priority: priorityOf(req),
      status: statusOf(req),
      focus: focusOf(req),
      time: timeOf(req),
      clarifyPriority: data.priorityClarify.indexOf(req.id) !== -1,
      dupe: dupeIndex[req.id] || null,
      blocking: data.blocking[req.id] || null
    };
  });

  var TOTAL = items.length;

  /* ---------- счётчики верхней панели ---------- */

  function renderCounters() {
    var high = items.filter(function (it) { return it.priority.level === "high"; }).length;
    var noAssignee = items.filter(function (it) { return !it.req.assignee; }).length;
    var noDeadline = items.filter(function (it) { return it.req.deadline === "не указан"; }).length;
    var issues = items.filter(function (it) { return !it.status.full; }).length;

    document.getElementById("counter-total").textContent = String(TOTAL);
    document.getElementById("counter-high").textContent = String(high);
    document.getElementById("counter-issues").textContent = String(issues);
    document.getElementById("counter-issues-note").textContent =
      noAssignee + " без ответственного · " + noDeadline + " без срока";
    document.getElementById("counter-dupes").textContent = String(data.duplicateGroups.length);
  }

  /* ---------- фокус дня ---------- */

  function sortFocus(list) {
    return list.slice().sort(function (a, b) {
      if (a.time && b.time && a.time !== b.time) return a.time < b.time ? -1 : 1;
      if (a.time && !b.time) return -1;
      if (!a.time && b.time) return 1;
      return a.req.id < b.req.id ? -1 : 1;
    });
  }

  function focusRowHtml(it) {
    var r = it.req;
    var timeChip = it.time
      ? '<span class="chip chip-time">до ' + esc(it.time) + "</span>"
      : '<span class="chip chip-clarify">точное время — ' + NO + "</span>";
    var who = r.assignee
      ? '<span class="chip chip-wrap">ответственный: ' + esc(r.assignee) + "</span>"
      : '<span class="chip chip-wrap chip-clarify">ответственный: ' + NO + "</span>";
    return '<div class="focus-item">' +
      '<span class="focus-id">№ ' + esc(r.id) + "</span>" +
      '<span class="focus-text">' + esc(r.text) + "</span>" +
      '<span class="focus-meta">' +
        timeChip +
        '<span class="chip chip-wrap">срок: ' + esc(r.deadline) + "</span>" +
        who +
        '<span class="badge badge-' + it.priority.level + '">' + it.priority.label + "</span>" +
      "</span>" +
    "</div>";
  }

  function renderFocus() {
    ["today", "tomorrow", "urgent"].forEach(function (group) {
      var list = sortFocus(items.filter(function (it) { return it.focus === group; }));
      var el = document.getElementById("focus-" + group);
      el.innerHTML = list.length
        ? list.map(focusRowHtml).join("")
        : '<p class="hint">Нет запросов в этой группе.</p>';
    });
  }

  /* ---------- нагрузка ---------- */

  function computeLoad(list) {
    var map = Object.create(null);
    var named = [];
    var unassignedIds = [];
    list.forEach(function (it, index) {
      var name = it.req.assignee;
      if (!name) {
        unassignedIds.push(it.req.id);
        return;
      }
      if (!map[name]) {
        map[name] = { name: name, count: 0, ids: [], first: index, today: false };
        named.push(map[name]);
      }
      var row = map[name];
      row.count += 1;
      row.ids.push(it.req.id);
      if (it.focus === "today") row.today = true;
    });
    named.sort(function (a, b) {
      return (b.count - a.count) || (a.first - b.first);
    });
    return {
      named: named,
      unassignedIds: unassignedIds,
      max: named.length ? named[0].count : 1
    };
  }

  var loadAll = computeLoad(items);

  function renderLoad(visibleIds) {
    var html = "";
    loadAll.named.forEach(function (row) {
      var pct = Math.max(6, Math.round((row.count / loadAll.max) * 100));
      var selected = row.ids.some(function (id) { return visibleIds[id]; });
      html += '<div class="load-row' + (selected ? " is-selected" : "") + '">' +
        '<span class="load-name">' + esc(row.name) +
          (row.today ? ' <span class="chip chip-hot">горит сегодня</span>' : "") +
          (selected ? ' <span class="chip chip-selected">в выборке</span>' : "") +
        "</span>" +
        '<span class="load-bar"><span class="load-fill" style="width:' + pct + '%"></span></span>' +
        '<span class="load-count">' + row.count + "</span>" +
      "</div>";
    });

    var unCount = loadAll.unassignedIds.length;
    if (unCount) {
      var unSelected = loadAll.unassignedIds.some(function (id) { return visibleIds[id]; });
      html += '<div class="load-row load-problem' + (unSelected ? " is-selected" : "") + '">' +
        '<span class="load-name">Без ответственного' +
          (unSelected ? ' <span class="chip chip-selected">в выборке</span>' : "") +
        "</span>" +
        '<span class="load-bar"><span class="load-fill" style="width:100%"></span></span>' +
        '<span class="load-count">' + unCount + "</span>" +
      "</div>" +
      '<p class="hint">' + NO + ": № " + loadAll.unassignedIds.join(", № ") + "</p>";
    }
    document.getElementById("load-list").innerHTML = html;
  }

  /* ---------- возможные дубли ---------- */

  function renderDupes(visibleIds) {
    var html = data.duplicateGroups.map(function (g) {
      var selected = g.ids.some(function (id) { return visibleIds[id]; });
      return '<article class="dupe-card' + (selected ? " is-selected" : "") + '">' +
        '<p class="dupe-head">' +
          '<span class="badge badge-dupe">Группа ' + esc(g.key) + "</span>" +
          '<span class="chip chip-assume">предположение</span>' +
          (selected ? '<span class="chip chip-selected">в выборке</span>' : "") +
        "</p>" +
        '<p class="dupe-ids">№ ' + g.ids.map(esc).join(", № ") + "</p>" +
        "<p><strong>Что похоже:</strong> " + esc(g.summary) + "</p>" +
        "<p><strong>Почему это только предположение:</strong> " + esc(g.reason) + "</p>" +
        "<p><strong>Что уточнить человеку:</strong> " + esc(g.question) + "</p>" +
      "</article>";
    }).join("");
    document.getElementById("dupes-list").innerHTML = html;

    var notHtml = data.notDuplicates.map(function (g) {
      return '<article class="dupe-card not-dupe">' +
        '<p class="dupe-head"><span class="badge badge-ok">Не дубли</span></p>' +
        '<p class="dupe-ids">№ ' + g.ids.map(esc).join(", № ") + "</p>" +
        "<p>" + esc(g.note) + "</p>" +
      "</article>";
    }).join("");
    document.getElementById("not-dupes-list").innerHTML = notHtml;
  }

  /* ---------- поиск и фильтры ---------- */

  var state = { q: "", source: "", project: "", priority: "", status: "" };

  var searchEl = document.getElementById("search");
  var sourceEl = document.getElementById("filter-source");
  var projectEl = document.getElementById("filter-project");
  var priorityEl = document.getElementById("filter-priority");
  var statusEl = document.getElementById("filter-status");
  var resetBtn = document.getElementById("reset-filters");
  var emptyState = document.getElementById("empty-state");
  var tableWrap = document.getElementById("table-wrap");
  var tbody = document.getElementById("requests-body");
  var shownCount = document.getElementById("shown-count");
  var summaryNote = document.getElementById("summary-note");
  var summaryText = document.getElementById("summary-text");
  var copyFeedback = document.getElementById("copy-feedback");

  function fillFilters() {
    uniqueValues("source").forEach(function (v) {
      sourceEl.insertAdjacentHTML("beforeend", '<option value="' + esc(v) + '">' + esc(v) + "</option>");
    });
    uniqueValues("project").forEach(function (v) {
      projectEl.insertAdjacentHTML("beforeend", '<option value="' + esc(v) + '">' + esc(v) + "</option>");
    });
  }

  function isActive() {
    return !!(state.q || state.source || state.project || state.priority || state.status);
  }

  function matches(it) {
    var r = it.req;
    if (state.source && r.source !== state.source) return false;
    if (state.project && r.project !== state.project) return false;
    if (state.priority === "clarify" && !it.clarifyPriority) return false;
    if (state.priority && state.priority !== "clarify" && it.priority.level !== state.priority) return false;
    if (state.status === "full" && !it.status.full) return false;
    if (state.status === "clarify" && it.status.full) return false;
    if (state.q) {
      var hay = [r.id, r.text, r.project, r.source, r.assignee || NO, r.deadline]
        .join(" ").toLowerCase();
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }

  /* ---------- таблица запросов ---------- */

  function rowHtml(it) {
    var r = it.req;
    var statusCell = it.status.full
      ? '<span class="badge badge-ok">полные</span>'
      : '<span class="badge badge-clarify">' + NO + '</span><span class="cell-note">' + esc(it.status.text) + "</span>";
    var prioCell = '<span class="badge badge-' + it.priority.level + '">' + it.priority.label + "</span>" +
      (it.clarifyPriority ? ' <span class="badge badge-clarify">приоритет: ' + NO + "</span>" : "") +
      '<span class="cell-note">' + esc(it.priority.reason) + "</span>";
    var dupeCell = it.dupe
      ? '<span class="badge badge-dupe">предположение ' + esc(it.dupe.key) + "</span>"
      : '<span class="cell-muted">—</span>';
    var textCell = esc(r.text) +
      (it.blocking ? '<span class="cell-note cell-block">блокирует: ' + esc(it.blocking) + "</span>" : "");
    var assigneeCell = r.assignee ? esc(r.assignee) : '<span class="text-clarify">' + NO + "</span>";
    var deadlineCell = r.deadline === "не указан"
      ? '<span class="text-clarify">' + NO + "</span>"
      : esc(r.deadline);

    return "<tr>" +
      '<td data-label="№" class="cell-id">№ ' + esc(r.id) + "</td>" +
      '<td data-label="Источник">' + esc(r.source) + "</td>" +
      '<td data-label="Проект">' + esc(r.project) + "</td>" +
      '<td data-label="Запрос" class="cell-text">' + textCell + "</td>" +
      '<td data-label="Срок">' + deadlineCell + "</td>" +
      '<td data-label="Ответственный">' + assigneeCell + "</td>" +
      '<td data-label="Приоритет">' + prioCell + "</td>" +
      '<td data-label="Данные">' + statusCell + "</td>" +
      '<td data-label="Дубль">' + dupeCell + "</td>" +
    "</tr>";
  }

  /* ---------- сводка для планёрки ---------- */

  function groupLoadParts(named) {
    var parts = [];
    var i = 0;
    while (i < named.length) {
      var j = i;
      while (j + 1 < named.length && named[j + 1].count === named[i].count) j++;
      var names = named.slice(i, j + 1).map(function (e) { return e.name; });
      var c = named[i].count;
      parts.push(names.join(", ") + (names.length > 1 ? " — по " + c : " — " + c));
      i = j + 1;
    }
    return parts;
  }

  function focusSummaryLines(list, title, lines) {
    if (!list.length) return;
    lines.push("");
    lines.push(title + ":");
    list.forEach(function (it) {
      var timePart = it.time
        ? " (до " + it.time + ")"
        : " (точное время: " + NO + ")";
      lines.push("• № " + it.req.id + " — " + it.req.text +
        " — срок: " + it.req.deadline + timePart +
        " — " + (it.req.assignee || NO));
    });
  }

  function buildSummary(visible, filtered) {
    var visibleIds = Object.create(null);
    visible.forEach(function (it) { visibleIds[it.req.id] = true; });

    var high = visible.filter(function (it) { return it.priority.level === "high"; }).length;
    var issues = visible.filter(function (it) { return !it.status.full; });
    var groups = data.duplicateGroups.filter(function (g) {
      return g.ids.every(function (id) { return visibleIds[id]; });
    });

    var lines = [];
    lines.push("Сводка для планёрки — Командный центр входящих задач");
    if (filtered) {
      lines.push("(с учётом фильтров: показано " + visible.length + " из " + TOTAL + ")");
    }
    lines.push("");
    lines.push("Всего запросов: " + visible.length +
      "; высокий приоритет: " + high +
      "; требуют уточнения: " + issues.length +
      "; возможные группы дублей: " + groups.length);

    focusSummaryLines(sortFocus(visible.filter(function (it) { return it.focus === "today"; })),
      "Фокус сегодня", lines);
    focusSummaryLines(sortFocus(visible.filter(function (it) { return it.focus === "tomorrow"; })),
      "Фокус завтра", lines);
    focusSummaryLines(visible.filter(function (it) { return it.focus === "urgent"; }),
      "Срочно (срок шире)", lines);

    var clarifyLines = issues.map(function (it) {
      return "• № " + it.req.id + " — " + it.status.text;
    });
    visible.filter(function (it) { return it.clarifyPriority; }).forEach(function (it) {
      clarifyLines.push("• № " + it.req.id + " — приоритет требует уточнения");
    });
    if (clarifyLines.length) {
      lines.push("");
      lines.push("Требуют уточнения:");
      Array.prototype.push.apply(lines, clarifyLines);
    }

    var load = computeLoad(visible);
    if (load.named.length || load.unassignedIds.length) {
      var parts = groupLoadParts(load.named);
      if (load.unassignedIds.length) parts.push("без ответственного — " + load.unassignedIds.length);
      lines.push("");
      lines.push("Нагрузка: " + parts.join("; "));
    }

    if (groups.length) {
      lines.push("");
      lines.push("Возможные группы дублей (предположения, требуют уточнения):");
      groups.forEach(function (g) {
        lines.push("• " + g.key + ": № " + g.ids.join(", № ") +
          " — " + g.summary + " Уточнить: " + g.question);
      });
    }

    return lines.join("\n");
  }

  /* ---------- общий рендер ---------- */

  function render() {
    var visible = items.filter(matches);
    var visibleIds = Object.create(null);
    visible.forEach(function (it) { visibleIds[it.req.id] = true; });

    tbody.innerHTML = visible.map(rowHtml).join("");
    var empty = isActive() && visible.length === 0;
    emptyState.hidden = !empty;
    tableWrap.hidden = empty;
    shownCount.textContent = "Показано " + visible.length + " из " + TOTAL;

    renderLoad(visibleIds);
    renderDupes(visibleIds);

    summaryNote.hidden = !isActive();
    summaryText.textContent = buildSummary(visible, isActive());
    resetBtn.disabled = !isActive();
    copyFeedback.textContent = "";
  }

  function resetAll() {
    state = { q: "", source: "", project: "", priority: "", status: "" };
    searchEl.value = "";
    sourceEl.value = "";
    projectEl.value = "";
    priorityEl.value = "";
    statusEl.value = "";
    render();
  }

  /* ---------- копирование сводки ---------- */

  var feedbackTimer = null;

  function showFeedback(message) {
    copyFeedback.textContent = message;
    if (feedbackTimer) clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(function () {
      copyFeedback.textContent = "";
    }, 2500);
  }

  function selectSummary() {
    var range = document.createRange();
    range.selectNodeContents(summaryText);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return sel;
  }

  function copySummary() {
    var text = summaryText.textContent;

    function ok() {
      showFeedback("Скопировано");
    }

    function fallback() {
      var sel = selectSummary();
      var copied = false;
      try {
        copied = document.execCommand("copy");
      } catch (e) {
        copied = false;
      }
      if (copied) {
        sel.removeAllRanges();
        ok();
      } else {
        showFeedback("Выделите текст и скопируйте вручную (Ctrl+C)");
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else {
      fallback();
    }
  }

  /* ---------- инициализация ---------- */

  function bindEvents() {
    searchEl.addEventListener("input", function () {
      state.q = searchEl.value.trim().toLowerCase();
      render();
    });
    sourceEl.addEventListener("change", function () {
      state.source = sourceEl.value;
      render();
    });
    projectEl.addEventListener("change", function () {
      state.project = projectEl.value;
      render();
    });
    priorityEl.addEventListener("change", function () {
      state.priority = priorityEl.value;
      render();
    });
    statusEl.addEventListener("change", function () {
      state.status = statusEl.value;
      render();
    });
    resetBtn.addEventListener("click", resetAll);
    document.getElementById("empty-reset").addEventListener("click", resetAll);
    document.getElementById("copy-summary").addEventListener("click", copySummary);
  }

  function init() {
    renderCounters();
    renderFocus();
    fillFilters();
    bindEvents();
    render();
  }

  init();
})();

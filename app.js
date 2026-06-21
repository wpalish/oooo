/*
 * Логика тренажёра защиты диплома.
 * Хранение прогресса — LocalStorage, без сети и без сервера.
 */
(function () {
  "use strict";

  const STORE_KEY = "diploma-quiz-v1";
  const THEMES = window.THEMES;
  const BANK = window.QUESTIONS;

  // Присваиваем стабильные id вопросам (по индексу в банке).
  BANK.forEach((q, i) => { q.id = i; });

  // ---------- Хранилище прогресса ----------
  const defaultStore = () => ({
    best: 0,            // лучший процент
    attempts: 0,        // число завершённых прохождений
    lastDate: null,     // дата последнего прохождения
    correctIds: [],     // когда-либо отвеченные верно
    wrongIds: [],       // ошибки последнего прохождения
    markedIds: [],      // помеченные «на потом»
    themeStats: {},     // { themeKey: {correct, total} }
  });

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultStore();
      return Object.assign(defaultStore(), JSON.parse(raw));
    } catch (e) {
      return defaultStore();
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
  }

  let store = load();

  // ---------- Состояние текущего прохождения ----------
  let session = null; // { items:[...], idx, mode }

  // ---------- Утилиты ----------
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Гарантирует, что новый порядок не совпадает с предыдущим (если элементов > 1).
  let lastOrderKey = "";
  function shuffleDistinct(arr) {
    if (arr.length < 2) return arr.slice();
    let out, key, guard = 0;
    do {
      out = shuffle(arr);
      key = out.map((q) => q.id).join(",");
      guard++;
    } while (key === lastOrderKey && guard < 12);
    lastOrderKey = key;
    return out;
  }

  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  // Готовит вопрос к показу: перемешивает варианты, хранит ссылку на правильный.
  function buildItem(q) {
    const opts = q.o.map((text, i) => ({ text, correct: i === q.a }));
    const shuffled = shuffle(opts);
    return {
      q,
      options: shuffled,
      correctIndex: shuffled.findIndex((o) => o.correct),
      chosen: null,     // индекс выбранного варианта
      answered: false,  // отвечено ли
      hintLevel: 0,     // сколько подсказок открыто
    };
  }

  function startSession(questions, mode) {
    if (!questions.length) return;
    const ordered = shuffleDistinct(questions);
    session = {
      mode,
      idx: 0,
      items: ordered.map(buildItem),
    };
    show("quiz");
    renderQuestion();
  }

  // ---------- Навигация по экранам ----------
  const screens = ["home", "themes", "quiz", "result"];
  function show(name) {
    screens.forEach((s) => { $("#screen-" + s).hidden = s !== name; });
    if (name === "home") renderHome();
    window.scrollTo(0, 0);
  }

  // ---------- Главный экран ----------
  function renderHome() {
    const hasData = store.attempts > 0 || store.correctIds.length > 0;
    $("#home-stats").hidden = !hasData;
    $("#home-last").hidden = !store.lastDate;

    $("#stat-best").textContent = store.best + "%";
    const learnedPct = Math.round((store.correctIds.length / BANK.length) * 100);
    $("#stat-learned").textContent = learnedPct + "%";
    $("#stat-attempts").textContent = store.attempts;

    if (store.lastDate) {
      $("#home-last").textContent = "Последнее прохождение: " + store.lastDate;
    }
    setBadge("#badge-errors", store.wrongIds.length);
    setBadge("#badge-marked", store.markedIds.length);
  }

  function setBadge(sel, n) {
    $(sel).textContent = n > 0 ? n : "";
  }

  // ---------- Экран тем ----------
  function renderThemes() {
    const list = $("#themes-list");
    list.innerHTML = "";
    Object.keys(THEMES).forEach((key) => {
      const total = BANK.filter((q) => q.t === key).length;
      if (!total) return;
      const st = store.themeStats[key];
      const pct = st && st.total ? Math.round((st.correct / st.total) * 100) : null;
      const btn = el("button", "btn");
      btn.innerHTML =
        THEMES[key] +
        ' <span class="badge">' + total + "</span>" +
        (pct != null ? ' <small style="color:var(--muted)">· ' + pct + "%</small>" : "");
      btn.addEventListener("click", () => {
        const qs = BANK.filter((q) => q.t === key);
        startSession(qs, "theme:" + key);
      });
      list.appendChild(btn);
    });
    show("themes");
  }

  // ---------- Экран вопроса ----------
  function renderQuestion() {
    const item = session.items[session.idx];
    const q = item.q;

    $("#quiz-counter").textContent = (session.idx + 1) + " / " + session.items.length;
    $("#progress-fill").style.width =
      ((session.idx) / session.items.length) * 100 + "%";

    $("#question-theme").textContent = THEMES[q.t] || "";
    $("#question-text").textContent = q.q;

    // Кнопка «на потом»
    const marked = store.markedIds.includes(q.id);
    const mb = $("#mark-btn");
    mb.classList.toggle("marked", marked);
    mb.textContent = (marked ? "★" : "☆") + " На потом";

    // Варианты
    const box = $("#options");
    box.innerHTML = "";
    item.options.forEach((opt, i) => {
      const b = el("button", "option");
      b.innerHTML =
        '<span class="marker">' + String.fromCharCode(65 + i) + "</span><span>" +
        escapeHtml(opt.text) + "</span>";
      b.addEventListener("click", () => onChoose(i));
      box.appendChild(b);
    });

    // Подсказка
    $("#hint-box").hidden = true;
    $("#hint-box").innerHTML = "";
    const hintBtn = $("#hint-btn");
    hintBtn.disabled = false;
    hintBtn.style.visibility = (q.h && q.h.length) ? "visible" : "hidden";

    $("#feedback").hidden = true;

    // Навигация
    $("#prev-btn").disabled = session.idx === 0;
    $("#auto-advance").checked = !!session.autoAdvance;

    // Если вопрос уже был отвечен (вернулись назад) — восстановить состояние
    if (item.answered) {
      restoreAnswered(item);
    } else {
      $("#submit-btn").disabled = item.chosen == null;
      $("#submit-btn").textContent = "Ответить";
    }
    // восстановить открытые подсказки
    if (item.hintLevel > 0) renderHints(item, true);
  }

  function onChoose(i) {
    const item = session.items[session.idx];
    if (item.answered) return;
    item.chosen = i;
    [...$("#options").children].forEach((c, idx) =>
      c.classList.toggle("selected", idx === i)
    );
    $("#submit-btn").disabled = false;
  }

  function submitAnswer() {
    const item = session.items[session.idx];
    if (item.answered || item.chosen == null) return;
    item.answered = true;

    const isCorrect = item.chosen === item.correctIndex;
    lockOptions(item, isCorrect);
    recordAnswer(item.q, isCorrect);
    showFeedback(item, isCorrect);

    $("#submit-btn").textContent = isLast() ? "Завершить" : "Далее ›";
    $("#submit-btn").disabled = false;

    if (session.autoAdvance) {
      setTimeout(() => { if (item.answered) goNext(); }, isCorrect ? 900 : 2200);
    }
  }

  function restoreAnswered(item) {
    // отметить выбранный и заблокировать
    [...$("#options").children].forEach((c, idx) => {
      if (idx === item.chosen) c.classList.add("selected");
    });
    lockOptions(item, item.chosen === item.correctIndex);
    showFeedback(item, item.chosen === item.correctIndex);
    $("#submit-btn").textContent = isLast() ? "Завершить" : "Далее ›";
    $("#submit-btn").disabled = false;
  }

  function lockOptions(item, isCorrect) {
    [...$("#options").children].forEach((c, idx) => {
      c.classList.add("locked");
      c.classList.remove("selected");
      if (idx === item.correctIndex) c.classList.add("correct");
      else if (idx === item.chosen) c.classList.add("wrong");
    });
  }

  function showFeedback(item, isCorrect) {
    const fb = $("#feedback");
    fb.hidden = false;
    fb.className = "feedback " + (isCorrect ? "good" : "bad");
    const correctText = item.options[item.correctIndex].text;
    let html = '<p class="fb-title">' + (isCorrect ? "✓ Верно" : "✗ Неверно") + "</p>";
    if (!isCorrect) {
      html += '<p class="fb-correct">Правильный ответ: <b>' + escapeHtml(correctText) + "</b></p>";
    }
    if (item.q.e) html += "<p>" + escapeHtml(item.q.e) + "</p>";
    fb.innerHTML = html;
  }

  // ---------- Подсказки (прогрессивные) ----------
  function openHint() {
    const item = session.items[session.idx];
    const hints = item.q.h || [];
    if (item.hintLevel < hints.length) item.hintLevel++;
    renderHints(item, false);
  }

  function renderHints(item, restore) {
    const hints = item.q.h || [];
    if (!restore && item.hintLevel === 0) return;
    const box = $("#hint-box");
    box.hidden = false;
    const labels = ["Наводка", "Ключевая фраза", "Фрагмент ответа"];
    let html = "";
    for (let i = 0; i < item.hintLevel; i++) {
      html +=
        '<p class="hint-step"><span class="hint-label">' +
        (labels[i] || "Подсказка") + ":</span> " + escapeHtml(hints[i]) + "</p>";
    }
    box.innerHTML = html;
    const btn = $("#hint-btn");
    if (item.hintLevel >= hints.length) {
      btn.disabled = true;
      btn.textContent = "💡 Подсказок больше нет";
    } else {
      btn.disabled = false;
      btn.textContent = item.hintLevel === 0 ? "💡 Подсказка" : "💡 Ещё подсказка";
    }
  }

  // ---------- Запись результата вопроса ----------
  function recordAnswer(q, isCorrect) {
    // тема-статистика (по последнему ответу в сессии накапливаем грубо)
    const st = store.themeStats[q.t] || { correct: 0, total: 0 };
    st.total++;
    if (isCorrect) st.correct++;
    store.themeStats[q.t] = st;

    if (isCorrect) {
      if (!store.correctIds.includes(q.id)) store.correctIds.push(q.id);
    }
    save();
  }

  // ---------- Навигация внутри теста ----------
  function isLast() { return session.idx === session.items.length - 1; }

  function goNext() {
    if (isLast()) { finish(); return; }
    session.idx++;
    renderQuestion();
  }
  function goPrev() {
    if (session.idx === 0) return;
    session.idx--;
    renderQuestion();
  }
  function onSubmitBtn() {
    const item = session.items[session.idx];
    if (!item.answered) submitAnswer();
    else goNext();
  }

  function toggleMark() {
    const q = session.items[session.idx].q;
    const i = store.markedIds.indexOf(q.id);
    if (i >= 0) store.markedIds.splice(i, 1);
    else store.markedIds.push(q.id);
    save();
    const marked = store.markedIds.includes(q.id);
    const mb = $("#mark-btn");
    mb.classList.toggle("marked", marked);
    mb.textContent = (marked ? "★" : "☆") + " На потом";
  }

  // ---------- Завершение и результат ----------
  function finish() {
    const items = session.items;
    const total = items.length;
    const correct = items.filter((it) => it.answered && it.chosen === it.correctIndex).length;
    const pct = Math.round((correct / total) * 100);

    // Список ошибок текущего прохождения
    const wrongIds = items
      .filter((it) => !(it.answered && it.chosen === it.correctIndex))
      .map((it) => it.q.id);

    store.wrongIds = wrongIds;
    store.attempts++;
    store.best = Math.max(store.best, pct);
    store.lastDate = new Date().toLocaleDateString("ru-RU");
    // Если вопрос пройден верно — убрать из «вечного» списка ошибок-неучей нет нужды; correctIds уже копится
    save();

    renderResult(correct, total, pct, items);
    show("result");
  }

  function renderResult(correct, total, pct, items) {
    $("#score-percent").textContent = pct + "%";
    const ring = $("#score-ring");
    const col = pct >= 80 ? "var(--ok)" : pct >= 50 ? "var(--warn)" : "var(--bad)";
    ring.style.background =
      "conic-gradient(" + col + " " + pct + "%, var(--line) " + pct + "% 100%)";
    ring.style.boxShadow = "var(--shadow)";
    // внутренний белый круг
    ring.style.position = "relative";

    $("#score-detail").innerHTML =
      "Правильно: <b style='color:var(--ok)'>" + correct + "</b> · " +
      "Ошибок: <b style='color:var(--bad)'>" + (total - correct) + "</b> из " + total;

    const isBest = pct >= store.best;
    $("#score-best").textContent =
      "Лучший результат: " + store.best + "%" + (isBest && pct === store.best ? " (новый рекорд!)" : "");

    setBadge("#res-badge-errors", store.wrongIds.length);
    setBadge("#res-badge-marked", store.markedIds.length);

    // Списки: ошибки и отмеченные
    const wrap = $("#result-lists");
    wrap.innerHTML = "";

    const wrongItems = items.filter((it) => !(it.chosen === it.correctIndex));
    wrap.appendChild(buildListBlock("Разбор ошибок", wrongItems, "err"));

    const markedItems = items.filter((it) => store.markedIds.includes(it.q.id));
    wrap.appendChild(buildListBlock("Отмеченные вопросы", markedItems, "mark"));
  }

  function buildListBlock(title, items, kind) {
    const block = el("div", "list-block");
    block.appendChild(el("h3", null, title + (items.length ? " (" + items.length + ")" : "")));
    if (!items.length) {
      block.appendChild(el("p", "empty-note", "Нет вопросов в этом списке."));
      return block;
    }
    items.forEach((it) => {
      const card = el("div", "review-item" + (kind === "mark" ? " mark" : ""));
      const yourText = it.chosen != null ? it.options[it.chosen].text : "— нет ответа —";
      const correctText = it.options[it.correctIndex].text;
      let html = '<p class="ri-q">' + escapeHtml(it.q.q) + "</p>";
      if (kind === "err") {
        html += '<p class="ri-a">Ваш ответ: <b>' + escapeHtml(yourText) + "</b></p>";
        html += '<p class="ri-a ri-ok">Верно: <b>' + escapeHtml(correctText) + "</b></p>";
      } else {
        html += '<p class="ri-a ri-ok">Ответ: <b>' + escapeHtml(correctText) + "</b></p>";
      }
      if (it.q.e) html += '<p class="ri-a">' + escapeHtml(it.q.e) + "</p>";
      card.innerHTML = html;
      block.appendChild(card);
    });
    return block;
  }

  // ---------- Режимы запуска ----------
  function startFull() { startSession(BANK, "full"); }
  function startRandom() { startSession(BANK, "random"); }
  function startCards() {
    // Карточки = полный тест с включённым автопереходом
    startSession(BANK, "cards");
    if (session) { session.autoAdvance = true; $("#auto-advance").checked = true; }
  }
  function startErrors() {
    const qs = BANK.filter((q) => store.wrongIds.includes(q.id));
    if (!qs.length) { alert("Список ошибок пуст. Сначала пройдите тест."); return; }
    startSession(qs, "errors");
  }
  function startMarked() {
    const qs = BANK.filter((q) => store.markedIds.includes(q.id));
    if (!qs.length) { alert("Нет отмеченных вопросов. Отметьте их кнопкой «На потом»."); return; }
    startSession(qs, "marked");
  }

  // ---------- Экспорт / сброс ----------
  function exportJSON() {
    const data = JSON.stringify(BANK, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diploma-questions.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetProgress() {
    if (!confirm("Сбросить весь прогресс: ошибки, отметки, статистику и рекорд?")) return;
    store = defaultStore();
    save();
    renderHome();
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---------- Делегирование событий ----------
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-action]");
    if (!t) return;
    const a = t.dataset.action;
    switch (a) {
      case "start-full": startFull(); break;
      case "open-themes": renderThemes(); break;
      case "start-cards": startCards(); break;
      case "start-errors": startErrors(); break;
      case "start-marked": startMarked(); break;
      case "export": exportJSON(); break;
      case "reset": resetProgress(); break;
      case "home": show("home"); break;
      case "toggle-mark": toggleMark(); break;
      case "hint": openHint(); break;
      case "submit": onSubmitBtn(); break;
      case "prev": goPrev(); break;
      case "next": goNext(); break;
      case "retake": startFull(); break;
      case "result-errors": startErrors(); break;
      case "result-marked": startMarked(); break;
      case "result-random": startRandom(); break;
    }
  });

  // Автопереход — глобальная настройка сессии
  document.addEventListener("change", (e) => {
    if (e.target.id === "auto-advance") {
      if (session) session.autoAdvance = e.target.checked;
    }
  });

  // ---------- Инициализация ----------
  show("home");
})();

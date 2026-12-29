(function () {
  "use strict";

  var HC = (window.HebrewClass = window.HebrewClass || {});
  var config = HC.config || {};

  // A4 at 96 dpi, matching .page in styles.css.
  var PAGE_W = 794;
  var PAGE_H = 1123;
  var PAGE_PAD = 34;
  var MAX_FONT = 15;
  var MIN_FONT = 7;
  // Below this the sheet moves onto more pages (up to MAX_PAGES) instead of shrinking further.
  var READABLE_FONT = 10;
  var MAX_PAGES = 3;

  // Each lesson has QUIZ_SETS sets of up to QUIZ_COUNT short quizzes, each set
  // followed by a timed Advanced Quiz. A short quiz is CHOICES_PER_QUIZ
  // multiple-choice questions, then one matching round that counts as one question.
  var QUIZ_SETS = 2;
  var QUIZ_COUNT = 5;
  var CHOICES_PER_QUIZ = 4;
  var PAIRS_PER_QUIZ = 4;

  // Recent activity on the Teacher page shows this many lines, and this many more per "Show more".
  var ACTIVITY_PAGE = 15;

  // Vowel points and other marks, but not maqaf (U+05BE) or sof pasuq (U+05C3).
  var NIQQUD = /[֑-ׇֽֿׁׂׅׄ]/g;

  var lessons = [];

  var signedInStudent = readStudent();

  var state = {
    route: { view: "home" },
    lessonId: null,   // the lesson last opened; Self study and Live class follow it
    niqqud: readSetting("hebrewClass.niqqud", "1") !== "0",
    showTr: readSetting("hebrewClass.transliteration", "1") !== "0", // transliteration on the quiz answers
    student: signedInStudent,          // { name, token } once signed in; token is empty without a PIN
    studentName: signedInStudent ? signedInStudent.name : "",
    // forgot: the "Forgot your PIN?" steps while open; choose: choosing a PIN after a temporary one;
    // intro: the intro video, shown on the sign-in page in the app
    // name, email: what's typed in the sign-in form, kept in memory only
    auth: { busy: false, error: "", forgot: null, choose: null, intro: false, name: "", email: "", google: null },
    quiz: null,       // the quiz being taken; null shows the list of quizzes
    quizDone: {},     // best score per "lessonId|quiz number" since the page was opened
    cards: null,
    wotd: null,
    wotdDay: null,      // the Word of the day chosen: today's, or one from the past week
    wotdPractised: {},  // words practised since the page opened, by "day|student"
    say: { text: "", busy: false, error: "", result: null, listening: false },
    // privateOk: the script can keep a suggestion for the teacher only; onlyTeacher: the student chose that.
    suggestions: { items: null, loading: false, error: "", sending: false, sendError: "", saving: "", privateOk: false, onlyTeacher: false },
    report: { data: null, loading: false, error: "" },
    deletion: { busy: false, error: "", done: false }, // Delete my account, on My progress
    // The championship board on the Lessons page. off: the Google script is from before the board.
    // meOpen/howOpen: which parts of the board are opened, kept when the board refreshes
    board: { data: null, loading: false, off: false, at: 0, again: false, meOpen: false, howOpen: false },
    loadErrors: [],
    // The teacher's Lessons page: the weekly plan with the approval of each week.
    // statuses: { "YYYY-MM-DD": "Approved" | "Awaiting approval" } from the Google script;
    // off: an older script without the plan; busy: the Sunday being saved;
    // future: "Show future lessons" ticked; show: "all", "approved" or "awaiting".
    plan: { statuses: null, loading: false, off: false, error: "", busy: "", future: true, show: "all" },
    // The signed-in student's own invite code, for their Share link. off: an
    // older Google script, or a name it doesn't know, so the plain link.
    invite: { code: "", forKey: "", loading: false, off: false },
    teacher: {
      passcode: readSetting("hebrewClass.teacherPasscode", ""),
      results: null,
      practice: [],
      students: [],
      signIns: null,  // null: a Google script from before the sign-in log
      classes: null,  // the latest live class joins; null as for signIns
      classNames: null, // everyone who ever joined a live class; null: use the names in classes
      activityKind: "all",     // the Recent activity filter
      activityOpen: null,      // the Recent activity number whose names are listed
      activityShown: ACTIVITY_PAGE,
      countryOpen: null,       // the Where students are country whose names are listed
      loading: false,
      error: "",
      updatedAt: null,
      selected: null,
      week: 0,        // 0 is this week, -1 last week…
      report: null,   // the student whose full report is open
      board: null,    // everyone's points, to hide or show names on the championship board
      boardLoading: false,
      boardOff: false,
      boardBusy: "",  // the name being hidden or shown
      boardError: ""
    }
  };

  var REFRESH_MS = 30000;

  /* ---------- Storage (per-browser conveniences only) ---------- */

  function readSetting(key, fallback) {
    try {
      var value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (e) {
      return fallback;
    }
  }

  function writeSetting(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  function removeSetting(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ---------- Interface language ----------
     English, Spanish, (Brazilian) Portuguese, French or Russian, chosen on each browser
     with the menu in the top bar. lang/es.js, lang/pt.js, lang/fr.js and lang/ru.js
     have the text in each language for each English text; anything missing
     there shows in English. Hebrew is still what's taught: in another language,
     a lesson's meanings, titles and notes come from its "es", "pt", "fr" or "ru"
     parts. In Russian the transliteration is in Cyrillic too (trOf). */

  var LANGUAGES = [
    { code: "en", name: "English", locale: undefined, speech: "en-US" },
    { code: "es", name: "Español", locale: "es", speech: "es-MX", english: "Spanish" },
    { code: "pt", name: "Português", locale: "pt-BR", speech: "pt-BR", english: "Portuguese" },
    { code: "fr", name: "Français", locale: "fr-FR", speech: "fr-FR", english: "French" },
    { code: "ru", name: "Русский", locale: "ru-RU", speech: "ru-RU", english: "Russian" }
  ];

  function language(code) {
    for (var i = 0; i < LANGUAGES.length; i++) if (LANGUAGES[i].code === code) return LANGUAGES[i];
    return null;
  }

  // English until someone chooses another language on this browser.
  var uiLang = language(readSetting("hebrewClass.lang", "")) ? readSetting("hebrewClass.lang", "") : "en";
  var missingText = {};
  setPageLanguage(uiLang);

  // The page's language, for the browser. In Spanish or Portuguese the whole
  // page is marked not to be translated, as the teacher asked: the student
  // chose that language, so Chrome shouldn't offer to turn it into English.
  // In English, Chrome may still translate the interface, but never Hebrew or
  // transliteration (el() and mixed() mark them).
  function setPageLanguage(code) {
    var root = document.documentElement;
    var keep = code !== "en";
    root.lang = code;
    if (keep) root.setAttribute("translate", "no");
    else root.removeAttribute("translate");
    root.classList.toggle("notranslate", keep); // the same, for older Chrome
  }

  // The interface text in the chosen language; {name} is filled in from vars.
  // "Live class|menu" is "Live class" in English, with its own Spanish and
  // Portuguese (shorter ones, for the top menu to fit across a phone).
  // A translation given as a list is a word with several plural forms
  // (Russian "[1 балл, 2 балла, 5 баллов]"): the form for the number {n} is used.
  function t(text, vars) {
    var out = text.split("|")[0];
    if (uiLang !== "en") {
      var table = (HC.text && HC.text[uiLang]) || {};
      if (Object.prototype.hasOwnProperty.call(table, text)) out = table[text];
      else if (config.testing && !missingText[uiLang + text]) {
        missingText[uiLang + text] = true;
        console.warn("No " + language(uiLang).english + " yet for: " + text); // on localhost only, to catch new text
      }
      if (Array.isArray(out)) out = pluralForm(out, vars && vars.n);
    }
    return vars ? out.replace(/\{(\w+)\}/g, function (m, key) { return key in vars ? String(vars[key]) : m; }) : out;
  }

  // Russian plural forms: [one, few, many], e.g. ["{n} балл", "{n} балла", "{n} баллов"].
  function pluralForm(forms, n) {
    var kind = "many";
    try { kind = new Intl.PluralRules(dateLocale() || "en").select(Number(n) || 0); } catch (e) { /* very old browser */ }
    return forms[{ one: 0, few: 1, many: 2 }[kind]] || forms[1] || forms[0];
  }

  // Dates: the browser's own format in English; Spanish or Brazilian month and day names.
  function dateLocale() {
    return language(uiLang).locale;
  }

  function setLanguage(code) {
    if (code === uiLang || !language(code)) return;
    uiLang = code;
    writeSetting("hebrewClass.lang", code);
    setPageLanguage(code);
    stopListening(); // How to say listens for the language chosen
    render();
  }

  // The language menu in the top bar, there before and after signing in.
  function languageMenu() {
    return el("select", {
      class: "lang-select",
      "aria-label": "Language / Idioma",
      title: "Language / Idioma",
      onchange: function (e) { setLanguage(e.target.value); }
    }, LANGUAGES.map(function (l) {
      return el("option", { value: l.code, selected: l.code === uiLang, text: l.name });
    }));
  }

  // A student's email and live class are kept only while they're signed in, so
  // a shared computer opens on an empty sign-in form.
  function forgetSavedPerson() {
    removeSetting("hebrewClass.liveEmail");
    removeSetting("hebrewClass.liveSession");
    removeSetting("hebrewClass.liveName");
  }

  removeSetting("hebrewClass.studentName"); // earlier versions kept the last name typed, even after signing out
  if (!signedInStudent) forgetSavedPerson();

  // The student signed in on this browser, if any.
  function readStudent() {
    try {
      var saved = JSON.parse(readSetting("hebrewClass.student", "null"));
      return saved && saved.name ? { name: String(saved.name), token: String(saved.token || "") } : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- Lessons ---------- */

  HC.addLesson = function (raw) {
    lessons.push(normalizeLesson(raw));
  };

  // Rows are ["English", "translit", "Hebrew"], or for male/female forms
  // ["English (m/f)", ["translit m", "translit f"], ["Hebrew m", "Hebrew f"]].
  // A fourth item is the meaning in Spanish, a fifth in Portuguese, a sixth in
  // French, a seventh in Russian (fr: { … } and ru: { … } on the lesson and its
  // sections, like es and pt). An eighth item, for a phrase that can be shown
  // as a picture, is that picture: one emoji (or a few), for the picture
  // questions (see pictureRows). A lesson and
  // each of its sections can have es: { title, subtitle, notes, explanation }
  // in Spanish, and pt: { … } in Portuguese. A lesson's picture is
  // { src, title, width, height } (es: { picture } for its Spanish copy, and so on).
  function normalizeLesson(raw) {
    var forms = [];
    var sections = (raw.sections || []).map(function (section, si) {
      return {
        title: section.title,
        explanation: section.explanation || "",
        es: section.es || {},
        pt: section.pt || {},
        fr: section.fr || {},
        ru: section.ru || {},
        rows: (section.rows || []).map(function (r, ri) {
          var row = { id: si + "-" + ri, en: r[0], es: r[3] || "", pt: r[4] || "", fr: r[5] || "", ru: r[6] || "", picture: r[7] || "", forms: [] };
          var tr = r[1];
          var he = r[2];
          if (Array.isArray(he)) {
            he.forEach(function (h, i) {
              row.forms.push({
                g: i === 0 ? "m" : "f",
                tr: Array.isArray(tr) ? tr[i] || "" : tr,
                he: h,
                row: row
              });
            });
          } else {
            row.forms.push({ g: "", tr: tr, he: he, row: row });
          }
          forms = forms.concat(row.forms);
          return row;
        })
      };
    });
    return {
      id: raw.id,
      date: raw.date || "",
      title: raw.title || "Untitled lesson",
      subtitle: raw.subtitle || "",
      video: raw.video || "",
      videoTitle: raw.videoTitle || "",
      notes: raw.notes || "",
      picture: raw.picture || null,
      es: raw.es || {},
      pt: raw.pt || {},
      fr: raw.fr || {},
      ru: raw.ru || {},
      sections: sections,
      forms: forms
    };
  }

  function loadLessons(done) {
    var files = HC.lessonFiles || [];
    var pending = files.length;
    if (!pending) { done(); return; }
    files.forEach(function (name) {
      var script = document.createElement("script");
      script.src = "lessons/" + name + ".js";
      script.onload = script.onerror = function (event) {
        if (event.type === "error") state.loadErrors.push(name);
        pending -= 1;
        if (pending === 0) {
          // Scripts can finish in any order; newest lesson first.
          lessons.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
          // The oldest lesson is Lesson 1.
          lessons.forEach(function (lesson, i) {
            lesson.number = lessons.length - i;
          });
          done();
        }
      };
      document.body.appendChild(script);
    });
  }

  function findLesson(id) {
    for (var i = 0; i < lessons.length; i++) {
      if (lessons[i].id === id) return lessons[i];
    }
    return null;
  }

  // Each Sunday the lesson dated that day appears for students by itself, as
  // the teacher asked: lessons are written and pushed ahead, and stay hidden
  // from students until their date (whether or not the teacher approved them;
  // the approval is for the teacher's own records). Lessons dated before
  // PLAN_FROM were published by hand and stay shown. The teacher sees them all.
  var PLAN_FROM = "2026-12-13";

  function isReleased(lesson) {
    return !lesson.date || lesson.date < PLAN_FROM || lesson.date <= dayKey(new Date());
  }

  // The lessons students can open, newest first.
  function releasedLessons() {
    return lessons.filter(isReleased);
  }

  // The Self study lists: every lesson for the teacher.
  function shownLessons() {
    return isTeacher() ? lessons : releasedLessons();
  }

  // A lesson's or section's title, subtitle, notes or explanation in the
  // interface language, when the lesson file has it in that language.
  function localText(item, field) {
    var own = uiLang !== "en" && item[uiLang];
    var text = own && own[field];
    // A Russian note or explanation writes Hebrew words in the Latin
    // transliteration, like the English; they show in Cyrillic.
    if (text && uiLang === "ru" && typeof text === "string") return cyrillic(text);
    return text || item[field];
  }

  // A phrase's meaning in the interface language (or the one asked for), when
  // the row has it; otherwise its English. A meaning given as [male, female]
  // (where the Spanish or Portuguese itself changes) shows both: "a / b".
  function meaning(row, code) {
    code = code || uiLang;
    var own = code !== "en" && row[code];
    return (Array.isArray(own) ? own.join(" / ") : own) || row.en;
  }

  // "Lesson 2 – Small Talk"
  function lessonName(lesson) {
    return t("Lesson {n} – {title}", { n: lesson.number, title: localText(lesson, "title") });
  }

  /* ---------- Helpers ---------- */

  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "text") node.textContent = value;
        else if (key === "class") node.className = value;
        else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : value);
      });
      // Hebrew is never translated: Chrome's Translate would turn the lesson's
      // Hebrew into the student's own language.
      if (props.lang === "he" && !("translate" in props)) node.setAttribute("translate", "no");
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  function heb(text) {
    return state.niqqud ? text : text.replace(NIQQUD, "");
  }

  // Text that mixes English or Spanish with Hebrew (a section title, say):
  // each run of Hebrew goes in a plain span marked not to be translated, so
  // the browser can translate the rest. It looks exactly the same.
  var HEBREW_RUN = /[֐-׿יִ-ﭏ]+(?:[\s'"׳״.,!?־-]+[֐-׿יִ-ﭏ]+)*/g;

  function mixed(text) {
    text = String(text || "");
    var nodes = [];
    var last = 0;
    var m;
    HEBREW_RUN.lastIndex = 0;
    while ((m = HEBREW_RUN.exec(text))) {
      if (m.index > last) nodes.push(text.slice(last, m.index));
      nodes.push(el("span", { translate: "no", text: m[0] }));
      last = m.index + m[0].length;
    }
    if (last < text.length) nodes.push(text.slice(last));
    return nodes;
  }

  function plain(text) {
    return text.replace(NIQQUD, "").trim();
  }

  /* ---------- Speech (the browser's built-in Hebrew voice) ---------- */

  var speech = window.speechSynthesis || null;

  function hebrewVoice() {
    var voices = speech ? speech.getVoices() : [];
    var he = voices.filter(function (v) { return /^(he|iw)\b/i.test(v.lang); });
    // Prefer the higher-quality online/natural voices when there is a choice.
    he.sort(function (a, b) { return voiceScore(b) - voiceScore(a); });
    return he[0] || null;
  }

  function voiceScore(v) {
    return (/natural|online|google/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  }

  // "מָה נִשְׁמַע? / מָה קוֹרֶה?" reads as two phrases; "קוֹרְאִים לִי..." drops the dots.
  function speakableText(text) {
    return text.replace(/\s*\/\s*/g, ", ").replace(/\.{2,}|…/g, " ").trim();
  }

  // Uses the device's Hebrew voice when it has one; otherwise plays Google's
  // Hebrew text-to-speech audio (only the phrase text is sent).
  function speak(texts) {
    texts = [].concat(texts).map(speakableText);
    stopSpeaking();
    var voice = hebrewVoice();
    if (voice) {
      texts.forEach(function (text) {
        var u = new SpeechSynthesisUtterance(text);
        u.lang = "he-IL";
        u.voice = voice;
        u.rate = 0.85;
        speech.speak(u);
      });
    } else {
      playOnline(texts, 0);
    }
  }

  var currentAudio = null;

  function stopSpeaking() {
    if (speech) speech.cancel();
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
  }

  function playOnline(texts, i) {
    if (i >= texts.length) return;
    var audio = new Audio(TTS_URL + encodeURIComponent(texts[i]));
    currentAudio = audio;
    audio.playbackRate = 0.9;
    audio.onended = function () { if (currentAudio === audio) playOnline(texts, i + 1); };
    audio.onerror = function () { if (currentAudio === audio) warnNoVoice(); };
    var played = audio.play();
    if (played && played.catch) played.catch(function () { if (currentAudio === audio) warnNoVoice(); });
  }

  var TTS_URL = "https://translate.google.com/translate_tts?ie=UTF-8&tl=iw&client=tw-ob&q=";

  function warnNoVoice() {
    var message = t("Couldn't play the sound. Check your internet connection and volume, or open the site in Microsoft Edge or on a phone.");
    var old = document.getElementById("speech-toast");
    if (old) old.remove();
    var toast = el("div", { class: "toast no-print", id: "speech-toast", role: "status", text: message });
    document.body.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 6000);
  }

  if (speech) {
    speech.getVoices();
    if ("onvoiceschanged" in speech) speech.onvoiceschanged = function () { speech.getVoices(); };
  }

  var SVG_NS = "http://www.w3.org/2000/svg";

  // A 24×24 line icon; the first path is filled in.
  function lineIcon(paths) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    paths.forEach(function (d, i) {
      var p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      if (i === 0) p.setAttribute("class", "fill");
      svg.appendChild(p);
    });
    return svg;
  }

  // The arrow on a button that opens a list (no filled part).
  function chevronIcon() {
    var svg = lineIcon([]);
    var p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", "M6 9l6 6 6-6");
    svg.appendChild(p);
    svg.setAttribute("class", "subtab-caret");
    return svg;
  }

  function speakerIcon() {
    return lineIcon(["M4 9h4l5-4v14l-5-4H4z", "M16 8.5a4.5 4.5 0 0 1 0 7", "M18.5 6a8 8 0 0 1 0 12"]);
  }

  function micIcon() {
    return lineIcon(["M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M5.5 11a6.5 6.5 0 0 0 13 0", "M12 17.5V21", "M8.5 21h7"]);
  }

  // texts: one Hebrew string, or several (male and female forms) read one after another.
  function speakButton(texts, extraClass) {
    var btn = el("button", {
      class: "speak-btn no-print" + (extraClass ? " " + extraClass : ""),
      type: "button",
      title: t("Listen"),
      "aria-label": t("Listen to the Hebrew"),
      onclick: function (e) { e.stopPropagation(); speak(texts); }
    });
    btn.appendChild(speakerIcon());
    return btn;
  }

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "";
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" });
  }

  // A row's gender marks: "(to m/f)" for talking to a man or a woman (in
  // Spanish "(a él/ella)", in Portuguese "(para ele/ela)", in French "(à lui/elle)"),
  // and "(m/f)" for a male or female speaker.
  var TO_MARK = /\s*\((?:to m\/f|a él\/ella|para ele\/ela|à lui\/elle|ему\/ей)\)/;
  var MF_MARK = /\s*\((?:m\/f|м\/ж)\)/; // in Russian (м/ж)
  var GENDER_WORDS = {
    en: { toM: "(to a man)", toF: "(to a woman)", m: "(male)", f: "(female)" },
    es: { toM: "(a un hombre)", toF: "(a una mujer)", m: "(hombre)", f: "(mujer)" },
    pt: { toM: "(para um homem)", toF: "(para uma mulher)", m: "(homem)", f: "(mulher)" },
    fr: { toM: "(à un homme)", toF: "(à une femme)", m: "(homme)", f: "(femme)" },
    ru: { toM: "(мужчине)", toF: "(женщине)", m: "(мужчина)", f: "(женщина)" }
  };

  // The prompt for one form, in the interface language or the one asked for
  // (quiz misses are saved in English for the teacher), making the gender
  // explicit. In Spanish or Portuguese, "cansado/a" becomes "cansado" or "cansada";
  // in French, "fatigué/e" becomes "fatigué" or "fatiguée"; in Russian, "устал/а"
  // becomes "устал" or "устала".
  function promptFor(form, code) {
    code = language(code) ? code : uiLang;
    var row = form.row;
    var text = meaning(row, code);
    if (!form.g) return text;
    var male = form.g === "m";
    if (code !== "en" && Array.isArray(row[code])) text = row[code][male ? 0 : 1] || text;
    var words = GENDER_WORDS[code];
    if (code !== "en" && row[code]) {
      text = code === "ru"
        ? text.replace(/([А-Яа-яЁё]+)\/а(?![А-Яа-яЁё])/g, function (m, word) { return male ? word : word + "а"; })
        : code === "fr"
        ? text.replace(/([A-Za-zÀ-ÖØ-öø-ÿ]+)\/e(?![A-Za-zÀ-ÖØ-öø-ÿ])/g, function (m, word) { return male ? word : word + "e"; })
        : text.replace(/([A-Za-zÀ-ÖØ-öø-ÿ]+)\/a(?![A-Za-zÀ-ÖØ-öø-ÿ])/g, function (m, word) {
            return male ? word : /o$/.test(word) ? word.slice(0, -1) + "a" : word + "a";
          });
    }
    if (TO_MARK.test(row.en)) {
      var to = male ? words.toM : words.toF;
      return TO_MARK.test(text) ? text.replace(TO_MARK, " " + to) : text + " " + to;
    }
    var who = male ? words.m : words.f;
    return MF_MARK.test(text) ? text.replace(MF_MARK, " " + who) : text + " " + who;
  }

  // A form's transliteration as shown: in Russian in Cyrillic, made from the
  // Latin one (cyrillic() below), otherwise in Latin letters.
  function trOf(form) {
    if (uiLang === "ru" && form.tr) return cyrillic(form.tr);
    return form.tr;
  }

  // The lessons' Latin transliteration in Cyrillic, in the usual style of
  // Russian-language Hebrew courses: "ch"/"kh" (ח, כ) → х, "sh" → ш,
  // "ts"/"tz" → ц, "h" (ה) → һ (Russian has no h of its own; silent at the end
  // of a word), "e" at the start of a word or after a vowel → э, "y" + vowel →
  // я, йо, ю, е, йи (after a consonant but h: ья, ьо, ью, ье, ьи), "i" after a vowel
  // → й ("Beit" → "Бейт"), and the apostrophe between vowels left out:
  // "Ha-kol be-seder" → "Һа-кол бе-седер". Every Latin word in the text is
  // converted, except inside [square brackets] ("[X]"); anything else is kept.
  var CYRILLIC = { a: "а", b: "б", c: "к", d: "д", f: "ф", g: "г", i: "и", j: "дж", k: "к", l: "л", m: "м",
    n: "н", o: "о", p: "п", q: "к", r: "р", s: "с", t: "т", u: "у", v: "в", w: "в", x: "кс", z: "з" };
  var CYRILLIC_Y = { a: "я", o: "йо", u: "ю", e: "е", i: "йи" };
  var CYRILLIC_SOFT_Y = { a: "ья", o: "ьо", u: "ью", e: "ье", i: "ьи" };

  function cyrillic(text) {
    return String(text).split(/(\[[^\]]*\])/).map(function (part) {
      return part.charAt(0) === "[" ? part : part.replace(/[A-Za-z][A-Za-z']*/g, cyrillicWord);
    }).join("");
  }

  function cyrillicWord(word) {
    var lower = word.toLowerCase();
    var out = "";
    var afterH = false;
    var vowel = function (ch) { return !!ch && "aeiou".indexOf(ch) >= 0; };
    for (var i = 0; i < lower.length;) {
      var ch = lower[i], next = lower[i + 1], len = 1, piece;
      var prev = lower[i - 1];
      if ((ch === "c" || ch === "k") && next === "h") { piece = "х"; len = 2; }
      else if (ch === "s" && next === "h") { piece = "ш"; len = 2; }
      else if (ch === "z" && next === "h") { piece = "ж"; len = 2; }
      else if (ch === "t" && (next === "s" || next === "z")) { piece = "ц"; len = 2; }
      else if (ch === "y" && vowel(next)) { piece = (i > 0 && prev !== "'" && !afterH && !vowel(prev) ? CYRILLIC_SOFT_Y : CYRILLIC_Y)[next]; len = 2; }
      else if (ch === "y") piece = "й";
      else if (ch === "i" && vowel(prev) && !vowel(next)) piece = "й";
      else if (ch === "e") piece = i === 0 || vowel(prev) || prev === "'" ? "э" : "е";
      else if (ch === "h") piece = i === lower.length - 1 && vowel(prev) ? "" : "һ";
      else if (ch === "'") piece = "";
      else piece = CYRILLIC[ch] || ch;
      if (piece && word[i] !== ch) piece = piece.charAt(0).toUpperCase() + piece.slice(1);
      afterH = piece === "һ"; // ye after h (ה) stays е, not ье
      out += piece;
      i += len;
    }
    return out;
  }

  // The gender letter after a form's transliteration on the sheet: (m)/(f), in Russian (м)/(ж).
  function genderLetter(g) {
    return uiLang === "ru" ? (g === "m" ? "м" : "ж") : g;
  }

  // A lesson's tabs besides its sheet, as they appear in the address.
  var LESSON_TABS = ["cards", "quiz", "resources", "live"];
  // The ones that sit in the Self study menu.
  var STUDY_TABS = ["cards", "quiz", "resources"];
  // The Self study lesson list that is open ("quiz" or "cards"), so it stays
  // open when the page is drawn again, and whether to put the keyboard on it then.
  var openLessonMenu = null;
  var focusLessonMenu = false;

  function lessonUrl(lesson, tab) {
    return "#/lesson/" + encodeURIComponent(lesson.id) + (LESSON_TABS.indexOf(tab) >= 0 ? "/" + tab : "");
  }

  /* ---------- Routing ---------- */

  function parseHash() {
    var parts = location.hash.replace(/^#\/?/, "").split("/");
    if (parts[0] === "teacher") return { view: "teacher" };
    if (parts[0] === "study") return { view: "study", tab: ["say", "icon", "intro"].indexOf(parts[1]) >= 0 ? parts[1] : "word" };
    if (parts[0] === "suggestions") return { view: "suggestions" };
    if (parts[0] === "progress") return { view: "progress" };
    if (parts[0] === "share") return { view: "share" };
    if (parts[0] === "privacy") return { view: "privacy" };
    if (parts[0] === "guide") return { view: "guide" };
    if (parts[0] === "lesson" && parts[1]) {
      return {
        view: "lesson",
        lessonId: decodeURIComponent(parts[1]),
        tab: LESSON_TABS.indexOf(parts[2]) >= 0 ? parts[2] : "sheet"
      };
    }
    return { view: "home" };
  }

  function rememberLesson() {
    if (state.route.view === "lesson" && findLesson(state.route.lessonId)) state.lessonId = state.route.lessonId;
  }

  // The lesson Self study and Live class are about: the one last opened, or the latest.
  function currentLesson() {
    var chosen = state.lessonId && findLesson(state.lessonId);
    return (chosen && (isTeacher() || isReleased(chosen)) ? chosen : null) || releasedLessons()[0] || null;
  }

  var routedHash = null; // the address onRouteChange last handled

  function onRouteChange() {
    if (location.hash === routedHash) return; // handled already, by goTo
    routedHash = location.hash;
    state.route = parseHash();
    if (state.route.tab !== openLessonMenu) openLessonMenu = null; // only the Quiz or Word by word button keeps its list open on its own page
    rememberLesson();
    details.saved = ""; // "Thank you!" was for the page it was said on
    if (state.quiz && state.quiz.lessonId !== state.route.lessonId) state.quiz = null;
    if (state.cards && state.cards.lessonId !== state.route.lessonId) state.cards = null;
    stopListening();
    if (clearPrint) clearPrint(); // a phone may never say the report finished printing
    loadForRoute();
    render();
    window.scrollTo(0, 0);
    if (focusLessonMenu) {
      focusLessonMenu = false;
      var menu = document.querySelector(".lesson-menu:not([hidden])");
      if (menu) (menu.querySelector("a.current") || menu.querySelector("a")).focus();
    }
    startLivePolling();
  }

  // Opens another page now, not when the browser gets round to it, so nothing
  // draws the old page in between (a live class moving lessons keeps its call).
  function goTo(hash) {
    if (location.hash === hash) return;
    location.hash = hash;
    onRouteChange();
  }

  // Fetch what the current page shows.
  function loadForRoute() {
    var view = state.route.view;
    if (view === "teacher") { loadResults(); loadSuggestions(); }
    if (!signedIn()) return;
    if (view === "home") { loadBoard(); loadPlan(); }
    if (view === "suggestions") loadSuggestions();
    // Ahead of the Share page, so its link is ready (once per browser: it's kept).
    if (state.student) loadInviteCode();
    if (view === "progress") {
      if (isTeacher()) loadResults(); else loadReport();
    }
    // The list of quizzes shows the student's best score on each, and the
    // Word of the day which of the past week's words they've practised.
    if ((onQuizTab() || onWordTab()) && !state.report.data) loadReport();
  }

  /* ---------- Rendering ---------- */

  var PAGE_TITLES = { teacher: "Teacher dashboard", study: "Self study", suggestions: "Suggestions box", progress: "My progress", share: "Share", privacy: "Privacy policy", guide: "How to use the site" };

  function render() {
    var app = document.getElementById("app");
    var view = state.route.view;
    var lesson = view === "lesson" ? findLesson(state.route.lessonId) : null;
    // The reminder's boxes keep the cursor if the page redraws while someone types
    // (the championship board arriving, say).
    var typing = document.activeElement && /^remind-/.test(document.activeElement.id || "") ? document.activeElement : null;
    var caret = typing ? [typing.selectionStart, typing.selectionEnd] : null;
    app.textContent = "";
    renderNav();
    if (view === "teacher") app.appendChild(renderTeacher());
    else if (view === "privacy") app.appendChild(renderPrivacy()); // open to all: Google Play links to it
    else if (view === "guide") app.appendChild(renderGuide()); // open to all: new students read it before signing in
    else if (!signedIn()) app.appendChild(renderSignIn());
    // A student can't open a lesson before its Sunday, except in a live class the teacher moved there.
    else if (view === "lesson") app.appendChild(lesson && (isTeacher() || isReleased(lesson) || state.route.tab === "live") ? renderLesson(lesson) : renderNotFound());
    else if (view === "study") app.appendChild(renderStudy());
    else if (view === "suggestions") app.appendChild(renderSuggestions());
    else if (view === "progress") app.appendChild(isTeacher() ? renderTeacher() : renderMyProgress());
    else if (view === "share") app.appendChild(renderShare());
    else app.appendChild(renderHome());
    var title = lesson ? lessonName(lesson) : PAGE_TITLES[view] && t(PAGE_TITLES[view]);
    document.title = (title ? title + " · " : "") + t("Hebrew Class");
    markTitle();
    fitSheet();
    syncCall();
    var again = typing && document.getElementById(typing.id);
    if (again && again !== document.activeElement) {
      again.focus();
      try { again.setSelectionRange(caret[0], caret[1]); } catch (e) { /* an email box can't say where the cursor is */ }
    }
  }

  /* ---------- Signing in ---------- */

  function isTeacher() {
    return !!state.teacher.passcode;
  }

  function signedIn() {
    return !!state.student || isTeacher();
  }

  // Who a request is from: the student's name, with their token when they have a PIN.
  function asStudent(body) {
    body.name = state.student.name;
    body.token = state.student.token;
    return body;
  }

  function setStudent(name, token) {
    state.student = { name: name, token: token || "" };
    state.deletion = { busy: false, error: "", done: false };
    state.studentName = name;
    writeSetting("hebrewClass.student", JSON.stringify(state.student));
    state.report.data = null;
    state.wotd = null;
    state.invite = { code: "", forKey: "", loading: false, off: false };
    setAddressRef(""); // their own code goes on once it's known
    resetBoard(); // "Your points" belong to whoever is signed in
    forgetSuggestions();
    resetDetails();
  }

  // A suggestion sent only to the teacher stays with whoever sent it: the list
  // is fetched again for the next person signed in on this browser.
  function forgetSuggestions() {
    state.suggestions.items = null;
    state.suggestions.draft = "";
    state.suggestions.onlyTeacher = false;
  }

  function resetBoard() {
    state.board.data = null;
    state.board.at = 0;
  }

  function signOut() {
    state.student = null;
    state.studentName = "";
    writeSetting("hebrewClass.student", "");
    forgetSavedPerson();
    state.auth.name = "";
    state.auth.email = "";
    live.email = "";
    live.joinedSession = "";
    live.joinedAs = "";
    live.joinedThisVisit = false;
    state.report = { data: null, loading: false, error: "" };
    state.quiz = null;
    state.wotd = null;
    state.invite = { code: "", forKey: "", loading: false, off: false };
    setAddressRef(""); // the next person on this browser doesn't get this student's code
    resetBoard();
    forgetSuggestions();
    forgetMyPoints();
    resetDetails();
    var t = state.teacher;
    t.passcode = "";
    t.board = null;
    t.boardError = "";
    t.results = null;
    t.updatedAt = null;
    t.selected = null;
    t.report = null;
    t.error = "";
    writeSetting("hebrewClass.teacherPasscode", "");
    if (location.hash && location.hash !== "#/") location.hash = "#/";
    else render();
  }

  // This device's time zone, so the teacher can see which country each student
  // is in (the Google script works the country out). Sent after signing in, and
  // again when the time zone changes. An older script answers "bad-request",
  // so it tries again on the next visit.
  function sendPlace() {
    if (!state.student || !config.resultsUrl) return;
    var timeZone = "";
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* very old browser */ }
    if (!timeZone) return;
    var sent = studentKey(state.student.name) + "|" + timeZone;
    if (readSetting("hebrewClass.placeSent", "") === sent) return;
    callBackend(asStudent({ action: "place", timeZone: timeZone })).then(function (res) {
      if (res && res.ok && res.saved) writeSetting("hebrewClass.placeSent", sent);
    }, function () { /* offline: next time */ });
  }

  var SIGN_IN_ERRORS = {
    "bad-name": "Please enter your name.",
    "bad-pin": "A PIN is 4 to 8 digits (a temporary PIN from the email is 3).",
    "bad-email": "That email doesn't look right. You can also leave it empty.",
    "pin-needed": "This name is protected by a PIN. Enter the PIN to sign in. Forgot it? Use “Forgot your PIN?” below.",
    "wrong-pin": "That PIN isn't right. Try again, or use “Forgot your PIN?” below.",
    "too-many-tries": "Too many wrong PINs. Wait 10 minutes and try again, or use “Forgot your PIN?” below."
  };

  // newPin: the PIN a student chooses after signing in with a temporary one.
  function signInStudent(name, pin, email, newPin) {
    var auth = state.auth;
    function done(error) {
      auth.busy = false;
      auth.error = error || "";
      if (!error) {
        if (email) {
          live.email = email; // ready for joining the live class
          writeSetting("hebrewClass.liveEmail", email);
        }
        loadForRoute();
        sendPlace();
        countVisitDay();
      }
      render();
    }
    if (!config.resultsUrl) { setStudent(name, ""); done(); return; }
    auth.busy = true;
    auth.error = "";
    render();
    callBackend({ action: "signIn", name: name, pin: pin, email: email, newPin: newPin || "", ref: pendingInvite() }).then(function (res) {
      if (res && res.ok) {
        auth.choose = null;
        removeSetting(INVITE_KEY); // used: the script noted it if this was a first sign-in
        setStudent(res.name || name, res.token);
        done();
      } else if (res && res.error === "choose-pin") {
        // The temporary PIN was right: now the student picks their own.
        auth.choose = { name: name, pin: pin, email: email };
        auth.busy = false;
        auth.error = "";
        render();
      } else if (res && res.error === "bad-request") {
        // A Google script from before sign-in existed: carry on with the name alone.
        removeSetting(INVITE_KEY);
        setStudent(name, "");
        done();
      } else {
        done(t(SIGN_IN_ERRORS[res && res.error] || "Couldn't sign you in. Try again."));
      }
    }, function () {
      done(t("Couldn't reach the class service. Check your connection and try again."));
    });
  }

  /* ---------- Sign in with Google ----------
     As the teacher asked: "Continue with Google" above the name and PIN form,
     when config.googleClientId is set. Google's own button (its script loads
     only on the sign-in page) gives an ID token; the Google script checks it
     and signs in the name with that email. With no name for it yet, the
     student says which name they use in class (and its PIN, if it has one),
     and that name gets the Google email. Google blocks its sign-in inside
     WhatsApp's, Facebook's and Instagram's own browsers, so there the button
     is replaced by a hint to open the page in Chrome or Safari. An older
     script answers "bad-request": then the button goes away. */

  var GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";
  var google = { box: null, lang: "", deleteBox: null, deleteLang: "", loading: false, ready: false, waiting: [], off: false };

  function googleReady() {
    return !!(config.googleClientId && config.resultsUrl && !google.off && /^https?:$/.test(location.protocol));
  }

  function inAppBrowser() {
    return /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|; wv\)/.test(navigator.userAgent);
  }

  // Google's button, drawn once into a box that each render puts back on the page.
  function renderGoogleButton() {
    if (!googleReady()) return null;
    if (inAppBrowser()) {
      return el("p", { class: "notice google-hint", text: t("To sign in with Google, open this page in Chrome or Safari.") });
    }
    if (!google.box) google.box = el("div", { class: "google-button" });
    if (google.lang !== uiLang) {
      google.lang = uiLang;
      google.box.textContent = "";
      drawGoogleButton();
    }
    return el("div", { class: "google-signin" }, [
      google.box,
      el("p", { class: "google-or", text: t("or sign in with your name") })
    ]);
  }

  function drawGoogleButton() {
    drawGoogleInto(google.box);
  }

  function drawGoogleInto(box) {
    withGoogle(function (id) {
      id.renderButton(box, { theme: "outline", size: "large", shape: "pill", text: "continue_with", locale: uiLang, width: 280 });
    });
  }

  // Loads Google's script once and sets it up, then calls then(google.accounts.id).
  function withGoogle(then) {
    var id = window.google && window.google.accounts && window.google.accounts.id;
    if (id) {
      if (!google.ready) {
        id.initialize({ client_id: config.googleClientId, callback: onGoogleAnyCredential, ux_mode: "popup", cancel_on_tap_outside: true });
        google.ready = true;
      }
      then(id);
      return;
    }
    google.waiting.push(then);
    if (google.loading) return;
    google.loading = true;
    var script = document.createElement("script");
    script.src = GOOGLE_SCRIPT;
    script.async = true;
    script.onload = function () {
      google.loading = false;
      var waiting = google.waiting;
      google.waiting = [];
      waiting.forEach(withGoogle);
    };
    script.onerror = function () { // offline: tried again at the next render
      google.loading = false;
      google.waiting = [];
      google.lang = "";
      google.deleteLang = "";
    };
    document.head.appendChild(script);
  }

  // Google has one answer for the whole page: signed in, it can only be the
  // Delete my account button on My progress.
  function onGoogleAnyCredential(response) {
    if (state.student) onDeleteCredential(response);
    else onGoogleCredential(response);
  }

  var GOOGLE_ERRORS = {
    "google-failed": "Google sign-in didn't work. Try again, or sign in with your name.",
    "pin-needed": "This name has a PIN. Type it once, so we know the name is yours.",
    "wrong-pin": "That PIN isn't right. Try again.",
    "choose-pin": "Your name has a temporary PIN. Sign in with your name and PIN once, then Google sign-in will work."
  };

  function onGoogleCredential(response) {
    var auth = state.auth;
    auth.error = "";
    auth.google = null;
    sendGoogleSignIn({ credential: response && response.credential || "" });
  }

  // link: { credential, name, pin } once the student said which name is theirs.
  function sendGoogleSignIn(link) {
    var auth = state.auth;
    auth.busy = true;
    auth.viaGoogle = true; // a plain "Signing in…" page meanwhile, not the name form
    render();
    callBackend({ action: "googleSignIn", credential: link.credential, name: link.name || "", pin: link.pin || "", ref: pendingInvite() }).then(function (res) {
      auth.busy = false;
      auth.viaGoogle = false;
      if (res && res.ok) {
        auth.google = null;
        auth.error = "";
        removeSetting(INVITE_KEY);
        setStudent(res.name, res.token);
        if (res.email) {
          live.email = res.email; // ready for joining the live class
          writeSetting("hebrewClass.liveEmail", res.email);
        }
        loadForRoute();
        sendPlace();
        countVisitDay();
      } else if (res && res.error === "google-name") {
        auth.google = { credential: link.credential, name: res.suggest || "", error: "" };
      } else if (res && res.error === "google-choose" && res.names && res.names.length) {
        auth.google = { credential: link.credential, names: res.names, error: "" };
      } else if (res && res.error === "bad-request") {
        google.off = true; // the script doesn't do Google sign-in yet
        auth.google = null;
        auth.error = t("Google sign-in isn't available yet. Sign in with your name.");
      } else {
        var error = res && res.error;
        var text = GOOGLE_ERRORS[error] || SIGN_IN_ERRORS[error] || "Couldn't sign you in. Try again.";
        if (auth.google && (error === "pin-needed" || error === "wrong-pin")) auth.google.askPin = true; // the PIN field shows only now
        if (auth.google) auth.google.error = t(text);
        else auth.error = t(text);
      }
      render();
    }, function () {
      auth.busy = false;
      auth.viaGoogle = false;
      var text = t("Couldn't reach the class service. Check your connection and try again.");
      if (auth.google) auth.google.error = text;
      else auth.error = text;
      render();
    });
  }

  // While the script checks a Google sign-in.
  function renderGoogleWait() {
    return el("section", { class: "signin google-wait", "aria-busy": "true" }, [
      el("h1", { text: t("Signing in…") })
    ]);
  }

  // First Google sign-in: which name is theirs.
  function renderGoogleName() {
    var auth = state.auth;
    var g = auth.google;
    if (g.names) return renderGoogleChoose(g);
    var nameInput = el("input", { type: "text", id: "google-name", required: true, maxlength: "60", autocomplete: "name", value: g.name,
      oninput: function (e) { g.name = e.target.value; } });
    var pinInput = el("input", { type: "password", id: "google-pin", inputmode: "numeric", pattern: "[0-9]{4,8}", maxlength: "8", autocomplete: "off", title: t("4 to 8 digits") });
    return el("section", { class: "signin" }, [
      el("h1", { text: t("Which name do you use in class?") }),
      el("p", { class: "lede", text: t("This is your first time with Google. If you've signed in before, type the same name, so your progress comes with you. New here? Choose the name your teacher will see.") }),
      el("form", { class: "card", onsubmit: function (e) {
        e.preventDefault();
        var name = nameInput.value.trim().replace(/\s+/g, " ");
        if (!name || auth.busy) return;
        g.name = name;
        g.error = "";
        sendGoogleSignIn({ credential: g.credential, name: name, pin: g.askPin ? pinInput.value.trim() : "" });
      } }, [
        el("div", { class: "field" }, [
          el("label", { for: "google-name", text: t("Your name") }),
          nameInput,
          g.askPin ? null : el("span", { class: "field-hint", text: t("Next time, Continue with Google is all you need.") })
        ]),
        // Only for a name that has a PIN: it shows the name is theirs, once.
        g.askPin ? el("div", { class: "field" }, [
          el("label", { for: "google-pin", text: t("Your PIN") }),
          pinInput,
          el("span", { class: "field-hint", text: t("Next time, Continue with Google is all you need.") })
        ]) : null,
        g.error ? el("p", { class: "notice error", role: "alert", text: g.error }) : null,
        el("div", { class: "actions" }, [
          el("button", { class: "btn primary", type: "submit", disabled: auth.busy, text: auth.busy ? t("Signing in…") : t("Continue") }),
          el("button", { class: "btn", type: "button", text: t("Back to sign in"), onclick: function () { auth.google = null; render(); } })
        ])
      ])
    ]);
  }

  // The Google email is on more than one name (older sign-ins): which one now.
  function renderGoogleChoose(g) {
    var auth = state.auth;
    return el("section", { class: "signin" }, [
      el("h1", { text: t("Which name do you want to use?") }),
      el("p", { class: "lede", text: t("Your Google email is saved on more than one name. Choose the one to sign in with.") }),
      el("div", { class: "card google-names" }, g.names.map(function (name) {
        return el("button", { class: "btn", type: "button", disabled: auth.busy, translate: "no", text: name, onclick: function () {
          g.error = "";
          sendGoogleSignIn({ credential: g.credential, name: name });
        } });
      }).concat([
        g.error ? el("p", { class: "notice error", role: "alert", text: g.error }) : null,
        el("button", { class: "btn google-back", type: "button", text: t("Back to sign in"), onclick: function () { auth.google = null; render(); } })
      ]))
    ]);
  }

  /* ---------- Reminder to add an email or a PIN ----------
     As the teacher asked: a student who signed in without an email or a PIN
     sees, from the REMIND_FROM_DAY-th day they use the site on this browser, a
     card saying what they're for, where they can add them (or close it). It's
     on the Lessons page and under a quiz score just saved. "Not now" asks again
     REMIND_AGAIN_DAYS later, every time, until the name has both. The
     Google script's "details" says what the name has and saves what's added;
     an older script answers "bad-request", and then there's no card. */

  var REMIND_KEY = "hebrewClass.detailsReminder";
  var REMIND_FROM_DAY = 3;
  var REMIND_AGAIN_DAYS = 14;

  // What the script said for this name, and the card's form.
  var details = { forKey: "", info: null, loading: false, off: false, busy: false, error: "", saved: "", email: "", pin: "" };

  function resetDetails() {
    details = { forKey: "", info: null, loading: false, off: false, busy: false, error: "", saved: "", email: "", pin: "" };
  }

  // { key, days, last, snoozed, until, never } for the student signed in on this browser.
  function reminderRecord() {
    var rec = null;
    try { rec = JSON.parse(readSetting(REMIND_KEY, "null")); } catch (e) { /* start again */ }
    var key = state.student ? studentKey(state.student.name) : "";
    return rec && rec.key === key ? rec : { key: key, days: 0, last: "", snoozed: 0, until: "", never: false };
  }

  function saveReminderRecord(rec) {
    writeSetting(REMIND_KEY, JSON.stringify(rec));
  }

  // One more day of using the site, counted once a day (each time the site opens, or at sign-in).
  function countVisitDay() {
    if (!state.student || isTeacher()) return;
    var rec = reminderRecord();
    var today = dayKey(new Date());
    // On localhost only, ?remind shows the card now (as if on the third day), to try it.
    if (config.testing && /[?&]remind\b/.test(location.search)) {
      rec = { key: rec.key, days: REMIND_FROM_DAY, last: today, snoozed: 0, until: "", never: false };
      saveReminderRecord(rec);
      return;
    }
    if (rec.last === today) return;
    rec.days = (rec.days || 0) + 1;
    rec.last = today;
    saveReminderRecord(rec);
  }

  function reminderDue() {
    if (!state.student || isTeacher() || !config.resultsUrl) return false;
    var rec = reminderRecord();
    return !rec.never && rec.days >= REMIND_FROM_DAY && (!rec.until || dayKey(new Date()) >= rec.until);
  }

  function stopReminding() {
    var rec = reminderRecord();
    rec.snoozed = (rec.snoozed || 0) + 1;
    var later = new Date();
    later.setDate(later.getDate() + REMIND_AGAIN_DAYS);
    rec.until = dayKey(later);
    saveReminderRecord(rec);
    details.saved = "";
    details.error = "";
    render();
  }

  function loadDetails() {
    var key = studentKey(state.student.name);
    if (details.forKey === key || details.loading) return;
    details.loading = true;
    callBackend(asStudent({ action: "details" })).then(function (res) {
      details.loading = false;
      details.forKey = key;
      if (res && res.ok) {
        details.info = { hasEmail: !!res.hasEmail, hasPin: !!res.hasPin };
        if (res.hasEmail && res.hasPin) {
          var rec = reminderRecord();
          rec.never = true; // nothing to ask for
          saveReminderRecord(rec);
        }
      } else {
        details.off = true; // an older script (bad-request), or a name it doesn't know: no card
      }
      render();
    }, function () {
      details.loading = false; // offline: try again next time the page draws
    });
  }

  var DETAILS_ERRORS = {
    "bad-email": "That email doesn't look right. You can also leave it empty.",
    "bad-pin": "A PIN is 4 to 8 digits.",
    "email-taken": "This email is already saved for another name. If that's you, sign out and sign in with that name.",
    "has-pin": "Your name already has a PIN.",
    "nothing": "Type your email or a PIN, or press Not now."
  };

  function saveDetails() {
    var email = details.email.trim();
    var pin = details.pin.trim();
    if (!email && !pin) { details.error = t(DETAILS_ERRORS.nothing); render(); return; }
    if (pin && !/^\d{4,8}$/.test(pin)) { details.error = t(DETAILS_ERRORS["bad-pin"]); render(); return; }
    var body = asStudent({ action: "details" });
    if (email) body.email = email;
    if (pin) body.pin = pin;
    details.busy = true;
    details.error = "";
    render();
    callBackend(body).then(function (res) {
      details.busy = false;
      if (res && res.ok) {
        if (res.token && res.token !== state.student.token) {
          state.student.token = res.token; // the PIN is set: requests now need its token
          writeSetting("hebrewClass.student", JSON.stringify(state.student));
        }
        if (email) {
          live.email = email; // ready for joining the live class, as at sign-in
          writeSetting("hebrewClass.liveEmail", email);
        }
        details.info = { hasEmail: !!res.hasEmail, hasPin: !!res.hasPin };
        details.saved = email && pin ? "both" : email ? "email" : "pin";
        details.email = "";
        details.pin = "";
        var rec = reminderRecord();
        if (res.hasEmail && res.hasPin) rec.never = true;
        else {
          var later = new Date(); // one of the two added: ask for the other in REMIND_AGAIN_DAYS
          later.setDate(later.getDate() + REMIND_AGAIN_DAYS);
          rec.until = dayKey(later);
        }
        saveReminderRecord(rec);
      } else {
        details.error = DETAILS_ERRORS[res && res.error] ? t(DETAILS_ERRORS[res.error]) : backendMessage(res, "Couldn't save it. Try again.");
      }
      render();
    }, function () {
      details.busy = false;
      details.error = t("Couldn't reach the class service. Check your connection and try again.");
      render();
    });
  }

  function renderDetailsReminder() {
    if (details.saved) {
      var savedText = { both: "Thank you! Your email and PIN are saved.", email: "Thank you! Your email is saved.", pin: "Thank you! Your PIN is saved. You'll need it to sign in again." }[details.saved];
      return el("p", { class: "notice good remind-saved", role: "status" }, [
        t(savedText) + " ",
        el("button", { class: "linklike", type: "button", text: t("Close"), onclick: function () { details.saved = ""; render(); } })
      ]);
    }
    if (!reminderDue()) return null;
    loadDetails();
    var info = details.forKey === studentKey(state.student.name) ? details.info : null;
    if (details.off || !info || (info.hasEmail && info.hasPin)) return null;
    var needEmail = !info.hasEmail;
    var needPin = !info.hasPin;
    var emailInput = needEmail ? el("input", { type: "email", id: "remind-email", maxlength: "120", autocomplete: "email", value: details.email,
      oninput: function (e) { details.email = e.target.value; } }) : null;
    var pinInput = needPin ? el("input", { type: "password", id: "remind-pin", inputmode: "numeric", pattern: "[0-9]{4,8}", maxlength: "8", autocomplete: "off", value: details.pin,
      oninput: function (e) { details.pin = e.target.value; } }) : null;
    var title = needEmail && needPin ? "Add your email and a PIN" : needEmail ? "Add your email" : "Choose a PIN";
    return el("section", { class: "card remind-card no-print", "aria-labelledby": "remind-title" }, [
      el("button", { class: "remind-close", type: "button", "aria-label": t("Not now"), title: t("Not now"), text: "×", onclick: function () { stopReminding(); } }),
      el("h2", { id: "remind-title", text: t(title) }),
      el("p", { class: "remind-lede", text: t("It's optional, and it keeps your progress safe.") }),
      el("ul", { class: "remind-why" }, [
        needEmail ? el("li", null, [el("strong", { text: t("Email:") }), " ", t("If you forget your PIN, we'll send you a code. Your teacher can also reach you.")]) : null,
        needPin ? el("li", null, [el("strong", { text: t("PIN:") }), " ", t("Only you can see your progress, and nobody else can sign in with your name. You can also sign in on a new phone and keep your progress records.")]) : null
      ]),
      el("form", {
        onsubmit: function (e) {
          e.preventDefault();
          if (!details.busy) saveDetails();
        }
      }, [
        needEmail ? el("div", { class: "field" }, [
          el("label", { for: "remind-email", text: t("Email") }),
          emailInput,
          el("span", { class: "field-hint", text: t("Only your teacher sees it.") })
        ]) : null,
        needPin ? el("div", { class: "field" }, [
          el("label", { for: "remind-pin", text: t("PIN (4 to 8 digits)") }),
          pinInput,
          el("span", { class: "field-hint", text: t("You'll need it to sign in again.") })
        ]) : null,
        details.error ? el("p", { class: "notice error", role: "alert", text: details.error }) : null,
        el("div", { class: "actions" }, [
          el("button", { class: "btn primary", type: "submit", disabled: details.busy, text: details.busy ? t("Saving…") : t("Save") }),
          el("button", { class: "btn", type: "button", disabled: details.busy, text: t("Not now"), onclick: function () { stopReminding(); } })
        ])
      ])
    ]);
  }

  /* ---------- Invites ----------
     A student's Share link ends in ?ref= and their invite code. A friend who
     opens it keeps the code on this browser (for up to INVITE_DAYS) until they
     first sign in; the sign-in sends it, and the Google script notes who
     invited them. */

  var INVITE_KEY = "hebrewClass.invite";
  var INVITE_DAYS = 30;

  function keepInvite() {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    if (!params.has("ref")) return;
    var code = String(params.get("ref") || "").toLowerCase();
    // Off the address, so a link copied from it doesn't pass the code on
    // (a signed-in student's own code goes back on, see showInviteInAddress).
    setAddressRef("");
    // Someone already signed in on this browser is in the class already.
    if (/^[0-9a-f]{8}$/.test(code) && !signedIn()) writeSetting(INVITE_KEY, JSON.stringify({ code: code, at: Date.now() }));
  }

  // A signed-in student's address carries their own code too, so a link they
  // copy from the address bar (a lesson, say) counts like their Share link.
  function showInviteInAddress() {
    var inv = state.invite;
    setAddressRef(state.student && inv.code && inv.forKey === studentKey(state.student.name) ? inv.code : "");
  }

  // Puts ?ref= and a code in the address, or takes it off (""), keeping the page.
  function setAddressRef(code) {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    if ((params.get("ref") || "") === code) return;
    if (code) params.set("ref", code);
    else params.delete("ref");
    var rest = params.toString();
    try { history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash); } catch (e) { /* file:// in some browsers */ }
  }

  function pendingInvite() {
    try {
      var saved = JSON.parse(readSetting(INVITE_KEY, "null"));
      if (saved && /^[0-9a-f]{8}$/.test(saved.code) && Date.now() - saved.at < INVITE_DAYS * 86400000) return saved.code;
    } catch (e) { /* ignore */ }
    return "";
  }

  // The signed-in student's own code, for the Share page. It never changes for
  // a name, so this browser keeps it and the page opens straight away next time.
  var MY_INVITE_KEY = "hebrewClass.myInvite";

  function loadInviteCode() {
    var inv = state.invite;
    if (!state.student || !config.resultsUrl || inv.loading) return;
    var key = studentKey(state.student.name);
    if (inv.forKey === key && (inv.code || inv.off)) { showInviteInAddress(); return; }
    inv.forKey = key;
    inv.code = "";
    inv.off = false;
    try {
      var saved = JSON.parse(readSetting(MY_INVITE_KEY, "null"));
      if (saved && saved.key === key && /^[0-9a-f]{8}$/.test(saved.code)) { inv.code = saved.code; showInviteInAddress(); return; }
    } catch (e) { /* ask the script */ }
    inv.loading = true;
    callBackend(asStudent({ action: "inviteCode" })).then(function (res) {
      if (res && res.ok && /^[0-9a-f]{8}$/.test(res.code)) {
        inv.code = res.code;
        writeSetting(MY_INVITE_KEY, JSON.stringify({ key: key, code: res.code }));
        if (state.student && studentKey(state.student.name) === key) showInviteInAddress();
      } else inv.off = true;
    }, function () {
      inv.forKey = ""; // offline: the plain link for now, and it tries again next time
    }).then(function () {
      inv.loading = false;
      if (state.route.view === "share") render();
    });
  }

  /* ---------- Forgotten PIN: a code by email ---------- */

  var FORGOT_ERRORS = {
    "bad-name": "Please enter your name.",
    "bad-pin": "A PIN is 4 to 8 digits.",
    "not-found": "There's no student with that name. Check it's spelt the way you signed in.",
    "no-pin": "That name has no PIN, so you can sign in with just your name.",
    "no-email": "There's no email saved for that name, so we can't send a code. Ask your teacher to reset your PIN.",
    "too-many-codes": "You've asked for several codes in the last hour. Use the newest one, wait an hour, or ask your teacher to reset your PIN.",
    "mail-failed": "The email couldn't be sent. Ask your teacher to reset your PIN.",
    "wrong-code": "That code isn't right. Check the newest email and try again.",
    "code-expired": "That code has run out or was typed wrong too many times. Ask for a new code."
  };

  function forgotCall(body, onOk) {
    var f = state.auth.forgot;
    f.busy = true;
    f.error = "";
    render();
    callBackend(body).then(function (res) {
      f.busy = false;
      if (res && res.ok) onOk(res);
      else if (res && res.error === "no-email") f.step = "no-email"; // a code can't help: send them to the teacher
      else if (res && res.error === "bad-request") f.error = t("Resetting by email isn't switched on yet. Ask your teacher to reset your PIN.");
      else f.error = t(FORGOT_ERRORS[res && res.error] || "Something went wrong. Try again, or ask your teacher to reset your PIN.");
      render();
    }, function () {
      f.busy = false;
      f.error = t("Couldn't reach the class service. Check your connection and try again.");
      render();
    });
  }

  // Before offering anything, ask the script whether this name has an email
  // saved, so a student without one goes straight to "Ask your teacher".
  function checkForgotName(name) {
    var f = state.auth.forgot;
    f.name = name;
    f.step = "checking";
    f.error = "";
    render();
    function back(step, error) {
      f.step = step;
      f.error = error || "";
      render();
    }
    callBackend({ action: "pinOptions", name: name }).then(function (res) {
      if (state.auth.forgot !== f) return; // they went back meanwhile
      if (res && res.ok) {
        f.name = res.name || name;
        f.sentTo = res.sentTo || "";
        if (!res.hasPin) back("name", t(FORGOT_ERRORS["no-pin"]));
        else back(res.hasEmail ? "email" : "no-email");
      } else if (res && res.error === "bad-request") {
        // A Google script from before this check: ask for the code straight away.
        f.legacy = true;
        back("name");
      } else {
        back("name", t(FORGOT_ERRORS[res && res.error] || "Something went wrong. Try again, or ask your teacher to reset your PIN."));
      }
    }, function () {
      if (state.auth.forgot === f) back("name", t("Couldn't reach the class service. Check your connection and try again."));
    });
  }

  function renderForgotPin() {
    var auth = state.auth;
    var f = auth.forgot;
    function back() { if (f.name) auth.name = f.name; auth.forgot = null; render(); }
    function sendCode(name) {
      f.name = name;
      f.code = "";
      forgotCall({ action: "pinCode", name: name, lang: uiLang }, function (res) { // the email comes in this language
        f.step = "code";
        f.sentTo = res.sentTo || t("your email");
      });
    }
    var error = f.error ? el("p", { class: "notice error", role: "alert", text: f.error }) : null;
    var backButton = el("button", { class: "btn", type: "button", text: t("Back to sign in"), onclick: back });

    if (f.step === "checking") {
      return el("section", { class: "signin" }, [
        el("h1", { text: t("Forgot your PIN?") }),
        el("div", { class: "card" }, [
          el("p", { style: "margin-top:0", role: "status", text: t("Checking how we can help {name}…", { name: f.name }) }),
          el("div", { class: "actions" }, [backButton])
        ])
      ]);
    }

    if (f.step === "no-email") {
      return el("section", { class: "signin" }, [
        el("h1", { text: t("Ask your teacher") }),
        el("div", { class: "card" }, [
          el("p", { style: "margin-top:0", text: t("There's no email saved for {name}, so we can't send a code.", { name: f.name }) }),
          el("p", { text: t("Ask your teacher to clear your PIN. Then sign in with just your name and type a new PIN. Your scores are kept.") }),
          el("p", { class: "hint", text: t("Tip: when you sign in, add your email too. Next time you can reset your PIN yourself.") }),
          el("div", { class: "actions" }, [
            el("button", { class: "btn primary", type: "button", text: t("Back to sign in"), onclick: back })
          ])
        ])
      ]);
    }

    if (f.step === "email") {
      return el("section", { class: "signin" }, [
        el("h1", { text: t("Forgot your PIN?") }),
        el("div", { class: "card" }, [
          el("p", { style: "margin-top:0", text: t("We'll email a 6-digit code to {email}, the address saved for {name}. With the code you choose a new PIN.", { email: f.sentTo, name: f.name }) }),
          error,
          el("div", { class: "actions" }, [
            el("button", { class: "btn primary", type: "button", disabled: f.busy, text: f.busy ? t("Sending…") : t("Email me a code"), onclick: function () { if (!f.busy) sendCode(f.name); } }),
            backButton
          ]),
          el("p", { class: "hint", text: t("Not your email, or no email arriving? Look in your spam folder, or ask your teacher.") })
        ])
      ]);
    }

    if (f.step === "name") {
      var nameInput = el("input", { type: "text", id: "forgot-name", required: true, maxlength: "60", autocomplete: "name", value: f.name || "" });
      return el("section", { class: "signin" }, [
        el("h1", { text: t("Forgot your PIN?") }),
        el("p", { class: "lede", text: t("Type your name and we'll see how to help: a code by email, or your teacher.") }),
        el("form", { class: "card", onsubmit: function (e) {
          e.preventDefault();
          var name = nameInput.value.trim().replace(/\s+/g, " ");
          if (!name || f.busy) return;
          if (f.legacy) sendCode(name);
          else checkForgotName(name);
        } }, [
          el("div", { class: "field" }, [
            el("label", { for: "forgot-name", text: t("Your name") }),
            nameInput,
            el("span", { class: "field-hint", text: t("Exactly as you sign in.") })
          ]),
          error,
          el("div", { class: "actions" }, [
            el("button", { class: "btn primary", type: "submit", disabled: f.busy, text: f.busy ? t("Sending…") : f.legacy ? t("Email me a code") : t("Continue") }),
            backButton
          ])
        ])
      ]);
    }

    // What was typed survives the redraw after a wrong code.
    var codeInput = el("input", { type: "text", id: "forgot-code", required: true, inputmode: "numeric", pattern: "[0-9 ]{6,7}", maxlength: "7", autocomplete: "one-time-code", value: f.code || "" });
    var pinInput = el("input", { type: "password", id: "forgot-pin", required: true, inputmode: "numeric", pattern: "[0-9]{4,8}", maxlength: "8", autocomplete: "off", title: t("4 to 8 digits"), value: f.pin || "" });
    return el("section", { class: "signin" }, [
      el("h1", { text: t("Choose a new PIN") }),
      el("p", { class: "lede", text: t("We sent a 6-digit code to {email}. It works for 15 minutes. If it isn't there, look in your spam folder.", { email: f.sentTo }) }),
      el("form", { class: "card", onsubmit: function (e) {
        e.preventDefault();
        var code = codeInput.value.replace(/\s+/g, "");
        var pin = pinInput.value.trim();
        if (!code || !pin || f.busy) return;
        f.code = code;
        f.pin = pin;
        forgotCall({ action: "pinCodeReset", name: f.name, code: code, pin: pin }, function (res) {
          auth.forgot = null;
          auth.error = "";
          setStudent(res.name || f.name, res.token);
          loadForRoute();
        });
      } }, [
        el("div", { class: "field" }, [el("label", { for: "forgot-code", text: t("Code from the email") }), codeInput]),
        el("div", { class: "field" }, [
          el("label", { for: "forgot-pin", text: t("New PIN") }),
          pinInput,
          el("span", { class: "field-hint", text: t("4 to 8 digits. You'll use it to sign in from now on.") })
        ]),
        error,
        el("div", { class: "actions" }, [
          el("button", { class: "btn primary", type: "submit", disabled: f.busy, text: f.busy ? t("Saving…") : t("Save PIN and sign in") }),
          el("button", { class: "btn", type: "button", disabled: f.busy, text: t("Send a new code"), onclick: function () { sendCode(f.name); } }),
          el("button", { class: "btn", type: "button", text: t("Back to sign in"), onclick: back })
        ])
      ])
    ]);
  }

  // After signing in with the teacher's temporary PIN.
  function renderChoosePin() {
    var auth = state.auth;
    var c = auth.choose;
    var pinInput = el("input", { type: "password", id: "choose-pin", required: true, inputmode: "numeric", pattern: "[0-9]{4,8}", maxlength: "8", autocomplete: "off", title: t("4 to 8 digits") });
    return el("section", { class: "signin" }, [
      el("h1", { text: t("Choose your own PIN") }),
      el("p", { class: "lede", text: t("That's your temporary PIN. Now choose a PIN only you know.") }),
      el("form", { class: "card", onsubmit: function (e) {
        e.preventDefault();
        var newPin = pinInput.value.trim();
        if (newPin && !auth.busy) signInStudent(c.name, c.pin, c.email, newPin);
      } }, [
        el("div", { class: "field" }, [
          el("label", { for: "choose-pin", text: t("New PIN") }),
          pinInput,
          el("span", { class: "field-hint", text: t("4 to 8 digits. You'll use it to sign in from now on; the temporary PIN stops working.") })
        ]),
        auth.error ? el("p", { class: "notice error", role: "alert", text: auth.error }) : null,
        el("div", { class: "actions" }, [
          el("button", { class: "btn primary", type: "submit", disabled: auth.busy, text: auth.busy ? t("Saving…") : t("Save PIN and sign in") }),
          el("button", { class: "btn", type: "button", text: t("Back to sign in"), onclick: function () { auth.choose = null; auth.error = ""; render(); } })
        ])
      ])
    ]);
  }

  function renderSignIn() {
    var auth = state.auth;
    var teacher = state.teacher;
    if (auth.forgot) return renderForgotPin();
    if (auth.choose) return renderChoosePin();
    if (auth.google) return renderGoogleName();
    if (auth.busy && auth.viaGoogle) return renderGoogleWait();
    if (auth.intro) {
      return el("section", { class: "signin" }, [
        el("button", { class: "btn", type: "button", text: t("Back to sign in"), onclick: function () { auth.intro = false; render(); } }),
        renderIntroVideo()
      ]);
    }
    // Empty unless typed since the page opened, so the last person's name never shows.
    var nameInput = el("input", { type: "text", id: "signin-name", required: true, maxlength: "60", autocomplete: "name", value: auth.name,
      oninput: function (e) { auth.name = e.target.value; } });
    var emailInput = el("input", { type: "email", id: "signin-email", maxlength: "120", autocomplete: "email", value: auth.email,
      oninput: function (e) { auth.email = e.target.value; } });
    var pinInput = el("input", { type: "password", id: "signin-pin", inputmode: "numeric", pattern: "[0-9]{3,8}", maxlength: "8", autocomplete: "off", title: t("4 to 8 digits, or a 3-digit temporary PIN from your email") });
    var passInput = el("input", { type: "password", id: "signin-passcode", required: true, autocomplete: "current-password" });

    return el("section", { class: "signin" }, [
      el("h1", { text: t("Welcome to Hebrew Class") }),
      state.deletion.done ? el("p", { class: "notice good", role: "status", text: t("Your account was deleted, with everything saved with it.") }) : null,
      el("p", { class: "lede", text: t("Sign in with your name to see the lessons and keep track of your progress.") }),
      // The intro video's own page (intro/), as the teacher asked.
      el("p", { class: "intro-link" }, [
        // In the app (or from the home-screen icon) the intro page would send it straight back
        // here, so the video plays on this page instead.
        el("a", { href: "intro/", onclick: function (e) {
          if (!runningAsApp()) return;
          e.preventDefault();
          auth.intro = true;
          render();
        } }, [el("span", { class: "intro-play", "aria-hidden": "true", text: "▶" }), t("New here? Watch a 1-minute introduction")])
      ]),
      el("p", { class: "intro-link" }, [
        el("a", { href: "#/guide" }, [el("span", { class: "intro-play", "aria-hidden": "true", text: "?" }), t("How to use the site: video and guide")])
      ]),
      renderGoogleButton(),
      el("form", {
        class: "card",
        onsubmit: function (e) {
          e.preventDefault();
          var name = nameInput.value.trim().replace(/\s+/g, " ");
          if (name && !auth.busy) {
            var email = emailInput.value.trim();
            auth.name = name;
            auth.email = email;
            signInStudent(name, pinInput.value.trim(), email);
          }
        }
      }, [
        el("div", { class: "field" }, [
          el("label", { for: "signin-name", text: t("Your name") }),
          nameInput,
          el("span", { class: "field-hint", text: t("Use the same name every time.") })
        ]),
        el("div", { class: "field" }, [
          el("label", { for: "signin-email", text: t("Email (optional)") }),
          emailInput,
          el("span", { class: "field-hint", text: t("Only your teacher sees it.") })
        ]),
        el("div", { class: "field" }, [
          el("label", { for: "signin-pin", text: t("PIN (optional)") }),
          pinInput,
          el("span", { class: "field-hint", text: t("Choose 4 digits and only you can see your progress report. You'll need it to sign in again.") }),
          el("span", { class: "field-hint" }, [
            el("button", { class: "linklike", type: "button", text: t("Forgot your PIN?"), onclick: function () {
              auth.error = "";
              var name = nameInput.value.trim().replace(/\s+/g, " ");
              auth.forgot = { step: "name", name: name };
              if (name) checkForgotName(name); // the name is already typed: check it straight away
              else render();
            } }),
            document.createTextNode(" " + t("Get a code by email, or ask your teacher. Your scores are kept."))
          ])
        ]),
        auth.error ? el("p", { class: "notice error", role: "alert", text: auth.error }) : null,
        el("div", { class: "actions" }, [el("button", { class: "btn primary", type: "submit", disabled: auth.busy, text: auth.busy ? t("Signing in…") : t("Sign in") })]),
        config.resultsUrl ? el("p", { class: "field-hint signin-note" }, [
          t("Your teacher also sees which country you're in, from your device's time zone.") + " ",
          el("a", { href: "#/privacy", text: t("Privacy policy") })
        ]) : null
      ]),
      config.resultsUrl ? el("details", { class: "teacher-signin", open: !!teacher.error }, [
        el("summary", { text: t("Teacher? Sign in here") }),
        teacher.error ? el("p", { class: "notice error", role: "alert", text: t(teacher.error) }) : null,
        el("form", {
          onsubmit: function (e) {
            e.preventDefault();
            var code = passInput.value.trim();
            if (code) signInTeacher(code);
          }
        }, [
          el("div", { class: "field" }, [el("label", { for: "signin-passcode", text: t("Teacher passcode") }), passInput]),
          el("button", { class: "btn", type: "submit", text: t("Sign in as teacher") })
        ])
      ]) : null
    ]);
  }

  // The passcode is checked by loading the results; a wrong one signs out again.
  function signInTeacher(code) {
    var t = state.teacher;
    t.passcode = code;
    t.error = "";
    writeSetting("hebrewClass.teacherPasscode", code);
    loadResults();
    loadForRoute();
    render();
    startLivePolling();
  }

  /* ---------- Top menu ---------- */

  function renderNav() {
    var nav = document.getElementById("topnav");
    var user = document.getElementById("topuser");
    if (!nav || !user) return;
    nav.textContent = "";
    user.textContent = "";
    nav.hidden = !signedIn();
    var brand = document.querySelector(".brand");
    if (brand && brand.firstChild && brand.firstChild.nodeType === 3) brand.firstChild.nodeValue = t("Hebrew Class") + " ";
    // On this computer the site talks to the test copy of the sheet; say so.
    if (config.testing) user.appendChild(el("span", { class: "test-badge", title: t("Using the test copy of the Google Sheet"), text: t("Test data") }));
    user.appendChild(languageMenu());
    var view = state.route.view;
    function link(href, text, active, icon) {
      return el("a", { class: "mainnav-link" + (active ? " active" : ""), href: href, "aria-current": active ? "page" : null }, [icon, text]);
    }
    if (!signedIn()) {
      user.appendChild(el("a", { class: "topnav-out", href: "#/teacher", text: t("Teacher") }));
      return;
    }
    var tab = view === "lesson" ? state.route.tab : "";
    var inStudy = view === "study" || view === "suggestions" || STUDY_TABS.indexOf(tab) >= 0;
    var lesson = currentLesson();
    // Live class goes to the running class (known once the Live class page has
    // checked), otherwise to the latest lesson; the teacher can choose another there.
    var liveLesson = (live.remote && live.remote.running && findLesson(live.remote.lessonId)) || releasedLessons()[0] || null;
    nav.appendChild(el("div", { class: "mainnav-inner" }, [
      link("#/", t("Lessons"), view === "home" || tab === "sheet"),
      link(lesson ? lessonUrl(lesson, "cards") : "#/study", t("Self study"), inStudy),
      link(liveLesson ? lessonUrl(liveLesson, "live") : "#/", t("Live class|menu"), tab === "live", liveDot()),
      isTeacher()
        ? link("#/teacher", t("Teacher"), view === "teacher" || view === "progress")
        : link("#/progress", t("My progress"), view === "progress"),
      link("#/share", t("Share"), view === "share")
    ]));
    if (!isTeacher()) user.appendChild(el("span", { class: "topnav-name", translate: "no", text: state.student.name }));
    user.appendChild(el("button", { class: "topnav-out", type: "button", text: t("Sign out"), onclick: signOut }));
  }

  function renderHome() {
    var wrap = el("section", null, [
      isTeacher() ? null : renderDetailsReminder(),
      renderBoard(),
      el("h1", { text: t("Weekly lessons") }),
      el("p", { class: "lede", text: t("Open a lesson to see and print its one-page sheet.") })
    ]);
    if (state.loadErrors.length) {
      wrap.appendChild(el("p", { class: "notice error", text: t("Some lessons could not be loaded: ") + state.loadErrors.join(", ") }));
    }
    if (isTeacher()) return renderPlan(wrap);
    var shown = releasedLessons();
    if (!shown.length) {
      wrap.appendChild(el("p", { class: "notice", text: t("No lessons yet.") }));
      return wrap;
    }
    var list = el("ul", { class: "lesson-list" });
    shown.forEach(function (lesson, i) {
      list.appendChild(el("li", null, [
        el("a", { class: "lesson-card", href: lessonUrl(lesson, "sheet") }, [
          i === 0 ? el("span", { class: "lesson-latest", text: t("Latest") }) : null,
          el("span", { class: "lesson-title", text: lessonName(lesson) }),
          el("span", { class: "lesson-meta", text: t("{phrases} phrases in {sections} sections", { phrases: lesson.sections.reduce(function (n, sec) { return n + sec.rows.length; }, 0), sections: lesson.sections.length }) })
        ])
      ]));
    });
    wrap.appendChild(list);
    return wrap;
  }

  /* ---------- Lesson plan ----------
     The teacher's Lessons page: every lesson, future ones too, by the weekly
     plan in lessons/plan.js (one Sunday per row, its theme and holiday), with
     the teacher's approval of each week, kept in the Google Sheet. Approval is
     for the teacher's own records: a lesson appears for students on its Sunday
     either way. Students never see this page, so it is in English like the
     Teacher page. */

  function loadPlan() {
    var p = state.plan;
    if (!isTeacher() || !config.resultsUrl || p.loading || p.off) return;
    p.loading = true;
    callBackend({ action: "planStatus", passcode: state.teacher.passcode }).then(function (res) {
      if (res && res.ok && res.statuses) { p.statuses = res.statuses; p.error = ""; }
      else if (res && res.error === "bad-request") p.off = true; // a script from before the plan
      else p.error = "Couldn't read your approvals. Reload the page to try again.";
    }, function () {
      p.error = "Couldn't reach the class service to read your approvals.";
    }).then(function () {
      p.loading = false;
      if (state.route.view === "home") render();
    });
  }

  function setPlanApproved(row, approved) {
    var p = state.plan;
    if (p.busy) return;
    p.busy = row.date;
    p.error = "";
    render();
    callBackend({ action: "planSet", passcode: state.teacher.passcode, date: row.date, theme: row.theme, approved: approved }).then(function (res) {
      if (res && res.ok && res.statuses) p.statuses = res.statuses;
      else if (res && res.error === "bad-request") p.off = true;
      else p.error = "Couldn't save that. Try again.";
    }, function () {
      p.error = "Couldn't reach the class service. Try again.";
    }).then(function () {
      p.busy = "";
      render();
    });
  }

  // One row per Sunday in the plan, plus any lesson dated on another day.
  function planRows() {
    var byDate = {};
    var rows = [];
    (HC.plan || []).forEach(function (item) {
      var row = { date: item.date, theme: item.theme || "", holiday: item.holiday || "", inPlan: true, lessons: [] };
      byDate[item.date] = row;
      rows.push(row);
    });
    lessons.forEach(function (lesson) {
      var row = byDate[lesson.date];
      if (!row) {
        row = byDate[lesson.date] = { date: lesson.date, theme: "", holiday: "", inPlan: false, lessons: [] };
        rows.push(row);
      }
      row.lessons.push(lesson);
    });
    return rows;
  }

  // "approved" or "awaiting"; lessons from before the plan count as approved.
  function planStatusOf(row) {
    if (!row.inPlan) return "approved";
    var statuses = state.plan.statuses;
    return statuses && statuses[row.date] === "Approved" ? "approved" : "awaiting";
  }

  function planDate(iso) {
    var d = parseDay(iso);
    return d ? d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : iso;
  }

  // Sundays from today to two months ahead with no lesson file dated that day.
  // The teacher's Lessons page warns about them, as the teacher asked: on such a
  // Sunday students get nothing new. Lessons are written ahead in batches.
  var LESSONS_AHEAD_DAYS = 61;

  function sundaysWithoutLesson() {
    var dated = {};
    lessons.forEach(function (lesson) { dated[lesson.date] = true; });
    var today = new Date();
    var end = addDays(today, LESSONS_AHEAD_DAYS);
    var missing = [];
    for (var day = addDays(today, (7 - today.getDay()) % 7); day <= end; day = addDays(day, 7)) {
      if (!dated[dayKey(day)]) missing.push(dayKey(day));
    }
    return missing;
  }

  function renderPlan(wrap) {
    var p = state.plan;
    var missing = sundaysWithoutLesson();
    if (missing.length) {
      wrap.appendChild(el("p", { class: "notice warn" }, [
        el("strong", { text: "Lessons are running out. " }),
        "No lesson is written yet for " + planDate(missing[0]) +
          (missing.length > 1 ? " and " + (missing.length - 1) + " more Sunday" + (missing.length > 2 ? "s" : "") + " in the next two months" : "") +
          ". Students get nothing new on a Sunday without a lesson. Ask Claude to write the next batch (the weekly task on your computer does it by itself when it runs)."
      ]));
    }
    var rows = planRows();
    var shown = function (row) { return p.show === "all" || planStatusOf(row) === p.show; };
    var upcoming = rows.filter(function (r) { return !isReleased(r); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var published = rows.filter(function (r) { return isReleased(r); })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var planned = rows.filter(function (r) { return r.inPlan; });
    var approved = planned.filter(function (r) { return planStatusOf(r) === "approved"; }).length;

    wrap.appendChild(el("p", { class: "hint", text: "You see every lesson, future ones too. Each Sunday the lesson dated that day appears for students by itself, approved or not: the approval is for your own records." }));
    var choose = el("select", { onchange: function (e) { p.show = e.target.value; render(); } }, [
      ["all", "All"], ["approved", "Only approved"], ["awaiting", "Only awaiting approval"]
    ].map(function (o) { return el("option", { value: o[0], selected: p.show === o[0], text: o[1] }); }));
    wrap.appendChild(el("div", { class: "plan-controls" }, [
      el("label", { class: "plan-check" }, [
        el("input", { type: "checkbox", checked: p.future, onchange: function (e) { p.future = e.target.checked; render(); } }),
        " Show future lessons"
      ]),
      el("label", { class: "plan-check" }, ["Show ", choose]),
      el("span", { class: "plan-count", text: p.statuses ? approved + " of " + planned.length + " weeks approved" : p.off ? "" : "Reading your approvals…" })
    ]));
    if (p.off) {
      wrap.appendChild(el("p", { class: "notice", text: "To keep your approvals, paste the new results-sheet/Code.gs into your Google script and deploy a new version (Deploy → Manage deployments → Edit → Version: New version). Until then every week shows as awaiting approval." }));
    }
    if (p.error) wrap.appendChild(el("p", { class: "notice error", text: p.error }));

    if (p.future) {
      var next = upcoming.filter(shown);
      wrap.appendChild(el("h2", { class: "plan-heading", text: "Coming up (" + next.length + ")" }));
      wrap.appendChild(next.length ? planTable(next, true) : el("p", { class: "hint", text: "No future lessons with this status." }));
    }
    var past = published.filter(shown);
    wrap.appendChild(el("h2", { class: "plan-heading", text: "Published (" + past.length + ")" }));
    wrap.appendChild(past.length ? planTable(past, false) : el("p", { class: "hint", text: "No published lessons with this status." }));
    return wrap;
  }

  function planTable(rows, future) {
    var p = state.plan;
    var soon = dayKey(addDays(new Date(), 14));
    return el("table", { class: "plan-table" }, [
      el("thead", null, [el("tr", null, [
        el("th", { scope: "col", text: "Sunday" }),
        el("th", { scope: "col", text: "Lesson" }),
        el("th", { scope: "col", text: "Status" })
      ])]),
      el("tbody", null, rows.map(function (row) {
        var status = planStatusOf(row);
        var lessonCell = row.lessons.length
          ? row.lessons.map(function (lesson) {
              return el("a", { class: "plan-lesson", href: lessonUrl(lesson, "sheet"), text: lessonName(lesson) });
            })
          : [el("span", { class: "plan-theme", text: row.theme }),
             el("span", { class: "plan-missing" + (future && row.date <= soon ? " soon" : ""), text: "Not written yet" })];
        if (row.lessons.length && row.theme) lessonCell.push(el("span", { class: "plan-note", text: "Plan: " + row.theme }));
        if (row.holiday) lessonCell.push(el("span", { class: "plan-holiday", text: "✡ " + row.holiday }));
        var statusCell = row.inPlan
          ? [el("span", { class: "plan-status " + status, text: status === "approved" ? "Approved" : "Awaiting approval" }),
             p.off || !p.statuses ? null : el("button", {
               class: "btn plan-btn", type: "button", disabled: !!p.busy,
               text: p.busy === row.date ? "Saving…" : status === "approved" ? "Undo" : "Approve",
               onclick: function () { setPlanApproved(row, status !== "approved"); }
             })]
          : [el("span", { class: "plan-status before", text: "Before the plan" })];
        return el("tr", null, [
          el("td", { class: "plan-date", text: planDate(row.date) }),
          el("td", null, [el("div", { class: "plan-cell" }, lessonCell)]),
          el("td", null, [el("div", { class: "plan-cell" }, statusCell)])
        ]);
      }))
    ]);
  }


  /* ---------- Championship board ----------
     Last week's champion and this week's top 3, from the Google script, which
     counts points for effort (the rules are in "How to earn points" below).
     The script takes a second or two to answer, so the browser keeps the last
     board it saw and shows that straight away while it asks again, also after
     signing out and in. A student's own points in it are shown only to that
     student, and signing out removes them. With no saved board the card stays
     hidden until the script answers, and with a script from before the board. */

  var BOARD_REFRESH_MS = 60000;
  var BOARD_SAVED = "hebrewClass.board";
  var MEDALS = ["🥇", "🥈", "🥉"];

  // Who the board was read for: "Your points" belong to that student only.
  function boardOwner() {
    return state.student ? "student:" + studentKey(state.student.name) : "teacher";
  }

  function readSavedBoard() {
    try {
      var saved = JSON.parse(readSetting(BOARD_SAVED, "") || "null");
      return saved && saved.data ? saved : null;
    } catch (e) {
      return null;
    }
  }

  // The board this browser saw last, if it is from this week (the week starts
  // on Sunday), with "Your points" only if it was read for whoever is signed in now.
  function savedBoard() {
    var saved = readSavedBoard();
    var sunday = dayKey(addDays(new Date(), -new Date().getDay()));
    if (!saved || saved.data.weekStart !== sunday) return null;
    if (saved.owner !== boardOwner()) saved.data.me = null;
    return saved.data;
  }

  // Signing out keeps the saved board everyone sees, for the next sign-in,
  // but not the student's own points.
  function forgetMyPoints() {
    var saved = readSavedBoard();
    if (!saved) return;
    saved.data.me = null;
    writeSetting(BOARD_SAVED, JSON.stringify({ owner: "", data: saved.data }));
  }

  function loadBoard() {
    var b = state.board;
    if (!config.resultsUrl || b.off) return;
    if (!b.data) b.data = savedBoard();
    if (b.loading) return;
    if (b.at && Date.now() - b.at < BOARD_REFRESH_MS) return;
    b.loading = true;
    var owner = boardOwner();
    var body = { action: "board" };
    if (state.student) asStudent(body); // to show the student their own points
    callBackend(body).then(function (res) {
      if (owner !== boardOwner() || !signedIn()) return; // signed out or someone else signed in meanwhile
      if (res && res.ok && res.leaders) {
        b.data = res;
        b.at = Date.now();
        writeSetting(BOARD_SAVED, JSON.stringify({ owner: owner, data: res }));
      }
      else if (res && res.error === "bad-request") b.off = true;
    }, function () { /* no board this time */ }).then(function () {
      b.loading = false;
      if (b.again) {
        // Points changed while this was on its way: read them again.
        b.again = false;
        b.at = 0;
        if (state.route.view === "home") { loadBoard(); return; }
      }
      if (state.route.view === "home") render();
    });
  }

  // A quiz, Word of the day or live class just saved: the student's points
  // changed, so the board is read again (straight away if it's on screen).
  function boardChanged() {
    var b = state.board;
    b.at = 0;
    if (b.loading) b.again = true;
    else if (state.route.view === "home") loadBoard();
  }

  function pointsText(n) {
    return t(n === 1 ? "{n} point" : "{n} points", { n: n });
  }

  // "Dana", "Dana and Moshe", "Dana, Moshe and Rina"
  function namesText(list) {
    var names = list.map(function (s) { return s.name; });
    if (names.length < 2) return names[0];
    var last = names[names.length - 1];
    var joined = t("{list} and {last}", { list: names.slice(0, -1).join(", "), last: last });
    // Spanish "y" becomes "e" before an "i" sound: "Dana e Isabel".
    var tail = " y " + last;
    if (uiLang === "es" && /^h?i(?![aeiouáéíóú])/i.test(last) && joined.slice(-tail.length) === tail) {
      return joined.slice(0, -tail.length) + " e " + last;
    }
    return joined;
  }

  function renderBoard() {
    var d = state.board.data;
    if (!d) return null;
    var champions = d.champions || [];
    var leaders = d.leaders || [];
    var myKey = state.student ? studentKey(state.student.name) : "";
    return el("section", { class: "card champ-board no-print", "aria-labelledby": "champ-title" }, [
      el("h2", { id: "champ-title", class: "visually-hidden", text: t("Championship board") }),
      champions.length ? el("p", { class: "champ-last" }, [
        el("span", { class: "champ-cup", "aria-hidden": "true", text: "🏆" }),
        el("span", null, [
          t(champions.length > 1 ? "Last week's Hebrew champions:" : "Last week's Hebrew champion:") + " ",
          el("strong", { translate: "no", text: namesText(champions) }),
          el("span", { class: "champ-last-points", text: " · " + pointsText(champions[0].points) })
        ])
      ]) : null,
      el("h3", { class: "champ-title", text: t("This week so far") }),
      leaders.length ? el("ul", { class: "champ-list" }, leaders.map(function (s) {
        var mine = myKey && studentKey(s.name) === myKey;
        return el("li", { class: mine ? "mine" : null }, [
          el("span", { class: "champ-place", text: MEDALS[s.place - 1] || String(s.place) }),
          el("span", { class: "champ-name" }, [el("span", { translate: "no", text: s.name }), mine ? " " + t("(you)") : null]),
          el("span", { class: "champ-points", text: pointsText(s.points) })
        ]);
      })) : el("p", { class: "champ-empty", text: d.me && d.me.points
        ? t("Nobody is on the board yet this week.") // the student has points but their name is hidden
        : t("No points yet this week. Take a quiz or practise the Word of the day to lead the board!") }),
      renderMyPoints(d.me, leaders.length > 0),
      el("details", { class: "champ-how", open: state.board.howOpen, ontoggle: function (e) { state.board.howOpen = e.target.open; } }, [
        el("summary", { text: t("How to earn points") }),
        el("ul", null, [
          el("li", { text: t("1 point for each correct quiz answer (your best try at each quiz counts)") }),
          el("li", { text: t("2 points for each Word of the day you practise, today's or one from the past week") }),
          el("li", { text: t("10 points for joining the live class") })
        ]),
        el("p", { text: t("Weeks run from Sunday to Saturday, and everyone starts the new week at zero.") })
      ])
    ]);
  }

  // The signed-in student's points this week. Opening the line shows where
  // they came from (with a Google script from before the breakdown, just the total).
  function renderMyPoints(me, anyLeaders) {
    if (!me) return null;
    if (!me.points) return anyLeaders ? el("p", { class: "champ-me", text: t("You don't have any points yet this week.") }) : null;
    var total = t("You have {points} this week.", { points: pointsText(me.points) });
    var hidden = me.hidden ? el("p", { class: "champ-hidden", text: t("Your name is hidden from the board, so only you see your points.") }) : null;
    if (!me.parts) return el("div", null, [el("p", { class: "champ-me", text: total }), hidden]);
    return el("div", null, [
      el("details", { class: "champ-me-more", open: state.board.meOpen, ontoggle: function (e) { state.board.meOpen = e.target.open; } }, [
        el("summary", { text: total }),
        renderPointParts(me.parts)
      ]),
      hidden
    ]);
  }

  function renderPointParts(parts) {
    function count(n, one, many) {
      return n ? " (" + t(n === 1 ? one : many, { n: n }) + ")" : "";
    }
    function row(label, points) {
      return el("li", null, [
        el("span", { text: label }),
        el("span", { class: "champ-parts-points", text: pointsText(points) })
      ]);
    }
    return el("ul", { class: "champ-parts", "aria-label": t("Your points this week") }, [
      row(t("Quizzes") + count(parts.quizzes, "{n} quiz", "{n} quizzes"), parts.quizPoints || 0),
      row(t("Word of the day") + count(parts.days, "{n} word", "{n} words"), parts.practicePoints || 0),
      row(t("Live class") + count(parts.classes, "{n} class", "{n} classes"), parts.classPoints || 0)
    ]);
  }

  /* ---------- Sharing the site ---------- */

  var SHARE_TEXT = "Hebrew Class: the weekly lesson sheet, short quizzes and a Hebrew word of the day.";

  function touchScreen() {
    return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  }

  // A signed-in student shares their own link (it ends in their invite code),
  // so the teacher sees who joined through them. Nothing on the page mentions
  // it yet. Until the code arrives (it's fetched ahead, see loadInviteCode),
  // the plain link shows.
  function renderShare() {
    var inv = state.invite;
    var base = config.siteUrl || location.href.split("#")[0].split("?")[0];
    var own = !!(state.student && inv.code && inv.forKey === studentKey(state.student.name));
    var url = own ? base + "?ref=" + inv.code : base;
    var message = t(SHARE_TEXT) + " " + url;
    var status = el("span", { class: "share-status", role: "status" });
    function copyLink() {
      function failed() { status.textContent = t("Couldn't copy it. Select the link above and copy it."); }
      if (!navigator.clipboard || !navigator.clipboard.writeText) return failed();
      navigator.clipboard.writeText(url).then(function () { status.textContent = t("Link copied."); }, failed);
    }
    return el("section", { class: "no-print" }, [
      el("h1", { text: t("Share Hebrew Class") }),
      el("p", { class: "lede", text: t("Send the link to a classmate or a friend.") }),
      el("div", { class: "card share-card" }, [
        el("p", { class: "share-link", text: url }),
        el("div", { class: "actions" }, [
          // The phone's own share sheet (WhatsApp, Messages, …). Only on touch
          // screens: on a computer it opens Windows' share window, which the
          // buttons beside it already cover.
          navigator.share && touchScreen() ? el("button", { class: "btn primary", type: "button", text: t("Share…"), onclick: function () {
            navigator.share({ title: t("Hebrew Class"), text: t(SHARE_TEXT), url: url }).catch(function () { /* closed without sharing */ });
          } }) : null,
          el("a", { class: "btn", href: "https://wa.me/?text=" + encodeURIComponent(message), target: "_blank", rel: "noopener", text: t("WhatsApp") }),
          el("a", { class: "btn", href: "mailto:?subject=" + encodeURIComponent(t("Hebrew Class")) + "&body=" + encodeURIComponent(message), text: t("Email") }),
          el("button", { class: "btn", type: "button", text: t("Copy link"), onclick: copyLink })
        ]),
        status
      ]),
      // To show someone in person: the QR code made in promo/ (qr.py), for
      // the site's own address (without the student's invite code).
      el("div", { class: "card share-qr" }, [
        el("img", { class: "share-qr-code", src: "icons/qr-code.png", width: "180", height: "180", alt: t("QR code for Hebrew Class") }),
        el("div", {}, [
          el("p", { text: t("Or show this code to someone next to you: they scan it with their phone's camera to open Hebrew Class.") }),
          el("a", { class: "btn", href: "icons/qr-code.png", download: "hebrew-class-qr.png", text: t("Download the code") })
        ])
      ])
    ]);
  }

  /* ---------- Home screen icon ----------
     The site can go on a phone's home screen (manifest.json). Chrome would
     offer to install it as soon as the site opens; as the teacher asked, it's
     offered only on Self study's Add to home screen page, so Chrome's offer is
     kept for the button there. Safari has no such offer: the page says how. */

  var installOffer = null; // Chrome's offer, usable once
  var installed = false;

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); // nothing pops up when the site opens
    installOffer = e;
    if (onIconTab()) render();
  });
  window.addEventListener("appinstalled", function () {
    installOffer = null;
    installed = true;
    if (onIconTab()) render();
  });

  // Opened from the icon, full screen, rather than in the browser.
  function runningAsApp() {
    return !!(navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
  }

  function onIconTab() {
    return state.route.view === "study" && state.route.tab === "icon";
  }

  function appleDevice() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function renderHomeScreenIcon() {
    var apple = appleDevice();
    var android = /Android/.test(navigator.userAgent);
    var computer = !apple && !android && !touchScreen();
    function install() {
      var offer = installOffer;
      installOffer = null;
      offer.prompt();
      offer.userChoice.then(function (choice) {
        if (choice.outcome === "accepted") installed = true;
        if (onIconTab()) render();
      }, function () { if (onIconTab()) render(); });
    }
    var button = installOffer ? el("div", { class: "actions" }, [
      el("button", { class: "btn primary", type: "button", text: computer ? t("Install on this computer") : t("Add to home screen"), onclick: install })
    ]) : null;
    // Without Chrome's offer (an iPhone, or after saying no to it), the steps.
    var steps = el("ul", { class: "home-icon-steps" }, [
      android ? null : el("li", { text: t("iPhone: tap the Share button (a square with an arrow, sometimes under •••), then Add to Home Screen.") }),
      apple ? null : el("li", { text: t("Android: in Chrome, tap the menu (⋮), then Add to Home screen or Install app.") })
    ]);
    var how = installed ? [el("p", { class: "home-icon-done", role: "status", text: t("Done! Look for the Hebrew Class icon on your home screen.") })]
      : button && !computer ? [button]
      : [apple || android ? null : el("p", { text: t("On your phone, open this site, then:") }), steps, button];
    if (apple && !installed) how.push(el("p", { class: "hint", text: t("On iPhone the icon has its own sign-in, so you sign in there once more.") }));
    return el("div", { class: "no-print" }, [
      el("h2", { text: t("Hebrew Class on your home screen") }),
      el("p", { class: "lede", text: t("Put the Hebrew Class icon on your phone, and open the class like an app, with one tap.") }),
      el("div", { class: "card home-icon-card" }, [
        el("img", { class: "home-icon", src: "icons/icon-192.png", alt: "", width: "80", height: "80" }),
        el("div", { class: "home-icon-how" }, how)
      ])
    ]);
  }

  // The intro video (intro/), played here, as the teacher asked: the intro page
  // itself sends the home-screen icon straight back to the site.
  function renderIntroVideo() {
    // Cloudflare (hebrew.shavit.com.au) sends the whole video when a part is asked for, so an
    // iPhone won't play it; GitHub Pages sends parts (as on the intro page).
    var src = location.hostname === "hebrew.shavit.com.au"
      ? "https://israelshavit.github.io/hebrew-class/intro/intro.mp4" : "intro/intro.mp4";
    return el("div", { class: "no-print" }, [
      el("h2", { text: t("What Hebrew Class offers") }),
      el("video", { class: "intro-video", src: src, poster: "intro/poster.jpg", controls: "", playsinline: "", preload: "metadata" }),
      // The video ends on an Add to home screen button, which can't be pressed in a video.
      runningAsApp() ? null : el("p", { class: "intro-video-add" }, [
        el("a", { href: "#/study/icon", text: t("Add Hebrew Class to your home screen") })
      ])
    ]);
  }

  function renderNotFound() {
    return el("section", null, [
      el("a", { class: "back", href: "#/", text: t("← All lessons") }),
      el("h1", { text: t("Lesson not found") }),
      el("p", { class: "lede", text: t("This link may be out of date. Pick a lesson from the list.") })
    ]);
  }

  function renderLesson(lesson) {
    var tab = state.route.tab;
    var study = STUDY_TABS.indexOf(tab) >= 0;
    // Kept short so the word card fits on a phone screen. Self study and Live
    // class are in the top menu, the video is under Resources, and only the
    // sheet (opened from the list of lessons) links back to that list. On the
    // Self study pages the menu is at the top and the title is for screen readers only.
    // So is it for a student on Live class until this lesson is live. On the
    // Quiz and Word by word it shows under the Self study buttons instead, as
    // the lesson chosen from their lists.
    var named = tab === "quiz" || tab === "cards";
    var quietTitle = study || (tab === "live" && !isLiveTeacher() && !liveHere(lesson));
    var title = el("h1", { class: named ? "study-lesson" : quietTitle ? "visually-hidden" : null, text: lessonName(lesson) });
    var head = el("div", { class: "lesson-head no-print" }, [
      tab === "sheet" ? el("a", { class: "back", href: "#/", text: t("← All lessons") }) : null,
      named ? null : title
    ]);
    var body = tab === "quiz" ? renderQuiz(lesson)
      : tab === "cards" ? renderCards(lesson)
      : tab === "resources" ? renderResources(lesson)
      : tab === "live" ? renderLive(lesson)
      : renderSheetTab(lesson);
    return el("section", null, [head, study ? studyNav(tab, lesson) : null, named ? title : null, body]);
  }

  // The Self study menu. The Quiz, Word by word and Resources belong to a
  // lesson: the one that is open, or the one last opened, or the latest one.
  function studyNav(active, lesson) {
    lesson = lesson || currentLesson();
    function item(key, href, text) {
      return el("a", { class: "subtab" + (active === key ? " active" : ""), href: href, "aria-current": active === key ? "page" : null, text: text });
    }
    var quiz = lesson ? lessonPicker("quiz", t("Quiz"), active, lesson) : {};
    var cards = lesson ? lessonPicker("cards", t("Word by word"), active, lesson) : {};
    return el("nav", { class: "subtabs no-print", "aria-label": t("Self study") }, [
      quiz.button,
      cards.button,
      item("word", "#/study/word", t("Word of the day")),
      item("say", "#/study/say", t("How to say")),
      lesson ? item("resources", lessonUrl(lesson, "resources"), t("Resources")) : null,
      item("suggestions", "#/suggestions", t("Suggestions")),
      runningAsApp() ? null : item("icon", "#/study/icon", t("Add to home screen")), // not once it's there
      item("intro", "#/study/intro", t("Intro video")),
      item("guide", "#/guide", t("How to use the site")),
      quiz.menu, // the lesson lists open below all the buttons
      cards.menu
    ]);
  }

  // The Quiz and Word by word buttons open their page for the current lesson,
  // with the list of lessons on top. Choosing one opens that lesson there, and
  // the other Self study pages follow it. Returns { button, menu }.
  // opts.choose, when given, is called with the lesson chosen instead of opening
  // it (a running live class moves there); opts.title replaces the list's title.
  function lessonPicker(tab, text, active, current, opts) {
    opts = opts || {};
    var id = "lesson-menu-" + tab;
    var open = openLessonMenu === tab;
    var menu = el("div", { class: "lesson-menu", id: id, hidden: !open }, [
      el("p", { class: "lesson-menu-title", text: opts.title || t("Choose a lesson") }),
      el("ul", null, shownLessons().map(function (lesson, i) {
        var here = lesson === current;
        return el("li", null, [
          el("a", {
            href: lessonUrl(lesson, tab),
            class: here ? "current" : null,
            "aria-current": here ? (active === tab ? "page" : "true") : null,
            onclick: function (e) {
              closeLessonMenus(); // needed when it's the page already open: the address doesn't change
              if (opts.choose && !here) {
                e.preventDefault();
                opts.choose(lesson);
              }
            }
          }, [
            el("span", { class: "lesson-menu-text" }, [
              el("span", { class: "lesson-menu-number", text: t("Lesson {n}", { n: lesson.number }) + (lesson === releasedLessons()[0] ? " · " + t("Latest") : "") }),
              el("span", { class: "lesson-menu-name", text: localText(lesson, "title") })
            ]),
            here ? el("span", { class: "lesson-menu-check", "aria-hidden": "true", text: "✓" }) : null
          ])
        ]);
      }))
    ]);
    var button = el("button", {
      type: "button",
      class: "subtab subtab-picker" + (active === tab ? " active" : ""),
      "aria-expanded": open ? "true" : "false",
      "aria-controls": id,
      onclick: function (e) {
        // From another page, go to this one first: the button turns blue and
        // the quiz or the cards show behind the list.
        if (active !== tab) {
          closeLessonMenus();
          openLessonMenu = tab;
          focusLessonMenu = e.detail === 0;
          location.hash = lessonUrl(current, tab);
          return;
        }
        var opening = menu.hidden;
        closeLessonMenus();
        if (!opening) return;
        menu.hidden = false;
        openLessonMenu = tab;
        button.setAttribute("aria-expanded", "true");
        // Opened from the keyboard: go straight to the list, which comes after the other buttons.
        if (e.detail === 0) (menu.querySelector("a.current") || menu.querySelector("a")).focus();
      }
    }, [text, chevronIcon()]);
    return { button: button, menu: menu };
  }

  // Closes an open lesson list; returns its button, or null if none was open.
  function closeLessonMenus() {
    var opener = null;
    openLessonMenu = null;
    document.querySelectorAll(".lesson-menu:not([hidden])").forEach(function (menu) {
      menu.hidden = true;
      opener = document.querySelector('[aria-controls="' + menu.id + '"]');
      if (opener) opener.setAttribute("aria-expanded", "false");
    });
    return opener;
  }

  // The lesson's video and picture (more kinds of resource can be added here later).
  function renderResources(lesson) {
    var items = [];
    var picture = localText(lesson, "picture");
    if (lesson.video) {
      items.push(el("a", { class: "resource", href: lesson.video, target: "_blank", rel: "noopener" }, [
        el("span", { class: "resource-icon", "aria-hidden": "true", text: "▶" }),
        el("span", { class: "resource-text" }, [
          el("span", { class: "resource-kind", text: t("Video") }),
          el("span", { class: "resource-title", text: lesson.videoTitle || lesson.video }),
          el("span", { class: "resource-meta", text: t("Opens in a new tab") })
        ])
      ]));
    }
    if (picture) {
      // Opening it on its own lets a phone zoom in on it.
      items.push(el("figure", { class: "resource-picture" }, [
        el("figcaption", { class: "resource-text" }, [
          el("span", { class: "resource-kind", text: t("Picture") }),
          el("span", { class: "resource-title", text: picture.title || "" })
        ]),
        el("a", { href: picture.src, target: "_blank", rel: "noopener" }, [
          el("img", { src: picture.src, alt: picture.title || "", width: picture.width, height: picture.height })
        ]),
        el("a", { class: "resource-meta", href: picture.src, target: "_blank", rel: "noopener", text: t("Open full size") })
      ]));
    }
    return el("div", { class: "resources" }, [
      el("h2", { text: t("Resources"), style: "margin-top:0" }),
      items.length
        ? el("div", { class: "resource-list" }, items)
        : el("p", { class: "notice", text: t("No resources for this lesson yet.") })
    ]);
  }

  function niqqudToggle() {
    return settingToggle(t("Show vowel marks (niqqud)"), "niqqud", "hebrewClass.niqqud");
  }

  // Shown where answers are picked (the quiz and the Word of the day check) and
  // in Word by word, for reading the Hebrew without it. One choice for all of them.
  function trToggle() {
    return settingToggle(t("Show transliteration"), "showTr", "hebrewClass.transliteration");
  }

  // A checkbox for a state flag that this browser remembers.
  function settingToggle(label, key, setting) {
    return el("label", { class: "toggle" }, [
      el("input", {
        type: "checkbox",
        checked: state[key],
        onchange: function (e) {
          state[key] = e.target.checked;
          writeSetting(setting, state[key] ? "1" : "0");
          render();
        }
      }),
      label
    ]);
  }

  /* ---------- Lesson sheet ---------- */

  function renderSheetTab(lesson) {
    var toolbar = el("div", { class: "toolbar no-print" }, [
      niqqudToggle(),
      el("button", { class: "btn primary", type: "button", onclick: function () { window.print(); }, text: t("Print or save as PDF") })
    ]);
    var hint = el("p", { class: "hint no-print", text: t("To download the sheet, press Print and choose “Save as PDF” as the printer.") });
    // fitSheet fills this with one or more pages once it is on screen.
    var pages = el("div", { class: "sheet-pages", id: "sheet-pages" });
    pages.lesson = lesson;
    return el("div", null, [toolbar, hint, pages]);
  }

  // One printed page holding the sections numbered from..to-1 (0-based).
  function buildSheet(lesson, from, to, pageNo, pageCount) {
    var tbody = el("tbody");
    lesson.sections.slice(from, to).forEach(function (section, i) {
      var si = from + i;
      tbody.appendChild(el("tr", { class: "section" }, [
        el("td", { colspan: "3" }, [(si + 1) + ". "].concat(mixed(localText(section, "title"))))
      ]));
      var explanation = localText(section, "explanation");
      if (explanation) {
        tbody.appendChild(el("tr", { class: "explain" }, [
          el("td", { colspan: "3" }, mixed(heb(explanation)))
        ]));
      }
      section.rows.forEach(function (row) {
        tbody.appendChild(el("tr", null, [
          el("td", { text: meaning(row) }),
          el("td", { class: "tr", translate: "no" }, formSpans(row, function (f) {
            return trOf(f) + (f.g ? " (" + genderLetter(f.g) + ")" : "");
          })),
          el("td", { class: "he", lang: "he", dir: "rtl" }, formSpans(row, function (f) {
            return heb(f.he);
          }, true).concat([
            // Sits in the page's right margin so it never changes the sheet's fit.
            speakButton(row.forms.map(function (f) { return f.he; }), "sheet-speak")
          ]))
        ]));
      });
    });

    var table = el("table", null, [
      el("colgroup", null, [
        el("col", { style: "width:36%" }),
        el("col", { style: "width:35%" }),
        el("col", { style: "width:29%" })
      ]),
      el("thead", null, [el("tr", null, [
        el("th", { text: t("English") }),
        el("th", { text: t("Transliteration") }),
        el("th", { class: "he" }, [t("Hebrew") + " ", el("span", { lang: "he", dir: "rtl", text: heb("עִבְרִית") })])
      ])]),
      tbody
    ]);

    var first = pageNo === 1;
    var last = pageNo === pageCount;
    var pageLabel = pageCount > 1 ? t("Page {n} of {count}", { n: pageNo, count: pageCount }) : "";
    var picture = localText(lesson, "picture");
    return el("div", { class: "sheet" }, [
      first ? el("h2", { class: "sheet-title", text: localText(lesson, "title") }) : null,
      el("p", { class: "sheet-subtitle", text: (first
        ? [localText(lesson, "subtitle"), pageLabel]
        : [localText(lesson, "title"), pageLabel]).filter(Boolean).join(" · ") }),
      table,
      // Its width and height let fitSheet measure it before it has loaded.
      last && picture ? el("img", { class: "sheet-picture", src: picture.src, alt: picture.title || "", width: picture.width, height: picture.height }) : null,
      last && lesson.notes ? el("p", { class: "sheet-notes" }, [el("strong", { text: t("Notes: ") }), localText(lesson, "notes")]) : null,
      last && lesson.video ? el("p", { class: "sheet-notes" }, [
        el("strong", { text: t("Video: ") }),
        // The address stays visible so it still works on paper; in a saved PDF it is clickable.
        el("a", { href: lesson.video, target: "_blank", rel: "noopener", text: (lesson.videoTitle ? lesson.videoTitle + " – " : "") + lesson.video })
      ]) : null
    ]);
  }

  // Male and female forms share a line when there is room; each form stays whole.
  // With speakable, clicking a Hebrew form reads just that form aloud.
  function formSpans(row, textOf, speakable) {
    var nodes = [];
    row.forms.forEach(function (f, i) {
      if (i > 0) nodes.push(el("span", { class: "sep", text: " · " }));
      nodes.push(el("span", {
        class: "form" + (speakable ? " speakable" : ""),
        title: speakable ? t("Click to listen") : null,
        onclick: speakable ? function () { speak(f.he); } : null,
        text: textOf(f)
      }));
    });
    return nodes;
  }

  // Lay the sheet out on as few pages as keep the font readable: one page if it
  // fits at READABLE_FONT or more, otherwise split the sections between pages
  // (never inside a section) and pick the split with the largest font.
  function fitSheet() {
    var holder = document.getElementById("sheet-pages");
    if (!holder || !holder.lesson) return;
    var lesson = holder.lesson;
    var n = lesson.sections.length;
    var best = null;
    for (var count = 1; count <= Math.min(MAX_PAGES, Math.max(1, n)); count++) {
      splits(n, count).forEach(function (cuts) {
        var pages = layoutPages(holder, lesson, cuts);
        var size = Math.min.apply(null, pages.map(fitPage));
        if (!best || size > best.size) best = { cuts: cuts, size: size };
      });
      if (best.size >= READABLE_FONT) break;
    }
    // Same font size on every page, so the pages look alike.
    layoutPages(holder, lesson, best.cuts).forEach(function (page) {
      page.firstChild.style.fontSize = best.size + "px";
    });
    scalePage();
  }

  // Every way to cut n sections into count non-empty runs, as lists of start indexes.
  function splits(n, count) {
    if (count === 1) return [[0]];
    var out = [];
    (function pick(cuts, from, left) {
      if (left === 0) { out.push(cuts); return; }
      for (var i = from; i <= n - left; i++) pick(cuts.concat([i]), i + 1, left - 1);
    })([0], 1, count - 1);
    return out;
  }

  function layoutPages(holder, lesson, cuts) {
    holder.textContent = "";
    var pages = cuts.map(function (from, i) {
      var to = i + 1 < cuts.length ? cuts[i + 1] : lesson.sections.length;
      var page = el("div", { class: "page" }, [buildSheet(lesson, from, to, i + 1, cuts.length)]);
      holder.appendChild(el("div", { class: "page-frame" }, [page]));
      return page;
    });
    return pages;
  }

  // Largest font size (in 0.25px steps) at which this page's sheet fits.
  function fitPage(page) {
    var sheet = page.firstChild;
    var maxHeight = PAGE_H - 2 * PAGE_PAD;
    var lo = MIN_FONT * 4;
    var hi = MAX_FONT * 4;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      sheet.style.fontSize = mid / 4 + "px";
      if (sheet.offsetHeight <= maxHeight) lo = mid; else hi = mid - 1;
    }
    sheet.style.fontSize = lo / 4 + "px";
    return lo / 4;
  }

  function scalePage() {
    var frames = document.querySelectorAll("#sheet-pages .page-frame");
    Array.prototype.forEach.call(frames, function (frame) {
      var scale = Math.min(1, frame.clientWidth / PAGE_W);
      frame.firstChild.style.transform = "scale(" + scale + ")";
      frame.style.height = Math.ceil(PAGE_H * scale) + "px";
    });
  }

  /* ---------- Word by word ---------- */

  // Every row of the lesson in order, with its section, for stepping through one at a time.
  function cardList(lesson) {
    var list = [];
    lesson.sections.forEach(function (section, si) {
      section.rows.forEach(function (row) {
        list.push({ row: row, section: section, sectionNo: si + 1 });
      });
    });
    return list;
  }

  function moveCard(step) {
    var c = state.cards;
    if (!c) return;
    var next = Math.max(0, Math.min(c.count - 1, c.index + step));
    if (next === c.index) return;
    c.index = next;
    render();
  }

  function genderLabel(row, g) {
    var toSomeone = TO_MARK.test(row.en);
    if (g === "m") return t(toSomeone ? "To a man" : "Male");
    return t(toSomeone ? "To a woman" : "Female");
  }

  function renderCards(lesson) {
    var list = cardList(lesson);
    if (!state.cards) state.cards = { lessonId: lesson.id, index: 0 };
    var c = state.cards;
    c.count = list.length;
    if (!list.length) return el("p", { class: "notice", text: t("This lesson has no phrases yet.") });
    if (c.index >= list.length) c.index = list.length - 1;
    var first = c.index === 0;
    var last = c.index === list.length - 1;
    var card = wordCard(list[c.index]);
    addSwipe(card);

    var pct = Math.round(((c.index + 1) / list.length) * 100);
    var nav = el("div", { class: "card-nav" }, [
      el("button", { class: "btn", type: "button", disabled: first, onclick: function () { moveCard(-1); }, text: t("← Previous") }),
      el("span", { class: "card-count", "aria-live": "polite", text: (c.index + 1) + " / " + list.length }),
      last
        ? el("button", { class: "btn primary", type: "button", onclick: function () { c.index = 0; render(); }, text: t("Start over") })
        : el("button", { class: "btn primary", type: "button", onclick: function () { moveCard(1); }, text: t("Next word →") })
    ]);

    return el("div", { class: "cards-view" }, [
      el("div", { class: "toolbar study-toolbar no-print" }, [niqqudToggle(), trToggle()]),
      el("div", { class: "progress-bar", "aria-hidden": "true" }, [el("span", { style: "width:" + pct + "%" })]),
      card,
      nav,
      sectionExplanation(list[c.index]),
      el("p", { class: "hint card-hint", text: t("Tip: use the ← → arrow keys to move between words.") })
    ]);
  }

  // One phrase as a big card: section at the top, then English, then Hebrew
  // (both forms when there are two) with transliteration.
  function wordCard(item) {
    return el("div", { class: "card word-card" }, [
      el("p", { class: "card-section" }, [item.sectionNo + ". "].concat(mixed(localText(item.section, "title")))),
      cardBody(item.row)
    ]);
  }

  // The section's explanation goes under the buttons, so on a phone the word
  // and Next are on screen without scrolling.
  function sectionExplanation(item) {
    var text = localText(item.section, "explanation");
    return text ? el("p", { class: "card-explain" }, mixed(heb(text))) : null;
  }

  // English, then each Hebrew form with its transliteration and a listen button.
  function cardBody(row) {
    var forms = row.forms.map(function (f) {
      return el("div", { class: "card-form" }, [
        f.g ? el("span", { class: "card-gender", text: genderLabel(row, f.g) }) : null,
        el("p", { class: "card-he", lang: "he", dir: "rtl", text: heb(f.he) }),
        state.showTr ? el("p", { class: "card-tr", translate: "no", text: trOf(f) }) : null, // hidden to practise reading the Hebrew
        speakButton(f.he, "big")
      ]);
    });

    var en = meaning(row).replace(TO_MARK, "").replace(MF_MARK, "");
    // Whole sentences get smaller type on a phone, so Next still fits on screen.
    var long = en.length > 30 || row.forms.some(function (f) { return plain(f.he).length > 24; });
    return el("div", { class: "card-body" + (long ? " long" : "") }, [
      el("p", { class: "card-en", text: en }),
      el("div", { class: "card-forms" + (forms.length > 1 ? " two" : "") }, forms)
    ]);
  }

  // Swipe left for the next word, right for the previous one.
  function addSwipe(node, move) {
    move = move || moveCard;
    var startX = null;
    var startY = null;
    node.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) { startX = null; return; }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    }, { passive: true });
    node.addEventListener("touchend", function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX;
      var dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
    });
  }

  /* ---------- Quiz ---------- */

  // A lesson's quizzes come in QUIZ_SETS sets, as the teacher asked: the
  // short quizzes, then a timed Advanced Quiz, then the same again. In the
  // Results sheet set s (0, 1) saves its short quizzes as SET_STEP*s + 1 to
  // SET_STEP*s + QUIZ_COUNT and its Advanced Quiz as SET_STEP*s + ADVANCED_QUIZ,
  // so the first set keeps the numbers it had before there was a second.
  // A lesson with pictures (Lesson 7 on, as the teacher asked) has Advanced
  // Quiz 3 after them, with pictures (PICTURE_QUIZ: saved as 29).
  var SET_STEP = 10;
  var ADVANCED_QUIZ = 9;
  var PICTURE_QUIZ = QUIZ_SETS * SET_STEP + ADVANCED_QUIZ;
  var PICTURE_MIN = 4; // pictures a lesson needs for picture questions: one right answer and three others

  // The lesson's phrases that have a picture, each once, no two with the same picture.
  function pictureRows(lesson) {
    var seen = {};
    return gameRows(lesson).filter(function (row) {
      if (!row.picture || seen[row.picture]) return false;
      seen[row.picture] = true;
      return true;
    });
  }

  function hasPictures(lesson) {
    return pictureRows(lesson).length >= PICTURE_MIN;
  }

  // The forms of the phrases with pictures, for the answers to choose from.
  function pictureForms(lesson) {
    return pictureRows(lesson).reduce(function (all, row) { return all.concat(row.forms); }, []);
  }

  function quizSet(number) {
    return Math.floor((number - 1) / SET_STEP);
  }

  function isAdvancedQuiz(number) {
    return number % SET_STEP === ADVANCED_QUIZ;
  }

  // Every quiz of the lesson, in order: { number, part } or { number, advanced }
  // (with pictures: true for Advanced Quiz 3).
  function lessonQuizzes(lesson) {
    var list = [];
    for (var s = 0; s < QUIZ_SETS; s++) {
      quizPlan(lesson, s).forEach(function (part, i) { list.push({ number: s * SET_STEP + i + 1, part: part }); });
      list.push({ number: s * SET_STEP + ADVANCED_QUIZ, advanced: true });
    }
    if (hasPictures(lesson)) list.push({ number: PICTURE_QUIZ, advanced: true, pictures: true });
    return list;
  }

  // The number students see: the second set's short quizzes go on from the
  // first set's (Quiz 5 after Quiz 4), and the Advanced Quizzes are 1, 2 and 3.
  function quizShownNumber(lesson, number) {
    var set = quizSet(number);
    if (isAdvancedQuiz(number)) return set + 1;
    var before = set ? (lesson ? quizPlan(lesson, 0).length : QUIZ_COUNT) * set : 0;
    return before + number - set * SET_STEP;
  }

  // "Quiz 6", "Advanced Quiz 2": in English on the Teacher page.
  function quizName(lesson, number, english) {
    var text = isAdvancedQuiz(number) ? "Advanced Quiz {n}" : "Quiz {n}";
    var n = quizShownNumber(lesson, number);
    return english ? text.replace("{n}", n) : t(text, { n: n });
  }

  // A lesson's phrases are dealt out in a fixed mixed order into up to
  // QUIZ_COUNT short quizzes, so Quiz 1 always covers the same phrases and
  // the quizzes of a set don't repeat each other. The second set deals them
  // again in a new mix, starting from the phrases the first set left out,
  // so between them the two sets cover every phrase. Each quiz is
  // CHOICES_PER_QUIZ multiple-choice questions and one matching round.
  function quizPlan(lesson, set) {
    set = set || 0;
    var plans = lesson.quizPlans || (lesson.quizPlans = []);
    if (plans[set]) return plans[set];
    var seen = {};
    var rows = [];
    lesson.sections.forEach(function (section) {
      section.rows.forEach(function (row) {
        // Two rows with the same Hebrew can't both be in a matching round.
        var key = plain(row.forms[0].he);
        if (seen[key]) return;
        seen[key] = true;
        rows.push(row);
      });
    });
    seededShuffle(rows, hashText(lesson.id));
    var size = CHOICES_PER_QUIZ + PAIRS_PER_QUIZ;
    var count = Math.max(rows.length ? 1 : 0, Math.min(QUIZ_COUNT, Math.floor(rows.length / size)));
    if (set) {
      var used = Math.min(rows.length, count * size);
      var others = seededShuffle(rows.slice(0, used), hashText(lesson.id + "|set " + (set + 1)));
      rows = seededShuffle(rows.slice(used).concat(others).slice(0, used), hashText(lesson.id + "|mix " + (set + 1)));
    }
    var plan = [];
    for (var i = 0; i < count; i++) {
      var chunk = rows.slice(i * size, (i + 1) * size);
      var pairs = chunk.slice(CHOICES_PER_QUIZ);
      // A short lesson: too few left for a matching round, so ask them as choices.
      plan.push(pairs.length >= 3 ? { choice: chunk.slice(0, CHOICES_PER_QUIZ), match: pairs } : { choice: chunk, match: [] });
    }
    plans[set] = plan;
    return plan;
  }

  // The same order every time for the same seed.
  function seededShuffle(list, seed) {
    var s = seed >>> 0;
    function random() {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function anyForm(row) {
    return row.forms[Math.floor(Math.random() * row.forms.length)];
  }

  // Short quiz `number` of the lesson, as saved (see SET_STEP). The matching round counts as one question.
  function buildQuiz(lesson, number) {
    var set = quizSet(number);
    var part = quizPlan(lesson, set)[number - set * SET_STEP - 1];
    var items = part.choice.map(function (row) {
      var form = anyForm(row);
      return { type: "choice", form: form, options: makeOptions(form, lesson.forms), picked: null };
    });
    if (part.match.length) {
      var forms = part.match.map(anyForm);
      items.push({
        type: "match",
        pairs: forms.map(function (form) { return { form: form, matched: false, wrong: false }; }),
        heOrder: shuffle(forms.map(function (_, i) { return i; })),
        selEn: null,
        selHe: null,
        flash: null
      });
    }
    return {
      lessonId: lesson.id,
      number: number,
      index: 0,
      items: items,
      score: 0,
      total: items.length,
      missed: [],
      done: false,
      sendStatus: ""
    };
  }

  function makeOptions(form, allForms) {
    var seen = {};
    seen[plain(form.he)] = true;
    var distractors = [];
    shuffle(allForms.slice()).forEach(function (f) {
      if (distractors.length >= 3 || f.row === form.row || seen[plain(f.he)]) return;
      seen[plain(f.he)] = true;
      distractors.push(f);
    });
    return shuffle([form].concat(distractors));
  }

  function renderQuiz(lesson) {
    var quiz = state.quiz;
    var body;
    if (!quiz) body = renderQuizPicker(lesson);
    else if (quiz.done) body = renderQuizResults(lesson, quiz);
    else if (quiz.advanced) body = renderAdvanced(quiz);
    else {
      var item = quiz.items[quiz.index];
      body = item.type === "choice" ? renderChoice(quiz, item) : renderMatch(quiz, item);
    }
    return el("div", null, [el("div", { class: "toolbar study-toolbar no-print" }, [niqqudToggle(), trToggle()]), body]);
  }

  // The student's best score on each quiz of this lesson: from their report,
  // and from quizzes finished since the page was opened.
  function quizBests(lesson) {
    var best = {};
    function note(number, score, total) {
      if (!total) return;
      number = number || 0; // 0 holds scores from before a lesson had several quizzes
      if (!best[number] || score / total > best[number].score / best[number].total) best[number] = { score: score, total: total };
    }
    if (state.student && state.report.data) {
      state.report.data.results.forEach(function (r) {
        if (r.lessonId === lesson.id) note(r.quiz, r.score, r.total);
      });
    }
    Object.keys(state.quizDone).forEach(function (key) {
      var parts = key.split("|");
      if (parts[0] === lesson.id) note(Number(parts[1]), state.quizDone[key].score, state.quizDone[key].total);
    });
    return best;
  }

  function renderQuizPicker(lesson) {
    if (!quizPlan(lesson).length) return el("p", { class: "notice", text: t("This lesson has no phrases yet.") });
    var quizzes = lessonQuizzes(lesson);
    var best = quizBests(lesson);
    var saving = !!config.resultsUrl && !!state.student;
    var top = null;
    Object.keys(best).forEach(function (n) {
      if (!top || best[n].score / best[n].total > top.score / top.total) top = best[n];
    });
    var intro = t("{n} short quizzes, in two sets that mix the lesson's phrases differently. Each is multiple choice, then a matching round that counts as one question. Take them in any order, as often as you like.", {
      n: quizzes.filter(function (q) { return !q.advanced; }).length
    }) + (saving ? " " + t("Your highest score is the one that counts for this lesson.") : "");
    // One row of buttons per set, each ending with its Advanced Quiz.
    var sets = [];
    quizzes.forEach(function (q) {
      var set = quizSet(q.number);
      (sets[set] || (sets[set] = [])).push(q.advanced ? advancedPick(lesson, q.number, best[q.number]) : quizPick(lesson, q, best[q.number]));
    });
    sets = sets.filter(Boolean);
    return el("div", { class: "card" }, [
      el("h2", { text: t("Choose a quiz"), style: "margin-top:0" }), // the lesson's name is above, under the buttons
      el("p", { text: intro }),
      top ? el("p", { class: "quiz-best" }, [
        t("Your highest score for this lesson:") + " ",
        el("strong", { class: "score-pill " + scoreClass(top.score, top.total), text: top.score + " / " + top.total })
      ]) : null,
      state.student ? null : el("p", { class: "hint", text: t("You're signed in as the teacher, so your scores won't be saved.") }),
    ].concat(sets.map(function (picks) {
      return el("div", { class: "quiz-picks" }, picks);
    }), [
      el("p", { class: "hint", text: t("The Advanced Quizzes are timed, like the live class game: {n} questions both ways, and faster answers score more points.", { n: Math.min(ADVANCED_SIZE, gameRows(lesson).length) }) +
        (hasPictures(lesson) ? " " + t("Advanced Quiz 3 shows pictures: choose the Hebrew for each one.") : "") })
    ]));
  }

  // How many questions an Advanced Quiz asks.
  function advancedSize(lesson, number) {
    return Math.min(ADVANCED_SIZE, (number === PICTURE_QUIZ ? pictureRows(lesson) : gameRows(lesson)).length);
  }

  function quizPick(lesson, q, mine) {
    return el("button", {
      class: "quiz-pick",
      type: "button",
      onclick: function () { state.quiz = buildQuiz(lesson, q.number); render(); }
    }, [
      el("span", { class: "quiz-pick-name", text: quizName(lesson, q.number) }),
      el("span", { class: "quiz-pick-meta", text: t("{n} questions", { n: q.part.choice.length + (q.part.match.length ? 1 : 0) }) }),
      mine
        ? el("span", { class: "score-pill " + scoreClass(mine.score, mine.total), text: t("Best {score}", { score: mine.score + " / " + mine.total }) })
        : el("span", { class: "quiz-pick-meta", text: t("Not taken yet") })
    ]);
  }

  function advancedPick(lesson, number, mine) {
    return el("button", {
      class: "quiz-pick advanced",
      type: "button",
      onclick: function () { state.quiz = buildAdvanced(lesson, number); render(); }
    }, [
      el("span", { class: "quiz-pick-name", text: quizName(lesson, number) }),
      el("span", { class: "quiz-pick-meta", text: t("{n} timed questions", { n: advancedSize(lesson, number) }) }),
      mine
        ? el("span", { class: "score-pill " + scoreClass(mine.score, mine.total), text: t("Best {score}", { score: mine.score + " / " + mine.total }) })
        : el("span", { class: "quiz-pick-meta", text: t("Not taken yet") })
    ]);
  }

  function renderProgress(quiz) {
    var pct = Math.round((quiz.index / quiz.items.length) * 100);
    return [
      el("p", { class: "quiz-progress", text: t("Quiz {n} · Question {q} of {count} · Score {score}", { n: quizShownNumber(findLesson(quiz.lessonId), quiz.number), q: quiz.index + 1, count: quiz.items.length, score: quiz.score }) }),
      el("div", { class: "progress-bar", "aria-hidden": "true" }, [el("span", { style: "width:" + pct + "%" })])
    ];
  }

  function renderChoice(quiz, item) {
    var answered = item.picked !== null;
    var options = el("div", { class: "options" }, item.options.map(function (opt) {
      var cls = "option";
      if (answered) {
        if (opt === item.form) cls += " correct";
        else if (opt === item.picked) cls += " wrong";
        else cls += " faded";
      }
      // The listen button sits beside the option, not inside it (buttons can't nest).
      return el("div", { class: "option-row" }, [
        el("button", {
          class: cls,
          type: "button",
          lang: "he",
          dir: "rtl",
          disabled: answered,
          onclick: function () { answerChoice(quiz, item, opt); }
        }, heWithTr(opt)),
        speakButton(opt.he, "option-speak")
      ]);
    }));

    var children = renderProgress(quiz).concat([
      el("p", { class: "prompt", text: promptFor(item.form) }),
      options
    ]);
    if (answered) {
      var right = item.picked === item.form;
      children.push(el("p", { class: "feedback " + (right ? "good" : "bad") }, [
        right ? t("Correct!") + " " : t("Not quite. The answer is") + " ",
        right ? null : el("span", { lang: "he", dir: "rtl", text: heb(item.form.he) }),
        right ? null : " ",
        el("span", { class: "tr", translate: "no", text: "(" + trOf(item.form) + ")" }),
        " ",
        speakButton(item.form.he)
      ]));
      children.push(nextButton(quiz));
    }
    return el("div", { class: "card" }, children);
  }

  // A Hebrew answer button's content: the Hebrew, then its transliteration
  // (on the left of the button, or under the Hebrew when there's no room),
  // unless the student has turned it off.
  function heWithTr(form) {
    return [
      el("span", { class: "opt-he", text: heb(form.he) }),
      form.tr && state.showTr ? el("span", { class: "opt-tr", lang: "en", dir: "ltr", translate: "no", text: trOf(form) }) : null
    ];
  }

  function answerChoice(quiz, item, opt) {
    if (item.picked !== null) return;
    item.picked = opt;
    if (opt === item.form) quiz.score++;
    else quiz.missed.push(item.form);
    render();
  }

  function renderMatch(quiz, round) {
    var done = round.pairs.every(function (p) { return p.matched; });
    function itemClass(side, i) {
      var cls = "match-item " + side;
      if (round.pairs[i].matched) cls += " matched";
      else if (round.flash && round.flash[side === "en" ? 0 : 1] === i) cls += " wrong";
      else if ((side === "en" ? round.selEn : round.selHe) === i) cls += " selected";
      return cls;
    }
    var enCol = el("div", { class: "match-col" }, round.pairs.map(function (pair, i) {
      return el("button", {
        class: itemClass("en", i),
        type: "button",
        disabled: pair.matched,
        "aria-pressed": round.selEn === i ? "true" : "false",
        onclick: function () { pickMatch(quiz, round, "en", i); },
        text: promptFor(pair.form)
      });
    }));
    var heCol = el("div", { class: "match-col" }, round.heOrder.map(function (i) {
      return el("button", {
        class: itemClass("he", i),
        type: "button",
        lang: "he",
        dir: "rtl",
        disabled: round.pairs[i].matched,
        "aria-pressed": round.selHe === i ? "true" : "false",
        onclick: function () { pickMatch(quiz, round, "he", i); }
      }, heWithTr(round.pairs[i].form));
    }));
    var children = renderProgress(quiz).concat([
      el("p", { class: "prompt", text: t("Match each English phrase to its Hebrew.") }),
      el("p", { class: "hint", style: "margin-top:-12px", text: t("This round is one question: match them all without a wrong pairing to get the point.") }),
      el("div", { class: "match-grid" }, [enCol, heCol])
    ]);
    if (done) {
      var clean = round.pairs.every(function (p) { return !p.wrong; });
      children.push(el("p", { class: "feedback " + (clean ? "good" : "bad"), text: clean ? t("All matched, with no mistakes!") : t("All matched, but with a wrong pairing on the way, so no point this time.") }));
      children.push(nextButton(quiz));
    }
    return el("div", { class: "card" }, children);
  }

  function pickMatch(quiz, round, side, i) {
    if (round.pairs[i].matched || round.flash) return;
    if (side === "en") round.selEn = i; else round.selHe = i;
    if (round.selEn !== null && round.selHe !== null) {
      var e = round.selEn;
      var h = round.selHe;
      round.selEn = null;
      round.selHe = null;
      if (e === h) {
        var pair = round.pairs[e];
        pair.matched = true;
        if (pair.wrong) quiz.missed.push(pair.form);
        // The round is one question: a point when every pair was right first time.
        if (round.pairs.every(function (p) { return p.matched && !p.wrong; })) quiz.score++;
      } else {
        round.pairs[e].wrong = true;
        round.flash = [e, h];
        setTimeout(function () {
          round.flash = null;
          if (state.quiz === quiz) render();
        }, 700);
      }
    }
    render();
  }

  function nextButton(quiz) {
    var last = quiz.index === quiz.items.length - 1;
    return el("div", { class: "actions" }, [
      el("button", {
        class: "btn primary",
        type: "button",
        text: last ? t("See my score") : t("Next"),
        onclick: function () {
          if (last) finishQuiz(quiz);
          else quiz.index++;
          render();
        }
      })
    ]);
  }

  function finishQuiz(quiz) {
    quiz.done = true;
    clearTimeout(quiz.timer); // the Advanced Quiz's countdown
    var key = quiz.lessonId + "|" + quiz.number;
    var before = state.quizDone[key];
    if (!before || quiz.score / quiz.total > before.score / before.total) state.quizDone[key] = { score: quiz.score, total: quiz.total };
    if (!config.resultsUrl || !state.student) return;
    var lesson = findLesson(quiz.lessonId);
    quiz.sendStatus = "sending";
    state.report.data = null;
    var payload = {
      student: state.student.name,
      token: state.student.token,
      lessonId: quiz.lessonId,
      lessonTitle: lesson ? lesson.title : "",
      quiz: quiz.number,
      score: quiz.score,
      total: quiz.total,
      missed: quiz.missed.map(function (f) { return promptFor(f, "en") + " = " + plain(f.he); }).join("; "),
      finishedAt: new Date().toISOString()
    };
    callBackend(payload).then(function (res) {
      quiz.sendStatus = res && res.ok ? "sent" : "failed";
      if (res && res.ok) boardChanged();
    }, function () {
      quiz.sendStatus = "failed";
    }).then(function () {
      if (state.quiz === quiz) render();
    });
  }

  function renderQuizResults(lesson, quiz) {
    var pct = quiz.total ? Math.round((quiz.score / quiz.total) * 100) : 0;
    var message = pct === 100 ? t("Perfect! מְצוּיָן") : pct >= 80 ? t("Great work!") : pct >= 50 ? t("Good effort. Review the phrases below and try again.") : t("Keep practising with the lesson sheet, then try again.");
    var children = [
      el("p", { class: "quiz-progress", text: t(quiz.advanced ? "Advanced Quiz {n} · Your score" : "Quiz {n} · Your score", { n: quizShownNumber(lesson, quiz.number) }) }),
      el("p", { class: "score", text: quiz.score + " / " + quiz.total }),
      quiz.advanced ? el("p", { class: "game-points big", text: gamePointsText(quiz.points) }) : null,
      el("p", { text: message })
    ];
    if (quiz.missed.length) {
      children.push(el("div", { class: "missed" }, [
        el("h3", { text: t("Phrases to review") }),
        el("ul", null, quiz.missed.map(function (f) {
          return el("li", null, [
            el("strong", { text: promptFor(f) }),
            el("span", { class: "he", lang: "he", dir: "rtl", text: heb(f.he) }),
            el("span", { class: "tr", translate: "no", text: trOf(f) }),
            " ",
            speakButton(f.he)
          ]);
        }))
      ]));
    }
    if (quiz.sendStatus) {
      var statusText = {
        sending: t("Saving your score…"),
        sent: t("Your score was saved in your progress report."),
        failed: t("Your score could not be saved. Check your connection and take the quiz again, or tell your teacher.")
      }[quiz.sendStatus];
      children.push(el("p", { class: "send-status" + (quiz.sendStatus === "failed" ? " bad" : ""), text: statusText }));
    }
    children.push(el("div", { class: "actions" }, [
      el("button", {
        class: "btn primary",
        type: "button",
        text: t("Choose another quiz"), // there's always the Advanced Quiz too
        onclick: function () { state.quiz = null; render(); }
      }),
      el("button", {
        class: "btn",
        type: "button",
        text: t("Try this one again"),
        onclick: function () { state.quiz = quiz.advanced ? buildAdvanced(lesson, quiz.number) : buildQuiz(lesson, quiz.number); render(); }
      }),
      el("a", { class: "btn", href: lessonUrl(lesson, "sheet"), text: t("Back to the lesson sheet") })
    ]));
    // Just after a score is saved: a good moment to ask for an email or a PIN.
    var remind = quiz.sendStatus === "sent" ? renderDetailsReminder() : null;
    return el("div", null, [el("div", { class: "card" }, children), remind]);
  }

  /* ---------- Advanced Quiz ----------
     The last quiz of each set (see QUIZ_SETS), as the teacher asked: the live
     class game, played alone. ADVANCED_SIZE timed questions on the lesson's phrases, both
     ways (the meaning to choose the Hebrew for, or the Hebrew to choose the
     meaning of), four answers marked א ב ג ד, and points like the game: 500 to
     1,000 for a right answer (more the faster), plus a bonus for answers right
     in a row. It's saved like the other quizzes, as right answers out of the
     questions, under quiz number ADVANCED_QUIZ (19 for the second set's). Each
     try asks ADVANCED_SIZE phrases picked afresh from the whole lesson.
     Advanced Quiz 3 (PICTURE_QUIZ) is the same with the lesson's pictures:
     each shows one, to choose its Hebrew from four with pictures too. */

  var ADVANCED_SIZE = 10;
  var ADVANCED_SECONDS = 15;
  var ADVANCED_READY_MS = 1500; // "Get ready!" before each question

  function buildAdvanced(lesson, number) {
    var first = Math.random() < 0.5 ? 0 : 1;
    var pictures = number === PICTURE_QUIZ;
    var pool = pictures ? pictureForms(lesson) : lesson.forms;
    var questions = shuffle(pictures ? pictureRows(lesson) : gameRows(lesson)).slice(0, ADVANCED_SIZE).map(function (row, i) {
      var form = anyForm(row);
      return { ask: pictures ? "picture" : (i + first) % 2 ? "he" : "meaning", form: form, options: gameOptions(form, pool), picked: null, points: 0, bonus: 0 };
    });
    var quiz = {
      advanced: true,
      lessonId: lesson.id,
      number: number || ADVANCED_QUIZ,
      questions: questions,
      index: 0,
      stage: "ready",   // "ready", "open", then "answered" (also when the time ran out)
      opensAt: 0,
      points: 0,
      streak: 0,
      score: 0,         // right answers, which is what's saved
      total: questions.length,
      missed: [],
      done: false,
      sendStatus: "",
      timer: null,
      count: null,      // the number counting down
      worth: null       // what a right answer is worth now
    };
    openAdvanced(quiz);
    return quiz;
  }

  function openAdvanced(quiz) {
    clearTimeout(quiz.timer);
    quiz.stage = "ready";
    quiz.opensAt = Date.now() + ADVANCED_READY_MS;
    quiz.timer = setTimeout(function () { advancedTick(quiz); }, ADVANCED_READY_MS);
  }

  // Opens the question when it's ready, counts down, and closes it when the time is up.
  function advancedTick(quiz) {
    clearTimeout(quiz.timer);
    if (state.quiz !== quiz || quiz.done) return;
    var now = Date.now();
    if (quiz.stage === "ready") {
      quiz.stage = "open";
      render();
    }
    if (quiz.stage !== "open") return;
    var left = quiz.opensAt + ADVANCED_SECONDS * 1000 - now;
    if (left <= 0) {
      answerAdvanced(quiz, null); // time's up
      return;
    }
    if (quiz.count) quiz.count.textContent = String(Math.ceil(left / 1000));
    if (quiz.worth) quiz.worth.textContent = gameWorthText(gameWorth(now - quiz.opensAt, ADVANCED_SECONDS));
    quiz.timer = setTimeout(function () { advancedTick(quiz); }, Math.min(100, left));
  }

  function answerAdvanced(quiz, option) {
    if (quiz.stage !== "open") return;
    clearTimeout(quiz.timer);
    var q = quiz.questions[quiz.index];
    var ms = Math.min(ADVANCED_SECONDS * 1000, Date.now() - quiz.opensAt);
    q.picked = option;
    if (option === q.form) {
      q.points = gameWorth(ms, ADVANCED_SECONDS);
      quiz.streak += 1;
      q.bonus = Math.min(300, 100 * (quiz.streak - 1)); // as in the live game
      quiz.points += q.points + q.bonus;
      quiz.score += 1;
      gameSound("right");
    } else {
      quiz.streak = 0;
      quiz.missed.push(q.form);
      gameSound("wrong");
    }
    quiz.stage = "answered";
    render();
  }

  function nextAdvanced(quiz) {
    if (quiz.index < quiz.questions.length - 1) {
      quiz.index += 1;
      openAdvanced(quiz);
    } else {
      finishQuiz(quiz);
      gameSound("win");
    }
    render();
  }

  function renderAdvanced(quiz) {
    var q = quiz.questions[quiz.index];
    quiz.count = null;
    quiz.worth = null;
    var head = el("div", { class: "game-head" }, [
      el("span", { class: "game-step", text: quizName(findLesson(quiz.lessonId), quiz.number) + " · " + t("Question {q} of {count}", { q: quiz.index + 1, count: quiz.questions.length }) }),
      el("span", { class: "game-points", text: gamePointsText(quiz.points) })
    ]);
    if (quiz.stage === "ready") {
      return el("section", { class: "card game-card" }, [
        head,
        el("p", { class: "game-ready", text: t("Get ready!") }),
        el("p", { class: "hint game-ready-hint", text: gameReadyHint(q.ask) })
      ]);
    }
    var open = quiz.stage === "open";
    var nodes = [head];
    if (open) {
      var left = Math.max(0, quiz.opensAt + ADVANCED_SECONDS * 1000 - Date.now());
      quiz.count = el("span", { class: "game-count", "aria-hidden": "true", text: String(Math.ceil(left / 1000)) });
      head.appendChild(quiz.count);
      nodes.push(el("div", { class: "game-time", "aria-hidden": "true" }, [el("span", {
        style: "animation-duration:" + ADVANCED_SECONDS + "s;animation-delay:-" + ((ADVANCED_SECONDS * 1000 - left) / 1000).toFixed(2) + "s"
      })]));
      quiz.worth = el("p", { class: "game-worth", "aria-hidden": "true", text: gameWorthText(gameWorth(Date.now() - quiz.opensAt, ADVANCED_SECONDS)) });
      nodes.push(quiz.worth);
    } else {
      nodes.push(el("div", { class: "game-time done", "aria-hidden": "true" }, [el("span")]));
    }
    nodes.push(gamePrompt(q.ask, q.form));
    nodes.push(el("div", { class: "game-tiles" + (q.ask === "he" ? " meanings" : "") }, q.options.map(function (form, i) {
      var cls = "game-tile game-c" + (i + 1);
      if (!open) cls += form === q.form ? " right" : form === q.picked ? " wrong" : " dim";
      var text = q.ask === "he"
        ? [el("span", { class: "game-tile-text", text: promptFor(form) })]
        : [
          el("span", { class: "game-tile-text", lang: "he", dir: "rtl", text: heb(form.he) }),
          form.tr && state.showTr ? el("span", { class: "game-tile-tr", translate: "no", text: trOf(form) }) : null
        ];
      return el("button", {
        class: cls, type: "button", disabled: !open,
        onclick: function () { answerAdvanced(quiz, form); }
      }, [el("span", { class: "game-mark", lang: "he", "aria-hidden": "true", text: GAME_MARKS[i] })].concat(text, [
        !open && form === q.form ? el("span", { class: "game-tick", text: "✓" }) : null
      ]));
    })));
    if (!open) {
      var right = q.picked === q.form;
      nodes.push(el("div", { class: "game-result " + (right ? "good" : "bad"), "aria-live": "polite" }, [
        el("p", { class: "game-result-head", text: right ? t("Correct!") + " +" + (q.points + q.bonus).toLocaleString(dateLocale()) : q.picked ? t("Not this time") : t("Time's up!") }),
        right && q.bonus ? el("p", { text: t("With a {bonus}-point bonus for {n} right in a row!", { bonus: q.bonus, n: quiz.streak }) }) : null
      ]));
      nodes.push(el("p", { class: "game-answer" }, [
        el("span", { lang: "he", dir: "rtl", text: heb(q.form.he) }), " ",
        q.form.tr ? el("span", { class: "tr", translate: "no", text: "(" + trOf(q.form) + ")" }) : null,
        " = " + promptFor(q.form) + " ",
        speakButton(q.form.he)
      ]));
      var last = quiz.index === quiz.questions.length - 1;
      nodes.push(el("div", { class: "actions" }, [el("button", {
        class: "btn primary", type: "button",
        text: last ? t("See my score") : t("Next question →"),
        onclick: function () { nextAdvanced(quiz); }
      })]));
    }
    return el("section", { class: "card game-card" }, nodes);
  }

  /* ---------- Self study: Word of the day and How to say ---------- */

  var NOT_CONNECTED = "This needs the Google script connected (see README.md).";
  var NOT_SWITCHED_ON = "This isn't switched on yet. Teacher: update the Google script (see README.md).";

  // A message for a reply that isn't ok. An older Google script answers
  // "bad-request" to anything it doesn't know.
  function backendMessage(res, fallback) {
    var error = res && res.error;
    if (error === "bad-request") return t(NOT_SWITCHED_ON);
    if (error === "sign-in") return t("This name is protected by a PIN. Sign out, then sign in again with the PIN.");
    if (error === "wrong-passcode") return t("The teacher passcode didn't work. Sign out and sign in again.");
    return t(fallback);
  }

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  // Local calendar day as YYYY-MM-DD.
  function dayKey(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  function parseDay(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function hashText(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // The word list in words/daily-words.js and the phrases in
  // words/daily-phrases.js, each in the same shape as a lesson.
  var dailyWords = null;
  var dailyPhrases = null;

  HC.setDailyWords = function (sections) {
    dailyWords = normalizeLesson({ id: "daily-words", title: t("Word of the day"), sections: sections });
    seededShuffle(dailyWords.order = cardList(dailyWords), hashText("daily-words"));
  };

  HC.setDailyPhrases = function (sections) {
    dailyPhrases = normalizeLesson({ id: "daily-phrases", title: t("Phrase of the day"), sections: sections });
    dailyPhrases.forms.forEach(function (form) { form.row.phrase = true; });
    seededShuffle(dailyPhrases.order = cardList(dailyPhrases), hashText("daily-phrases"));
  };

  // The day after this one brings the first phrase; from then on a phrase
  // every other day, as the teacher asked. The days before stay as they were.
  var PHRASES_FROM = "2026-11-24";

  // The Hebrew letters of a text, its words one space apart, without niqqud.
  function hebrewWords(text) {
    return plain(text).split(/[^\u05D0-\u05EA]+/).filter(Boolean);
  }

  // Every Hebrew word used in the lessons taught up to this day.
  function taughtWords(day) {
    var seen = {};
    lessons.forEach(function (lesson) {
      if (lesson.date && lesson.date > day) return;
      lesson.forms.forEach(function (form) {
        hebrewWords(form.he).forEach(function (word) { seen[word] = true; });
      });
    });
    return seen;
  }

  // The Hebrew of those lessons, to look for a phrase in: " word word | word \u2026 ".
  function taughtText(day) {
    var text = " ";
    lessons.forEach(function (lesson) {
      if (lesson.date && lesson.date > day) return;
      lesson.forms.forEach(function (form) { text += hebrewWords(form.he).join(" ") + " | "; });
    });
    return text;
  }

  function dayNumber(date) {
    return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  }

  // The same word or phrase for everyone on a given day. Each list is walked
  // in a fixed mixed order, one step each time, so nothing repeats until all
  // have been shown; one the class has already met in a lesson is passed over.
  // Words keep the order they had before phrases came in.
  function wordOfDay(day) {
    var date = parseDay(day);
    if (!date) return null;
    var step = dayNumber(date);
    var from = dayNumber(parseDay(PHRASES_FROM));
    if (step > from && dailyPhrases) {
      var since = step - from;
      if (since % 2) {
        var text = taughtText(day);
        return pickOfDay(dailyPhrases.order, (since - 1) / 2, function (item) {
          return text.indexOf(" " + hebrewWords(item.row.forms[0].he).join(" ") + " ") >= 0;
        });
      }
      step = from + since / 2;
    }
    var taught = taughtWords(day);
    return pickOfDay(dailyWords ? dailyWords.order : [], step, function (item) {
      return taught[plain(item.row.forms[0].he)];
    });
  }

  function pickOfDay(order, step, taught) {
    if (!order.length) return null;
    for (var i = 0; i < order.length; i++) {
      var item = order[(step + i) % order.length];
      if (!taught(item)) return item;
    }
    return order[step % order.length];
  }

  function practisedKey(day) {
    return day + "|" + (state.student ? studentKey(state.student.name) : "teacher");
  }

  function renderStudy() {
    var tab = state.route.tab;
    return el("section", null, [
      // No visible title: the menu sits at the top, so the word fits on a phone.
      el("h1", { class: "visually-hidden", text: t("Self study") }),
      studyNav(tab, null),
      tab === "say" ? renderSay() : tab === "icon" ? renderHomeScreenIcon() : tab === "intro" ? renderIntroVideo() : renderWordOfDay()
    ]);
  }

  // Besides today's word, a student can catch up on the words of this many days before.
  var WORD_DAYS_BACK = 7;

  // Today first, then the days before it.
  function wordDays(today) {
    var date = parseDay(today);
    var days = [];
    for (var i = 0; i <= WORD_DAYS_BACK; i++) days.push(dayKey(addDays(date, -i)));
    return days;
  }

  // Whether the word of that day has been practised: saved in the student's
  // report, done since the page opened, or (today's) on this browser.
  function practisedWord(day) {
    if (state.wotdPractised[practisedKey(day)]) return true;
    if (day === dayKey(new Date()) && readSetting("hebrewClass.wotdDone", "") === practisedKey(day)) return true;
    var data = state.student && state.report.data;
    return !!(data && data.practice.some(function (p) { return p.day === day; }));
  }

  function renderWordOfDay() {
    var today = dayKey(new Date());
    var days = wordDays(today);
    var day = days.indexOf(state.wotdDay) >= 0 ? state.wotdDay : today; // back to today once a chosen day is too old
    if (!state.wotd || state.wotd.day !== day) {
      var entry = wordOfDay(day);
      state.wotd = entry && {
        day: day,
        row: entry.row,
        phrase: !!entry.row.phrase,
        form: entry.row.forms[0],
        step: "learn",
        options: null,
        picked: null,
        saved: ""
      };
    }
    var w = state.wotd;
    if (!w) return el("p", { class: "notice", text: t("There is no word of the day yet.") });
    // The word's own page always shows its transliteration; the checkbox is for the check.
    var toolbar = el("div", { class: "toolbar study-toolbar no-print" }, [niqqudToggle(), trToggle()]);
    return el("div", { class: "cards-view" }, w.step === "ask" ? [toolbar, renderWordCheck(w)] : [
      toolbar,
      renderWordLearn(w, day === today),
      renderWordDays(days, day)
    ]);
  }

  // Today's word and the past week's: a student who missed a day can catch up.
  function renderWordDays(days, chosen) {
    return el("div", { class: "wotd-days no-print" }, [
      el("p", { class: "wotd-days-title", id: "wotd-days-title", text: t("Catch up on the past week's words and phrases") }),
      el("div", { class: "wotd-day-list", role: "group", "aria-labelledby": "wotd-days-title" }, days.map(function (day, i) {
        var done = practisedWord(day);
        var date = parseDay(day);
        var label = i === 0 ? t("Today") : i === 1 ? t("Yesterday")
          : date.toLocaleDateString(dateLocale(), { weekday: "short" }) + " " + date.getDate(); // "Sun 15"
        return el("button", {
          type: "button",
          class: "subtab wotd-day" + (day === chosen ? " active" : ""),
          "aria-pressed": day === chosen ? "true" : "false",
          onclick: function () {
            if (day === chosen) return;
            state.wotdDay = day;
            stopSpeaking();
            render();
          }
        }, [
          label,
          done ? el("span", { class: "wotd-day-done", "aria-hidden": "true", text: "✓" }) : null,
          done ? el("span", { class: "visually-hidden", text: t(", practised") }) : null
        ]);
      }))
    ]);
  }

  function renderWordLearn(w, isToday) {
    var done = practisedWord(w.day);
    var savedText = {
      saving: t("Saving…"),
      saved: t("Saved in your progress report."),
      failed: t("Couldn't save this in your progress report. Check your connection and practise again."),
      off: t(NOT_SWITCHED_ON),
      pin: backendMessage({ error: "sign-in" })
    }[w.saved];
    var tomorrow = isToday && done && wordOfDay(dayKey(addDays(parseDay(w.day), 1)));
    var comeBack = tomorrow && tomorrow.row.phrase ? t("Practised today. Come back tomorrow for a new phrase.") : t("Practised today. Come back tomorrow for a new word.");
    return el("div", null, [
      el("div", { class: "card word-card wotd-card" }, [
        el("p", { class: "card-section", text: (w.phrase ? t("Phrase of the day") : t("Word of the day")) + " · " + formatDate(w.day) }),
        cardBody(w.row)
      ]),
      done ? el("p", { class: "notice good", role: "status", text: isToday ? comeBack : w.phrase ? t("You've practised this phrase.") : t("You've practised this word.") }) : null,
      savedText ? el("p", { class: "send-status" + (w.saved === "saving" || w.saved === "saved" ? "" : " bad"), text: savedText }) : null,
      !state.student ? el("p", { class: "hint", text: t("You're signed in as the teacher, so your practice isn't recorded.") }) : null,
      el("div", { class: "actions wotd-actions" }, [
        el("button", {
          class: "btn" + (done ? "" : " primary"),
          type: "button",
          text: done ? t("Practise again") : w.phrase ? t("Practise this phrase") : t("Practise this word"),
          onclick: function () {
            w.step = "ask";
            w.picked = null;
            w.options = makeOptions(w.form, (w.phrase ? dailyPhrases : dailyWords).forms);
            stopSpeaking();
            render();
          }
        })
      ])
    ]);
  }

  // The word is hidden; pick its Hebrew from four.
  function renderWordCheck(w) {
    var wrong = w.picked !== null && w.picked !== w.form;
    // Each choice has its own listen button, beside it as in the lesson quiz.
    var options = el("div", { class: "options" }, w.options.map(function (opt) {
      return el("div", { class: "option-row" }, [
        el("button", {
          class: "option" + (wrong && opt === w.picked ? " wrong" : ""),
          type: "button",
          lang: "he",
          dir: "rtl",
          disabled: wrong,
          onclick: function () { answerWord(w, opt); }
        }, heWithTr(opt)),
        speakButton(opt.he, "option-speak")
      ]);
    }));
    return el("div", { class: "card" }, [
      el("p", { class: "quiz-progress", text: w.phrase ? t("Phrase of the day · Which one is it?") : t("Word of the day · Which one is it?") }),
      el("p", { class: "prompt", text: promptFor(w.form) }),
      options,
      wrong ? el("p", { class: "feedback bad", role: "status", text: w.phrase ? t("Not quite. Look at the phrase again, then try once more.") : t("Not quite. Look at the word again, then try once more.") }) : null,
      wrong ? el("div", { class: "actions" }, [
        el("button", { class: "btn primary", type: "button", text: t("Back"), onclick: function () { w.step = "learn"; render(); } })
      ]) : null
    ]);
  }

  function answerWord(w, opt) {
    w.picked = opt;
    if (opt !== w.form) { render(); return; }
    w.step = "learn";
    state.wotdPractised[practisedKey(w.day)] = true;
    if (w.day === dayKey(new Date())) writeSetting("hebrewClass.wotdDone", practisedKey(w.day));
    if (state.student && config.resultsUrl) {
      w.saved = "saving";
      callBackend(asStudent({ action: "practice", day: w.day, word: w.row.en })).then(function (res) {
        w.saved = res && res.ok ? "saved" : res && res.error === "bad-request" ? "off" : res && res.error === "sign-in" ? "pin" : "failed";
        if (res && res.ok) {
          // Kept in the report already loaded, which also marks the day's button.
          var data = state.report.data;
          if (data && !data.practice.some(function (p) { return p.day === w.day; })) {
            data.practice.push({ at: new Date().toISOString(), student: state.student.name, day: w.day, word: w.row.en });
          }
          boardChanged();
        }
      }, function () {
        w.saved = "failed";
      }).then(function () {
        if (state.wotd === w && state.route.view === "study" && state.route.tab === "word") render();
      });
    }
    render();
  }

  /* How to say: type or say a short English phrase and get Google's Hebrew. */

  var SAY_MAX = 80;
  var LISTEN_MS = 6000;
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var recognition = null;

  function renderSay() {
    var say = state.say;
    if (!config.resultsUrl) return el("p", { class: "notice", text: t(NOT_CONNECTED) });
    var input = el("input", {
      type: "text",
      id: "say-text",
      required: true,
      maxlength: String(SAY_MAX),
      autocomplete: "off",
      placeholder: t("For example: Where is the bus stop?"),
      value: say.text,
      oninput: function (e) { say.text = e.target.value; }
    });
    var form = el("form", {
      class: "card",
      onsubmit: function (e) {
        e.preventDefault();
        translatePhrase(input.value);
      }
    }, [
      el("div", { class: "field wide" }, [
        el("label", { for: "say-text", text: t("A word or short phrase in English") }),
        // The microphone sits at the end of the box: say the phrase instead of typing it.
        el("div", { class: "say-input" + (Recognition ? " with-mic" : "") }, [input, Recognition ? micButton(say) : null])
      ]),
      say.listening ? el("p", { class: "say-listening", role: "status", text: t("Listening… say the phrase in English. Tap the microphone to stop.") }) : null,
      el("div", { class: "actions" }, [
        el("button", { class: "btn primary", type: "submit", disabled: say.busy, text: say.busy ? t("Translating…") : t("Translate to Hebrew") })
      ]),
      Recognition ? null : el("p", { class: "hint", text: t("To say the phrase instead of typing it, open the site in Chrome, Edge or Safari.") }),
      say.error ? el("p", { class: "notice error", role: "alert", text: say.error }) : null
    ]);
    var result = say.result ? el("div", { class: "card word-card say-result", "aria-live": "polite" }, [
      el("div", { class: "card-body" }, [
        el("p", { class: "card-en", text: say.result.text }),
        el("p", { class: "card-he", lang: "he", dir: "rtl", text: say.result.hebrew }),
        speakButton(say.result.hebrew, "big")
      ])
    ]) : null;
    return el("div", { class: "cards-view" }, [
      form,
      result,
      el("p", { class: "hint", text: t("This is Google's automatic translation, without vowel marks. It may pick the male or the female form, and it can be wrong, so check with your teacher. What you type is sent to Google to be translated.") })
    ]);
  }

  function micButton(say) {
    var btn = el("button", {
      class: "mic-btn" + (say.listening ? " listening" : ""),
      type: "button",
      disabled: say.busy,
      title: say.listening ? t("Stop listening") : t("Say it instead"),
      "aria-label": say.listening ? t("Stop listening") : t("Say it instead of typing"),
      "aria-pressed": say.listening ? "true" : "false",
      onclick: function () { if (say.listening) stopListening(); else startListening(); }
    });
    btn.appendChild(micIcon());
    return btn;
  }

  function translatePhrase(text) {
    var say = state.say;
    text = String(text || "").trim().replace(/\s+/g, " ").slice(0, SAY_MAX);
    if (!text || say.busy) return;
    say.text = text;
    say.busy = true;
    say.error = "";
    render();
    var from = uiLang; // the language the phrase is typed or said in
    callBackend({ action: "translate", text: text, from: from }).then(function (res) {
      if (res && res.ok && res.hebrew && from !== "en" && res.from !== from) {
        // A Google script from before this language translates from English (or Spanish) only.
        say.error = t(NOT_SWITCHED_ON);
      } else if (res && res.ok && res.hebrew) {
        say.result = { text: res.text || text, hebrew: res.hebrew };
        // The English stays on the result card; the box is ready for the next phrase.
        if (say.text === text) say.text = "";
      } else {
        say.error = backendMessage(res, "Couldn't translate that. Try again in a moment.");
      }
    }, function () {
      say.error = t("Couldn't reach the translator. Check your connection and try again.");
    }).then(function () {
      say.busy = false;
      if (state.route.view === "study" && state.route.tab === "say") render();
    });
  }

  function startListening() {
    var say = state.say;
    if (!Recognition || say.listening) return;
    var heard = "";
    var rec = new Recognition();
    recognition = rec;
    rec.lang = speechLanguage();
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = function (e) {
      heard = e.results[0] && e.results[0][0] ? e.results[0][0].transcript : "";
    };
    rec.onerror = function (e) {
      say.error = e.error === "not-allowed" || e.error === "service-not-allowed"
        ? t("The microphone is blocked. Allow it for this site in your browser, or type the phrase.")
        : e.error === "no-speech" ? t("Didn't hear anything. Try again, or type the phrase.")
        : e.error === "aborted" ? ""
        : t("Couldn't hear that. Try again, or type the phrase.");
    };
    rec.onend = function () {
      if (recognition === rec) recognition = null;
      say.listening = false;
      if (state.route.view !== "study" || state.route.tab !== "say") return;
      if (heard) translatePhrase(heard); else render();
    };
    say.error = "";
    say.listening = true;
    try {
      rec.start();
    } catch (err) {
      say.listening = false;
      recognition = null;
      say.error = t("Couldn't start the microphone. Type the phrase instead.");
    }
    // A short phrase only: stop by itself after a few seconds.
    setTimeout(function () { if (recognition === rec) rec.stop(); }, LISTEN_MS);
    render();
  }

  // The spoken language: in Spanish, Portuguese or French, the device's own kind
  // (es-AR, pt-PT, fr-CA…) if it is set to that language, otherwise Mexican
  // Spanish, Brazilian Portuguese or French of France, which Chrome, Edge and Safari all know.
  function speechLanguage() {
    var device = navigator.language || "";
    if (uiLang !== "en" && device.toLowerCase().indexOf(uiLang + "-") === 0) return device;
    return language(uiLang).speech;
  }

  function stopListening() {
    if (recognition) recognition.stop();
  }

  /* ---------- Suggestions box ---------- */

  // Who is asking goes with each call: the script shows a suggestion sent only
  // to the teacher to the teacher and to the student who sent it, no one else.
  function suggestionsCall(body) {
    if (isTeacher()) body.passcode = state.teacher.passcode;
    else if (state.student) asStudent(body);
    return body;
  }

  function keepSuggestions(box, res) {
    box.items = res.suggestions || [];
    box.privateOk = !!res.privateOk;
  }

  function loadSuggestions() {
    var box = state.suggestions;
    if (!config.resultsUrl || box.loading) return;
    box.loading = true;
    callBackend(suggestionsCall({ action: "suggestions" })).then(function (res) {
      if (res && res.ok) { keepSuggestions(box, res); box.error = ""; }
      else box.error = backendMessage(res, "Couldn't load the suggestions.");
    }, function () {
      box.error = t("Couldn't reach the suggestions box. Check your connection.");
    }).then(function () {
      box.loading = false;
      // The Teacher page shows the count on its next refresh, so nothing flickers.
      if (state.route.view === "suggestions") render();
    });
  }

  function sendSuggestion(text) {
    var box = state.suggestions;
    box.sending = true;
    box.sendError = "";
    render();
    // Only a student can send one to the teacher alone, and only once the script says it can keep it so.
    var action = state.student && box.privateOk && box.onlyTeacher ? "suggestPrivate" : "suggest";
    var body = state.student ? asStudent({ action: action, text: text })
      : { action: action, name: "Teacher", passcode: state.teacher.passcode, text: text };
    callBackend(body).then(function (res) {
      if (res && res.ok) { keepSuggestions(box, res); box.draft = ""; }
      else box.sendError = backendMessage(res, "Couldn't send your suggestion. Try again.");
    }, function () {
      box.sendError = t("Couldn't send your suggestion. Check your connection and try again.");
    }).then(function () {
      box.sending = false;
      if (state.route.view === "suggestions") render();
    });
  }

  function sendResponse(id, text) {
    var box = state.suggestions;
    box.saving = id;
    box.sendError = "";
    render();
    callBackend({ action: "suggestReply", passcode: state.teacher.passcode, id: id, response: text }).then(function (res) {
      if (res && res.ok) keepSuggestions(box, res);
      else box.sendError = backendMessage(res, "Couldn't save your response. Try again.");
    }, function () {
      box.sendError = t("Couldn't save your response. Check your connection and try again.");
    }).then(function () {
      box.saving = "";
      if (state.route.view === "suggestions") render();
    });
  }

  function renderSuggestions() {
    var box = state.suggestions;
    // The Self study menu stays at the top, in the same place as on its other pages.
    var wrap = el("section", null, [
      studyNav("suggestions", null),
      el("h1", { text: t("Suggestions box") }),
      el("p", { class: "lede", text: box.privateOk
        ? t("Ideas to improve this site, or topics you'd like in a lesson. Everyone in the class can read the suggestions and the teacher's responses, unless you send yours only to your teacher.")
        : t("Ideas to improve this site, or topics you'd like in a lesson. Everyone in the class can read the suggestions and the teacher's responses.") })
    ]);
    if (!config.resultsUrl) {
      wrap.appendChild(el("p", { class: "notice", text: t(NOT_CONNECTED) }));
      return wrap;
    }

    var textarea = el("textarea", { id: "suggestion-text", required: true, maxlength: "1000", rows: "4", oninput: function (e) { box.draft = e.target.value; } });
    textarea.value = box.draft || "";
    wrap.appendChild(el("form", {
      class: "card",
      onsubmit: function (e) {
        e.preventDefault();
        var text = textarea.value.trim();
        if (text && !box.sending) sendSuggestion(text);
      }
    }, [
      el("div", { class: "field wide" }, [el("label", { for: "suggestion-text", text: t("Your suggestion") }), textarea]),
      state.student && box.privateOk ? suggestionAudience(box) : null,
      box.sendError ? el("p", { class: "notice error", role: "alert", text: box.sendError }) : null,
      el("div", { class: "actions" }, [el("button", { class: "btn primary", type: "submit", disabled: box.sending, text: box.sending ? t("Sending…") : t("Submit") })])
    ]));

    wrap.appendChild(el("h2", { class: "list-title", text: t("Suggestions so far") }));
    if (box.error) wrap.appendChild(el("p", { class: "notice error", text: box.error }));
    if (!box.items) {
      if (!box.error) wrap.appendChild(el("p", { class: "notice", text: t("Loading the suggestions…") }));
      return wrap;
    }
    if (!box.items.length) {
      wrap.appendChild(el("p", { class: "notice", text: t("No suggestions yet. Yours can be the first.") }));
      return wrap;
    }
    var newest = box.items.slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
    wrap.appendChild(el("ul", { class: "suggestions" }, newest.map(suggestionItem)));
    return wrap;
  }

  // Who can read the suggestion: everyone (as before) or only the teacher.
  function suggestionAudience(box) {
    function choice(value, text) {
      return el("label", { class: "audience-choice" }, [
        el("input", { type: "radio", name: "suggestion-audience", checked: box.onlyTeacher === value,
          onchange: function () { box.onlyTeacher = value; } }),
        text
      ]);
    }
    return el("fieldset", { class: "audience" }, [
      el("legend", { text: t("Who can read it?") }),
      choice(false, t("Everyone in the class")),
      choice(true, t("Only your teacher"))
    ]);
  }

  function suggestionItem(item) {
    var box = state.suggestions;
    var children = [
      el("p", { class: "suggestion-head" }, [
        el("strong", { translate: "no", text: item.student }),
        el("span", { class: "muted", text: formatTime(item.at) }),
        item.onlyTeacher ? el("span", { class: "only-teacher", text: isTeacher() ? t("Sent only to you") : t("Only you and your teacher see this") }) : null
      ]),
      el("p", { class: "suggestion-text", text: item.text })
    ];
    if (isTeacher()) {
      var id = "response-" + item.id;
      var textarea = el("textarea", { id: id, maxlength: "1000", rows: "2" });
      textarea.value = item.response;
      children.push(el("form", {
        class: "response-form",
        onsubmit: function (e) {
          e.preventDefault();
          if (!box.saving) sendResponse(item.id, textarea.value.trim());
        }
      }, [
        el("div", { class: "field wide" }, [el("label", { for: id, text: t("Your response") + (item.respondedAt ? " · " + formatTime(item.respondedAt) : "") }), textarea]),
        el("button", { class: "btn", type: "submit", disabled: !!box.saving, text: box.saving === item.id ? t("Saving…") : item.response ? t("Update response") : t("Save response") })
      ]));
    } else if (item.response) {
      children.push(el("div", { class: "response" }, [
        el("p", { class: "suggestion-head" }, [
          el("strong", { text: t("Teacher's response") }),
          item.respondedAt ? el("span", { class: "muted", text: formatTime(item.respondedAt) }) : null
        ]),
        el("p", { class: "suggestion-text", text: item.response })
      ]));
    } else {
      children.push(el("p", { class: "muted response-none", text: t("No response yet.") }));
    }
    return el("li", { class: "card suggestion" }, children);
  }

  /* ---------- Progress reports ---------- */

  var WEEKS_SHOWN = 26;
  var DAY_LETTERS = {
    en: ["S", "M", "T", "W", "T", "F", "S"],
    es: ["D", "L", "M", "X", "J", "V", "S"],
    pt: ["D", "S", "T", "Q", "Q", "S", "S"],
    fr: ["D", "L", "M", "M", "J", "V", "S"],
    ru: ["В", "П", "В", "С", "Ч", "П", "С"]
  };
  var DAY_NAMES = {
    en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    es: ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"],
    pt: ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"],
    fr: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
    ru: ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"]
  };

  // Weeks run Sunday to Saturday.
  function weekStart(date) {
    return addDays(date, -date.getDay());
  }

  function weekLabel(start) {
    var opts = { day: "numeric", month: "short" };
    return start.toLocaleDateString(dateLocale(), opts) + " – " + addDays(start, 6).toLocaleDateString(dateLocale(), opts);
  }

  // One entry per week, newest first, from the first week with anything in it to this week.
  function weeklyProgress(results, practice) {
    var weeks = {};
    function week(start) {
      var key = dayKey(start);
      return weeks[key] || (weeks[key] = { start: start, quizzes: [], days: {} });
    }
    results.forEach(function (r) {
      var d = new Date(r.finishedAt);
      if (!isNaN(d)) week(weekStart(d)).quizzes.push(r);
    });
    // The day it was practised, which for a word caught up on is after the word's own day.
    practice.forEach(function (p) {
      var d = practisedOn(p);
      if (d) week(weekStart(d)).days[d.getDay()] = p.word || "practised";
    });
    var current = weekStart(new Date());
    var first = Object.keys(weeks).sort()[0];
    var from = first ? parseDay(first) : current;
    var out = [];
    for (var start = current; start >= from && out.length < WEEKS_SHOWN; start = addDays(start, -7)) out.push(week(start));
    return out;
  }

  // A lesson's mark is the best score among its quizzes; this averages those marks.
  function averagePercent(quizzes) {
    var best = bestScores(quizzes);
    if (!best.length) return null;
    var sum = 0;
    best.forEach(function (r) { sum += r.total ? r.score / r.total : 0; });
    return Math.round((sum / best.length) * 100);
  }

  function countDays(days) {
    return Object.keys(days).length;
  }

  // When a Word of the day was practised (a word from an earlier day can be
  // caught up on), as a local date; older rows without the time use the word's day.
  function practisedOn(p) {
    var d = new Date(p.at);
    if (isNaN(d)) return parseDay(p.day);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  // Sunday to Saturday, filled where the word of the day was practised.
  function dayDots(days) {
    return el("span", { class: "day-dots", role: "img", "aria-label": t("{n} of 7 days practised", { n: countDays(days) }) }, (DAY_LETTERS[uiLang] || DAY_LETTERS.en).map(function (letter, i) {
      return el("span", { class: "day-dot" + (days[i] ? " on" : ""), title: (DAY_NAMES[uiLang] || DAY_NAMES.en)[i] + (days[i] ? ": " + t("practised") : ""), text: letter });
    }));
  }

  // Best score per lesson among these quizzes.
  function bestScores(quizzes) {
    var byLesson = {};
    var order = [];
    quizzes.forEach(function (r) {
      var best = byLesson[r.lessonId];
      if (!best) order.push(r.lessonId);
      if (!best || r.score / r.total > best.score / best.total) byLesson[r.lessonId] = r;
    });
    return order.map(function (id) { return byLesson[id]; });
  }

  function statTile(value, label) {
    return el("div", { class: "stat" }, [el("span", { class: "stat-value", text: String(value) }), el("span", { class: "stat-label", text: label })]);
  }

  // The phrases missed in these quizzes, most missed first. Each quiz is saved
  // with its misses as "English = Hebrew; English = Hebrew".
  function missedPhrases(results) {
    var found = {};
    var list = [];
    results.forEach(function (r) {
      String(r.missed || "").split(";").forEach(function (part) {
        var text = part.trim().replace(/^'/, "");
        if (!text) return;
        if (!found[text]) list.push(found[text] = { text: text, count: 0, students: {} });
        found[text].count += 1;
        found[text].students[studentKey(r.student || "")] = true;
      });
    });
    list.forEach(function (m) { m.studentCount = Object.keys(m.students).length; });
    return list;
  }

  // Quiz misses are saved with the English, for the teacher; in Spanish the
  // site shows the Spanish of the same phrase.
  var formsByEnglish = null;

  function missedMeaning(english) {
    if (uiLang === "en") return english;
    if (!formsByEnglish) {
      formsByEnglish = {};
      lessons.forEach(function (lesson) {
        lesson.forms.forEach(function (f) { formsByEnglish[promptFor(f, "en")] = f; });
      });
    }
    var form = formsByEnglish[english];
    return form ? promptFor(form) : english;
  }

  // perStudent: count how many students missed it, not how many times.
  function missedList(items, limit, perStudent) {
    var sorted = items.slice().sort(function (a, b) {
      return perStudent ? b.studentCount - a.studentCount || b.count - a.count : b.count - a.count;
    });
    return el("ul", { class: "missed-list" }, sorted.slice(0, limit).map(function (m) {
      var cut = m.text.lastIndexOf(" = ");
      var n = perStudent ? m.studentCount : m.count;
      return el("li", null, [
        el("span", { class: "missed-en", text: cut === -1 ? m.text : missedMeaning(m.text.slice(0, cut)) }),
        cut === -1 ? null : el("span", { class: "missed-he", lang: "he", dir: "rtl", text: m.text.slice(cut + 3) }),
        el("span", { class: "missed-count", text: perStudent ? t(n === 1 ? "1 student" : "{n} students", { n: n }) : t(n === 1 ? "once" : "{n} times", { n: n }) })
      ]);
    }));
  }

  // One row per lesson, newest first: best score, how many of its quizzes
  // were tried, and when the last one was taken.
  function lessonTable(results) {
    var byLesson = {};
    results.forEach(function (r) { (byLesson[r.lessonId] || (byLesson[r.lessonId] = [])).push(r); });
    var ids = releasedLessons().map(function (l) { return l.id; });
    Object.keys(byLesson).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id); });
    var rows = ids.map(function (id) {
      var lesson = findLesson(id);
      var tries = byLesson[id] || [];
      var name = el("th", { scope: "row", text: lesson ? lessonName(lesson) : tries[0].lessonTitle || id });
      if (!tries.length) return el("tr", null, [name, el("td", { class: "empty", colspan: "3", text: t("Not started") })]);
      var best = bestScores(tries)[0];
      var tried = {};
      tries.forEach(function (r) { if (r.quiz) tried[r.quiz] = true; });
      var quizCount = lesson ? lessonQuizzes(lesson).length : 0;
      var last = tries.reduce(function (a, r) { return r.finishedAt > a ? r.finishedAt : a; }, "");
      return el("tr", null, [
        name,
        el("td", null, [el("strong", { class: "score-pill " + scoreClass(best.score, best.total), text: best.score + " / " + best.total })]),
        // Results from before a lesson had several short quizzes carry no quiz number.
        el("td", { text: (!countDays(tried) ? t("Earlier long quiz") : quizCount ? t("{n} of {count}", { n: Math.min(countDays(tried), quizCount), count: quizCount }) : String(countDays(tried)))
          + " · " + t(tries.length === 1 ? "1 try" : "{n} tries", { n: tries.length }) }),
        el("td", { class: "nowrap", text: isNaN(new Date(last)) ? "" : new Date(last).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" }) })
      ]);
    });
    return el("div", { class: "grid-scroll" }, [el("table", { class: "score-grid week-grid lesson-grid" }, [
      el("thead", null, [el("tr", null, [
        el("th", { scope: "col", text: t("Lesson") }),
        el("th", { scope: "col", text: t("Best score") }),
        el("th", { scope: "col", text: t("Quizzes tried") }),
        el("th", { scope: "col", text: t("Last quiz") })
      ])]),
      el("tbody", null, rows)
    ])]);
  }

  // The report itself: totals, lesson by lesson, week by week, then what to
  // review. Used for a student's own page, the teacher's view of that student,
  // and the PDF of either.
  function reportNodes(results, practice) {
    var avg = averagePercent(results);
    var practisedDays = {};
    practice.forEach(function (p) { practisedDays[p.day] = true; });
    var started = {};
    results.forEach(function (r) { started[r.lessonId] = true; });
    var nodes = [el("div", { class: "stats" }, [
      statTile(results.length, t(results.length === 1 ? "quiz taken" : "quizzes taken")),
      statTile(avg === null ? "–" : avg + "%", t("average of best scores")),
      statTile(t("{n} of {count}", { n: countDays(started), count: Math.max(releasedLessons().length, countDays(started)) }), t("lessons started")),
      statTile(countDays(practisedDays), t("words of the day practised"))
    ])];
    nodes.push(el("h3", { class: "report-title", text: t("Lesson by lesson") }), lessonTable(results));
    nodes.push(el("h3", { class: "report-title", text: t("Week by week") }));
    var thisWeek = dayKey(weekStart(new Date()));
    var rows = weeklyProgress(results, practice).map(function (w) {
      var scores = bestScores(w.quizzes);
      return el("tr", null, [
        el("th", { scope: "row" }, [
          el("span", { class: "week-name", text: weekLabel(w.start) }),
          dayKey(w.start) === thisWeek ? el("span", { class: "col-date", text: t("This week") }) : null
        ]),
        el("td", { class: w.quizzes.length ? null : "empty", text: w.quizzes.length ? String(w.quizzes.length) : "–" }),
        el("td", { class: "scores-cell" + (scores.length ? "" : " empty") }, scores.length ? scores.map(function (r) {
          var lesson = findLesson(r.lessonId);
          return el("span", { class: "score-line" }, [
            el("strong", { class: "score-pill " + scoreClass(r.score, r.total), text: r.score + " / " + r.total }),
            el("span", { text: lesson ? lessonName(lesson) : r.lessonTitle || r.lessonId })
          ]);
        }) : ["–"]),
        el("td", null, [dayDots(w.days)])
      ]);
    });
    nodes.push(el("div", { class: "grid-scroll" }, [el("table", { class: "score-grid week-grid" }, [
      el("thead", null, [el("tr", null, [
        el("th", { scope: "col", text: t("Week") }),
        el("th", { scope: "col", text: t("Quizzes taken") }),
        el("th", { scope: "col", text: t("Best score per lesson") }),
        el("th", { scope: "col", text: t("Word of the day") })
      ])]),
      el("tbody", null, rows)
    ])]));
    var missed = missedPhrases(results);
    if (missed.length) {
      nodes.push(
        el("h3", { class: "report-title", text: t("Phrases to review") }),
        el("p", { class: "hint", text: t("The ones missed most often in quizzes.") }),
        missedList(missed, 12, false)
      );
    }
    return nodes;
  }

  /* ---------- Report as PDF ----------
     The browser's own print window saves a PDF ("Save as PDF"), so no PDF
     library is needed. Only the report is printed, with normal page margins
     (the lesson sheet prints edge to edge). */

  var clearPrint = null;

  function printReport(title, subtitle, nodes) {
    if (clearPrint) clearPrint();
    var area = el("div", { id: "print-area" }, [
      el("div", { class: "print-head" }, [
        el("strong", { text: t("Hebrew Class") }),
        el("span", { text: new Date().toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" }) })
      ]),
      el("h1", { text: title }),
      subtitle ? el("p", { class: "lede", text: subtitle }) : null
    ].concat(nodes));
    var pageRule = el("style", { text: "@page { size: A4; margin: 14mm; }" });
    var oldTitle = document.title;
    document.body.appendChild(area);
    document.head.appendChild(pageRule);
    document.documentElement.classList.add("print-report");
    document.title = t("Hebrew Class") + " - " + title + " - " + dayKey(new Date()); // the PDF's suggested file name
    clearPrint = function () {
      clearPrint = null;
      document.documentElement.classList.remove("print-report");
      pageRule.remove();
      area.remove();
      document.title = oldTitle;
    };
    window.addEventListener("afterprint", function done() {
      window.removeEventListener("afterprint", done);
      if (clearPrint) clearPrint();
    });
    window.print();
  }

  function pdfButton(makeReport) {
    return el("button", {
      class: "btn no-print",
      type: "button",
      title: t("Opens the print window: choose “Save as PDF” there"),
      text: t("Download PDF"),
      onclick: makeReport
    });
  }

  function loadReport() {
    var report = state.report;
    if (!config.resultsUrl || !state.student || report.loading) return;
    report.loading = true;
    callBackend(asStudent({ action: "myReport" })).then(function (res) {
      if (res && res.ok) { report.data = { results: res.results || [], practice: res.practice || [] }; report.error = ""; }
      else report.error = backendMessage(res, "Couldn't load your progress.");
    }, function () {
      report.error = t("Couldn't reach the class service. Check your connection.");
    }).then(function () {
      report.loading = false;
      if (state.route.view === "progress" || (onQuizTab() && !state.quiz) || (onWordTab() && !(state.wotd && state.wotd.step === "ask"))) render();
    });
  }

  function onQuizTab() {
    return state.route.view === "lesson" && state.route.tab === "quiz";
  }

  function onWordTab() {
    return state.route.view === "study" && state.route.tab === "word";
  }

  function renderMyProgress() {
    var report = state.report;
    var wrap = el("section", null, [
      el("h1", { text: t("My progress") }),
      el("p", { class: "lede" }, [el("span", { translate: "no", text: state.student.name }), " · " + t("your quiz scores and Word of the day practice, week by week.")])
    ]);
    if (!config.resultsUrl) {
      wrap.appendChild(el("p", { class: "notice", text: t(NOT_CONNECTED) }));
      return wrap;
    }
    if (report.error) wrap.appendChild(el("p", { class: "notice error", text: report.error }));
    if (!report.data) {
      if (!report.error) wrap.appendChild(el("p", { class: "notice", text: t("Loading your progress…") }));
      return wrap;
    }
    var empty = !report.data.results.length && !report.data.practice.length;
    if (!empty) {
      wrap.appendChild(el("div", { class: "actions report-actions" }, [
        pdfButton(function () {
          printReport(t("Progress report"), state.student.name, reportNodes(report.data.results, report.data.practice));
        }),
        el("span", { class: "hint no-print", text: t("Opens the print window. Choose “Save as PDF” there.") })
      ]));
    }
    wrap.appendChild(el("div", { class: "card dash-card" }, reportNodes(report.data.results, report.data.practice)));
    if (empty) wrap.appendChild(el("p", { class: "notice", text: t("Nothing here yet. Take a quiz or practise the word of the day and it will show up.") }));
    wrap.appendChild(el("p", { class: "hint", text: state.student.token
      ? t("Only you and your teacher can see this report.")
      : t("You signed in without a PIN, so anyone who types your name can see this page. To keep it private, sign out and sign in again with a PIN of your choice.") }));
    wrap.appendChild(renderDeleteAccount());
    return wrap;
  }

  /* ---------- Deleting an account ----------
     Google Play asks that people can delete their account in the app. The
     student types their PIN again, and the script deletes their name and
     everything saved with it. A name without a PIN (anyone could type it)
     confirms with Google instead, and a name with one may too (a forgotten
     PIN): the script deletes it only for the Google account whose email is
     saved on the name. Without Google set up, they
     sign in again with a PIN first. */

  var DELETE_ERRORS = {
    "wrong-pin": "That PIN isn't right. Try again.",
    "too-many-tries": "Too many wrong PINs. Wait 10 minutes and try again.",
    "no-pin": "Your name has no PIN of your own yet. Sign out, sign in again with a PIN of your choice, then come back here.",
    "google-failed": "Google sign-in didn't work. Try again.",
    "google-other": "That Google account isn't the one saved on your name. Try another, or sign out, sign in again with a PIN of your choice, then come back here.",
    "google-old": "Deleting with Google isn't available yet. Sign out, sign in again with a PIN of your choice, then come back here."
  };

  // Google's button for a name without a PIN, or null where Google can't be used.
  function renderDeleteGoogle() {
    if (!googleReady() || inAppBrowser()) return null;
    if (!google.deleteBox) google.deleteBox = el("div", { class: "google-button" });
    if (google.deleteLang !== uiLang) {
      google.deleteLang = uiLang;
      google.deleteBox.textContent = "";
      drawGoogleInto(google.deleteBox);
    }
    return google.deleteBox;
  }

  function onDeleteCredential(response) {
    var credential = response && response.credential || "";
    if (!credential || state.deletion.busy) return;
    if (!window.confirm(t("Delete your account and everything saved with it? This can't be undone."))) return;
    deleteAccount({ credential: credential });
  }

  function renderDeleteAccount() {
    var del = state.deletion;
    var pinInput = el("input", { type: "password", id: "delete-pin", inputmode: "numeric", pattern: "[0-9]{4,8}", maxlength: "8", required: true, autocomplete: "off" });
    var body = state.student.token ? [
      el("p", { text: t("This deletes your name, your PIN, your email, your quiz scores, your Word of the day practice, your suggestions and your class attendance. It can't be undone.") }),
      el("form", {
        onsubmit: function (e) {
          e.preventDefault();
          var pin = pinInput.value.trim();
          if (!pin || del.busy) return;
          if (!window.confirm(t("Delete your account and everything saved with it? This can't be undone."))) return;
          deleteAccount({ pin: pin });
        }
      }, [
        el("div", { class: "field" }, [el("label", { for: "delete-pin", text: t("Your PIN") }), pinInput]),
        del.error ? el("p", { class: "notice error", role: "alert", text: del.error }) : null,
        el("button", { class: "btn danger", type: "submit", disabled: del.busy, text: del.busy ? t("Deleting…") : t("Delete my account") })
      ])
    ].concat(renderDeleteGoogle() && !del.busy ? [
      el("p", { class: "delete-or", text: t("Or confirm it's you with the Google account saved on your name:") }),
      renderDeleteGoogle()
    ] : []) : renderDeleteGoogle() ? [
      el("p", { text: t("This deletes your name, your PIN, your email, your quiz scores, your Word of the day practice, your suggestions and your class attendance. It can't be undone.") }),
      el("p", { text: t("Your name has no PIN, so confirm it's you with the Google account saved on your name.") }),
      del.error ? el("p", { class: "notice error", role: "alert", text: del.error }) : null,
      del.busy ? el("p", { class: "hint", text: t("Deleting…") }) : renderDeleteGoogle()
    ] : [
      el("p", { text: t(DELETE_ERRORS["no-pin"]) })
    ];
    return el("details", { class: "delete-account no-print", open: !!del.error }, [
      el("summary", { text: t("Delete my account") })
    ].concat(body, [
      el("p", { class: "hint" }, [el("a", { href: "#/privacy", text: t("Privacy policy") })])
    ]));
  }

  /* ---------- Privacy policy ----------
     Open without signing in, since Google Play links to it
     (https://israelshavit.github.io/hebrew-class/#/privacy). Keep it true to what
     the site and results-sheet/Code.gs do, and change PRIVACY_UPDATED with it. */

  var PRIVACY_UPDATED = "2026-12-12";

  // How to use the site: a video of each part (guide/, one per language, made by
  // promo/guide-video.js) and the same steps in writing.
  function renderGuide() {
    function section(title, items) {
      return el("div", { class: "card privacy-card" }, [el("h2", { text: t(title) }), el("ul", null, items.map(function (item) {
        return el("li", { text: t(item) });
      }))]);
    }
    // From GitHub Pages, like the intro video: Cloudflare doesn't send parts of a file, which an iPhone needs.
    var folder = location.hostname === "hebrew.shavit.com.au" ? "https://israelshavit.github.io/hebrew-class/guide/" : "guide/";
    return el("section", { class: "privacy" }, [
      el("h1", { text: t("How to use the site") }),
      el("p", { class: "lede", text: t("Watch the short video, or read the steps below.") }),
      el("video", { class: "intro-video guide-video no-print", src: folder + "guide-" + uiLang + ".mp4", poster: "guide/poster-" + uiLang + ".jpg",
        "aria-label": t("How to use the site"), controls: "", playsinline: "", preload: "none" }),
      el("p", { class: "hint no-print", text: t("The video has music and no speech. The words are in the picture.") }),
      section("1. Sign in", [
        "Type your name and press Sign in. Use the same name every time, so your scores stay together.",
        "An email and a PIN are optional. With a PIN, only you and your teacher can open your progress report, and you'll need it to sign in again."
      ]),
      section("2. Open the lesson of the week", [
        "Press Lessons at the top and choose a lesson. New lessons appear on Sundays.",
        "The lesson sheet shows the meaning, how it sounds, and the Hebrew. Press a speaker to hear a phrase.",
        "Press Print or save as PDF to keep it on paper or on your phone."
      ]),
      section("3. Practise on your own", [
        "Press Self study. Word by word shows one phrase at a time, with a button to hear it.",
        "Quiz checks what you remember. Take each quiz as often as you like: your best score is the one that counts.",
        "Word of the day brings a new word or short phrase every day. If you missed a day, the past week's are below it.",
        "How to say turns a short phrase into Hebrew. Type it, or press the microphone and say it.",
        "For a harder exercise, untick Show vowel marks or Show transliteration."
      ]),
      section("4. Join the live class", [
        "When your teacher starts the class, press Live class, then Join the class.",
        "You see the word your teacher is on. When the class has a video call, it opens on the same page.",
        "There may be a quiz game too: the faster you give the right answer, the more points you get."
      ]),
      section("5. See how you are doing", [
        "My progress shows your best scores, the Words of the day you practised, and the phrases to go over again.",
        "The championship board on the Lessons page shows this week's points. Quizzes, the Word of the day and the live class all earn points."
      ]),
      section("Good to know", [
        "Choose your language at the top of the page.",
        "Add to home screen, in Self study, puts an icon on your phone, so the class opens like an app.",
        "If you forget your PIN, press Forgot your PIN? on the sign-in page. You get a code by email, or your teacher can help.",
        "Have an idea for a lesson? Send it under Suggestions, in Self study."
      ]),
      el("p", null, [el("a", { class: "btn primary", href: "#/", text: signedIn() ? t("Back to the lessons") : t("Back to sign in") })])
    ]);
  }

  function renderPrivacy() {
    function section(title, items) {
      return el("div", { class: "card privacy-card" }, [el("h2", { text: t(title) }), el("ul", null, items.map(function (item) {
        return el("li", { text: t(item) });
      }))]);
    }
    var contact = config.contactEmail
      ? el("p", null, [t("Questions, or to ask for your data to be deleted:") + " ", el("a", { href: "mailto:" + config.contactEmail, translate: "no", text: config.contactEmail })])
      : el("p", { text: t("Questions, or to ask for your data to be deleted: ask your teacher.") });
    return el("section", { class: "privacy" }, [
      el("h1", { text: t("Privacy policy") }),
      el("p", { class: "lede", text: t("Hebrew Class is a website and app for one teacher's Hebrew class. Here is what it keeps about you, who sees it, and how to delete it.") }),
      section("What is saved", [
        "The name you sign in with, and your PIN if you choose one. The PIN is kept only in a scrambled form that can't be turned back into the PIN.",
        "Your email, if you give one: to send you a code when you forget your PIN, and to see who joined a live class.",
        "If you continue with Google, Google tells the site your email address and first name. The site keeps only the email, as if you had typed it, and sees nothing else from your Google account.",
        "Your country and time zone, from your device's clock setting (not your exact location).",
        "Your quiz scores and the phrases you missed, the Words of the day you practised, the suggestions you send, when you signed in, and which live classes you joined.",
        "Who invited you, if you joined through a classmate's link."
      ]),
      section("Where it is kept", [
        "In the teacher's Google Sheet, through a Google Apps Script. The website itself is hosted on GitHub Pages.",
        "On your own device: who is signed in, your language and display choices, and a few other settings. Signing out clears your sign-in.",
        "How to say sends the text you type to Google's translator. Speaking a phrase uses your browser's speech recognition, which may send the sound to Google.",
        "Live class video calls go through Daily (daily.co). Calls are not recorded, and there is no chat."
      ]),
      section("Who sees it", [
        "The teacher sees everything above.",
        "Classmates see your name on the championship board, in the live class game, and on suggestions you send to everyone. Suggestions sent only to the teacher stay between you and the teacher.",
        "Nothing is sold or shared with anyone else. There are no ads and no tracking."
      ]),
      section("Deleting your account", [
        "Sign in, open My progress, and press Delete my account. Your name, PIN, email, scores, practice, suggestions and attendance are deleted straight away."
      ]),
      contact,
      el("p", { class: "hint", text: t("Last updated: {date}", { date: PRIVACY_UPDATED }) }),
      el("p", null, [el("a", { class: "btn", href: "#/", text: signedIn() ? t("Back to the lessons") : t("Back to sign in") })])
    ]);
  }

  // proof: { pin } or { credential } (Google, for a name without a PIN).
  function deleteAccount(proof) {
    var del = state.deletion;
    del.busy = true;
    del.error = "";
    render();
    callBackend(asStudent({ action: "deleteAccount", pin: proof.pin || "", credential: proof.credential || "" })).then(function (res) {
      if (res && res.ok) {
        signOut();
        del.done = true;
      } else if (proof.credential && res && res.error === "wrong-pin") {
        del.error = t(DELETE_ERRORS["google-old"]); // an older script, which wants a PIN
      } else {
        del.error = res && DELETE_ERRORS[res.error] ? t(DELETE_ERRORS[res.error]) : backendMessage(res, "Couldn't delete your account. Try again.");
      }
    }, function () {
      del.error = t("Couldn't reach the class service. Check your connection.");
    }).then(function () {
      del.busy = false;
      render();
    });
  }

  /* ---------- Results backend ---------- */

  // Apps Script web apps don't answer CORS preflights, so every call is a
  // "simple" text/plain POST. Its JSON reply is readable cross-origin.
  function callBackend(body) {
    return fetch(config.resultsUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  /* ---------- Live class ---------- */

  // The teacher steps through the words; every student who joined sees the same
  // word. The current word lives in the Google script, which students check every
  // few seconds, so a change reaches them within about 2 to 5 seconds.
  var LIVE_POLL_JOINED_MS = 2500;
  var LIVE_POLL_WAITING_MS = 6000;
  var LIVE_POLL_TEACHER_MS = 8000;

  var live = {
    remote: null,          // { running, lessonId, index, sessionId } from the script
    checked: false,        // false until the first answer arrives
    error: "",
    email: readSetting("hebrewClass.liveEmail", ""),
    joinedSession: readSetting("hebrewClass.liveSession", ""),
    joining: false,
    joinError: "",
    attendees: [],
    attendeesAt: 0,        // when the teacher's page last had the list of who joined
    teacherIndex: null,    // the teacher's own position, ahead of the script while a change is sending
    busy: false,
    seq: 0,
    joinedThisVisit: false,
    joinedAs: readSetting("hebrewClass.liveName", ""), // the name they joined with, which the video call asks for
    moving: false,         // the teacher is moving the class to another lesson
    moves: 0,              // counts the starts and ends of moves, so a check from before one isn't used
    timer: null,
    shownKey: ""
  };

  function isLiveTeacher() {
    return !!state.teacher.passcode;
  }

  function liveHere(lesson) {
    return !!(live.remote && live.remote.running && live.remote.lessonId === lesson.id);
  }

  // On while a class is running, as last seen by the Live class page.
  function liveDot() {
    var on = !!(live.remote && live.remote.running);
    return el("span", { class: "live-dot" + (on ? " on" : ""), "aria-hidden": "true" });
  }

  function startLivePolling() {
    clearTimeout(live.timer);
    live.timer = null;
    if (!config.resultsUrl) return;
    if (state.route.view !== "lesson" || state.route.tab !== "live") return;
    pollLive();
  }

  function scheduleLivePoll() {
    clearTimeout(live.timer);
    if (state.route.view !== "lesson" || state.route.tab !== "live") return;
    var lesson = findLesson(state.route.lessonId);
    var g = game.remote;
    var ms = isLiveTeacher() ? (g && g.phase === "question" ? GAME_POLL_MS : LIVE_POLL_TEACHER_MS)
      : lesson && liveHere(lesson) && live.joinedSession === live.remote.sessionId ? LIVE_POLL_JOINED_MS
      : LIVE_POLL_WAITING_MS;
    // In a game, a student's page checks again just after the time is up, for the answer.
    if (!isLiveTeacher() && g && g.phase === "question" && game.opens[gameQuestionKey(g)]) {
      var due = game.opens[gameQuestionKey(g)] + g.seconds * 1000 + GAME_REVEAL_AFTER_MS + 800 - Date.now();
      if (due > 300 && due < ms) ms = due;
    }
    live.timer = setTimeout(pollLive, document.hidden ? Math.max(ms, 15000) : ms);
  }

  function pollLive() {
    var teacher = isLiveTeacher();
    var moves = live.moves;
    var acts = game.acts;
    if (teacher) loadCallUsage(); // every few minutes
    // A student in the class sends their name, for their own points in a game.
    var ask = { action: "liveState" };
    if (!teacher && live.joinedSession) ask.name = live.joinedAs || state.studentName;
    // While a game question is open the teacher's page checks often, but the list of who joined only every few seconds.
    var people = teacher && Date.now() - live.attendeesAt >= LIVE_POLL_TEACHER_MS - 1000;
    var request = people
      ? callBackend({ action: "liveAttendees", passcode: state.teacher.passcode }).then(function (res) {
        if (res && res.ok) {
          live.attendees = res.attendees || [];
          live.attendeesAt = Date.now();
        } else if (res && res.error === "wrong-passcode") {
          forgetTeacherPasscode();
          state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
        }
        return callBackend(ask);
      })
      : callBackend(ask);
    request.then(function (res) {
      if (!res || !res.ok) throw new Error("bad reply");
      if (live.moving || moves !== live.moves) return; // asked before the class moved lessons
      live.remote = res;
      live.error = "";
      if (!res.running) live.teacherIndex = null;
      if (teacher) noteKeep(res);
      else followClass();
      if (acts === game.acts && !game.sending) noteGame(res); // not from before the teacher's last move in the game
    }).catch(function () {
      live.error = t("Couldn't reach the class service. Retrying…");
    }).then(function () {
      live.checked = true;
      renderLiveIfChanged();
      scheduleLivePoll();
    });
  }

  function forgetTeacherPasscode() {
    state.teacher.passcode = "";
    writeSetting("hebrewClass.teacherPasscode", "");
  }

  // Re-render only when what's shown changes, so a half-typed name isn't wiped.
  function renderLiveIfChanged() {
    if (state.route.view !== "lesson" || state.route.tab !== "live") return;
    if (liveKey() !== live.shownKey) render();
  }

  function liveKey() {
    var r = live.remote || {};
    return [live.checked, live.error, r.running, r.lessonId, r.sessionId, liveIndex(), live.joinedSession,
      isLiveTeacher(), live.attendees.map(attendeeLabel).join(","), gameKey()].join("|");
  }

  function attendeeLabel(a) {
    return a.name || a.email || "";
  }

  function liveIndex() {
    if (live.teacherIndex !== null && isLiveTeacher()) return live.teacherIndex;
    return live.remote && live.remote.running ? live.remote.index : 0;
  }

  function moveLive(step) {
    var lesson = findLesson(state.route.lessonId);
    if (!lesson || !isLiveTeacher() || !liveHere(lesson) || gameOn()) return;
    var count = cardList(lesson).length;
    var next = Math.max(0, Math.min(count - 1, liveIndex() + step));
    if (next === liveIndex()) return;
    setLiveIndex(next);
  }

  function setLiveIndex(index) {
    live.teacherIndex = index;
    render();
    live.seq = Math.max(Date.now(), live.seq + 1); // strictly increasing, even for quick key presses
    callBackend({ action: "liveSet", passcode: state.teacher.passcode, index: index, seq: live.seq }).then(function (res) {
      if (res && res.error === "wrong-passcode") { forgetTeacherPasscode(); render(); }
    }, function () {
      live.error = t("That change may not have reached the students. Check your connection.");
      render();
    });
  }

  // Moves the running class to another lesson, at its first word. It stays the
  // same class, so everyone who joined stays in it and in the video call, and
  // their pages follow (followClass).
  function moveLiveClass(lesson) {
    var before = live.remote;
    if (!before || !before.running || before.lessonId === lesson.id || live.moving) return;
    var back = findLesson(before.lessonId);
    live.moving = true;
    live.moves += 1;
    live.seq = Math.max(Date.now(), live.seq + 1);
    // Shown at once, and this page opens there before anything draws the old one, so the call carries on.
    live.remote = { ok: true, running: true, lessonId: lesson.id, index: 0, sessionId: before.sessionId };
    live.teacherIndex = 0;
    live.error = "";
    goTo(lessonUrl(lesson, "live"));
    function undo(message) {
      live.remote = before;
      live.teacherIndex = null;
      live.error = message;
      if (back) goTo(lessonUrl(back, "live"));
    }
    callBackend({ action: "liveLesson", passcode: state.teacher.passcode, lessonId: lesson.id, seq: live.seq }).then(function (res) {
      if (res && res.ok) {
        live.remote = res;
        noteKeep(res);
      } else if (res && res.error === "wrong-passcode") {
        forgetTeacherPasscode();
        state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
      } else if (res && res.error === "not-live") {
        live.remote = { running: false };
        live.teacherIndex = null;
        noteKeep(live.remote);
      } else {
        // bad-request: a Google script from before moving lessons.
        undo(res && res.error === "bad-request"
          ? t("Moving the class to another lesson needs the new Google script. Until then, end the class and start it on the other lesson.")
          : t("Couldn't move the class. Try again."));
      }
    }, function () {
      undo(t("Couldn't reach the class service. Check your connection and try again."));
    }).then(function () {
      live.moving = false;
      live.moves += 1;
      render();
    });
  }

  // A student in the class goes along when the teacher moves it to another lesson.
  function followClass() {
    var r = live.remote;
    if (!r || !r.running || live.joinedSession !== r.sessionId) return;
    if (state.route.view !== "lesson" || state.route.tab !== "live" || state.route.lessonId === r.lessonId) return;
    var lesson = findLesson(r.lessonId);
    if (lesson) goTo(lessonUrl(lesson, "live")); // otherwise the page says to reload for the newest lessons
  }

  function startLiveClass(lesson) {
    live.busy = true;
    render();
    callBackend({
      action: "liveStart", passcode: state.teacher.passcode, lessonId: lesson.id,
      askMinutes: LIVE_ASK_MS / 60000, answerMinutes: LIVE_ANSWER_MS / 60000 // see Still teaching?
    }).then(function (res) {
      if (res && res.ok) {
        live.remote = res;
        live.teacherIndex = 0;
        live.attendees = [];
        live.error = "";
        noteKeep(res);
      } else if (res && res.error === "wrong-passcode") {
        forgetTeacherPasscode();
        state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
      } else {
        live.error = t("Couldn't start the class. Try again.");
      }
    }, function () {
      live.error = t("Couldn't reach the class service. Check your connection and try again.");
    }).then(function () {
      live.busy = false;
      render();
      scheduleLivePoll();
    });
  }

  function endLiveClass() {
    if (!window.confirm(t("End the live class for everyone?"))) return;
    finishLiveClass(false);
  }

  function onLivePage() {
    return state.route.view === "lesson" && state.route.tab === "live";
  }

  // auto: nobody pressed Continue in time (see Still teaching? below), and the
  // teacher may be on another page of the site, which isn't redrawn.
  function finishLiveClass(auto) {
    live.busy = true;
    if (!auto) keep.askAt = 0;
    closeKeep();
    if (onLivePage()) render();
    callBackend({ action: "liveEnd", passcode: state.teacher.passcode }).then(function (res) {
      if (res && res.ok) {
        live.remote = { running: false };
        live.teacherIndex = null;
        live.attendees = [];
        game.remote = null;
        keep.askAt = 0;
        keep.session = "";
        if (auto) showKeepEnded(keepEndedText());
        // The meter catches up with the call in about 2 minutes, once Daily and the script have the numbers.
        usage.at = Math.min(usage.at, Date.now() - USAGE_REFRESH_MS + 150000);
      } else if (res && res.error === "wrong-passcode") {
        forgetTeacherPasscode();
        state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
      }
    }, function () {
      live.error = t("Couldn't end the class. Try again.");
      if (auto) keep.checked = ""; // tried again in a moment
    }).then(function () {
      live.busy = false;
      if (onLivePage()) render();
      if (auto) keepTick();
    });
  }

  /* ---------- Still teaching? ----------
     So a class isn't left running by mistake, the teacher's page asks every
     30 minutes (from the start, or the last Continue) and ends the class for
     everyone if Continue isn't pressed within 10. It shows on any page of the
     site, over everything. The script keeps the time (askIn in its replies),
     so every page the teacher has open agrees, and it ends a forgotten class
     itself 2 minutes later, in case the page was closed (see Code.gs). With an
     older script, this page counts from when it first saw the class. */

  var LIVE_ASK_MS = 30 * 60000;
  var LIVE_ANSWER_MS = 10 * 60000;

  function keepEndedText() {
    return t("Continue wasn't pressed within {n} minutes, so the class ended for everyone.", { n: LIVE_ANSWER_MS / 60000 });
  }

  var keep = {
    askAt: 0,         // when to ask, on this computer's clock; 0 with no class
    session: "",      // the class askAt is for
    stage: "",        // "ask" while the question shows, "ended" when it says the class ended
    checked: "",      // the step the script was last asked about, so it's asked once per step
    checking: false,
    sending: false,   // Continue is on its way to the script
    error: "",
    timer: null,
    box: null,        // the <dialog>, made the first time it's needed
    ui: null
  };

  // From the script's reply about the class: when to ask next.
  function noteKeep(res) {
    if (!isLiveTeacher()) return;
    if (!res || !res.running) {
      // Ended after the countdown ran out: by this page, or by the script if this page was asleep.
      var due = keep.askAt && Date.now() >= keep.askAt + LIVE_ANSWER_MS;
      keep.askAt = 0;
      keep.session = "";
      if (due) showKeepEnded(keepEndedText());
      else if (keep.stage === "ask") closeKeep();
    } else {
      var at = typeof res.askIn === "number" ? Date.now() + res.askIn
        : keep.session === res.sessionId ? keep.askAt
        : Date.now() + LIVE_ASK_MS; // an older script
      // A few seconds either way is just the time the reply took, and would make the countdown jump.
      if (keep.session !== res.sessionId || Math.abs(at - keep.askAt) > 5000) keep.askAt = at;
      keep.session = res.sessionId;
    }
    if (!keep.checking) keepTick();
  }

  // Shows the question when it's time, counts down, and ends the class when the time runs out.
  function keepTick() {
    clearTimeout(keep.timer);
    keep.timer = null;
    if (!keep.askAt || !isLiveTeacher()) {
      if (keep.stage === "ask") closeKeep();
      return;
    }
    var now = Date.now();
    if (now < keep.askAt) {
      if (keep.stage === "ask") closeKeep();
      keep.timer = setTimeout(keepTick, Math.min(keep.askAt - now, 60000)); // each minute, in case the computer slept
      return;
    }
    var left = keep.askAt + LIVE_ANSWER_MS - now;
    var step = (left > 0 ? "ask " : "end ") + keep.askAt;
    // The script is asked first, in case the class ended, or went on, from another page.
    if (keep.checked !== step) {
      checkKeep(step);
      return;
    }
    if (left > 0) {
      if (!keep.sending || keep.stage === "ask") showKeepAsk(left); // closed with Escape, it stays closed while Continue sends
      keep.timer = setTimeout(keepTick, left % 1000 || 1000);
    } else if (!live.busy) {
      finishLiveClass(true);
    } else {
      keep.timer = setTimeout(keepTick, 5000);
    }
  }

  function checkKeep(step) {
    if (keep.checking) return;
    keep.checking = true;
    callBackend({ action: "liveState" }).then(function (res) {
      if (!res || !res.ok || live.moving) return;
      live.remote = res;
      if (!res.running) live.teacherIndex = null;
      noteKeep(res);
    }, function () { /* goes ahead without it */ }).then(function () {
      keep.checking = false;
      keep.checked = step;
      keepTick();
      renderLiveIfChanged();
    });
  }

  function continueLiveClass() {
    if (keep.sending) return;
    keep.sending = true;
    keep.error = "";
    keepTick();
    callBackend({ action: "liveKeep", passcode: state.teacher.passcode }).then(function (res) {
      if (res && res.ok) {
        noteKeep(res);
      } else if (res && res.error === "not-live") {
        live.remote = { running: false };
        live.teacherIndex = null;
        keep.askAt = 0;
        keep.session = "";
        showKeepEnded(t("The class had already ended."));
      } else if (res && res.error === "wrong-passcode") {
        forgetTeacherPasscode();
        state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
      } else {
        // bad-request: a Google script from before Continue, so this page keeps the time.
        keep.askAt = Date.now() + LIVE_ASK_MS;
      }
    }, function () {
      keep.error = t("Couldn't reach the class service. Check your connection and try again.");
    }).then(function () {
      keep.sending = false;
      keepTick();
      renderLiveIfChanged();
    });
  }

  // Outside #app, so redrawing the page leaves it alone.
  function keepDialog() {
    if (keep.box) return;
    var ui = keep.ui = {};
    ui.title = el("h2", { id: "keep-title" });
    ui.count = el("p", { class: "keep-count" });
    ui.text = el("p", { id: "keep-text" });
    ui.hint = el("p", { class: "hint" });
    ui.error = el("p", { class: "notice error" });
    ui.go = el("button", { class: "btn primary", type: "button", onclick: function () {
      if (keep.stage === "ask") continueLiveClass(); else closeKeep();
    } });
    ui.end = el("button", { class: "btn", type: "button", onclick: function () { finishLiveClass(false); } });
    keep.box = el("dialog", {
      class: "keep-dialog no-print", role: "alertdialog", "aria-labelledby": "keep-title", "aria-describedby": "keep-text",
      // Escape closes it, which is Continue while it asks.
      onclose: function () {
        if (keep.box.open) return; // opened again since
        var asking = keep.stage === "ask";
        keep.stage = "";
        markTitle();
        if (asking) continueLiveClass();
      }
    }, [ui.title, ui.count, ui.text, ui.hint, ui.error, el("div", { class: "actions" }, [ui.go, ui.end])]);
    document.body.appendChild(keep.box);
  }

  function showKeepAsk(left) {
    keepDialog();
    var ui = keep.ui;
    var s = Math.ceil(left / 1000);
    ui.title.textContent = t("Still teaching?");
    ui.count.hidden = false;
    ui.count.textContent = Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
    ui.text.textContent = t("When this reaches 0:00, the live class ends for everyone, unless you press Continue.");
    ui.hint.hidden = false;
    ui.hint.textContent = t("You're asked every {n} minutes, so a class isn't left running by mistake.", { n: LIVE_ASK_MS / 60000 });
    ui.error.hidden = !keep.error;
    ui.error.textContent = keep.error;
    ui.go.textContent = keep.sending ? t("Continuing…") : t("Continue");
    ui.end.hidden = false;
    ui.end.disabled = keep.sending || live.busy;
    ui.end.textContent = t("End class now");
    openKeep("ask");
  }

  function showKeepEnded(message) {
    keepDialog();
    var ui = keep.ui;
    keep.error = "";
    ui.title.textContent = t("The live class has ended");
    ui.count.hidden = true;
    ui.text.textContent = message;
    ui.hint.hidden = true;
    ui.error.hidden = true;
    ui.go.textContent = t("OK");
    ui.end.hidden = true;
    openKeep("ended");
    ui.go.focus();
  }

  function openKeep(stage) {
    keep.stage = stage;
    if (!keep.box.open) keep.box.showModal(); // puts the focus on its first button
    markTitle();
  }

  function closeKeep() {
    keep.stage = "";
    keep.error = "";
    if (keep.box && keep.box.open) keep.box.close();
    markTitle();
  }

  // The tab's title starts with ⏰ while it asks, for a teacher who's on another tab.
  function markTitle() {
    var title = document.title.replace(/^⏰ /, "");
    document.title = (keep.stage === "ask" ? "⏰ " : "") + title;
  }

  function joinLiveClass(name, email) {
    live.joining = true;
    live.joinError = "";
    render();
    callBackend({ action: "liveJoin", name: name, email: email }).then(function (res) {
      if (res && res.ok) {
        live.remote = res;
        live.joinedSession = res.sessionId;
        live.joinedThisVisit = true;
        live.joinedAs = name;
        live.email = email;
        writeSetting("hebrewClass.liveEmail", email);
        writeSetting("hebrewClass.liveSession", res.sessionId);
        writeSetting("hebrewClass.liveName", name);
        boardChanged();
      } else if (res && res.error === "not-live") {
        live.remote = { running: false };
        live.joinError = t("The class isn't live right now.");
      } else if (res && res.error === "bad-name") {
        live.joinError = t("Please enter your name.");
      } else if (res && res.error === "bad-email") {
        live.joinError = t("That email doesn't look right. You can also leave it empty.");
      } else {
        live.joinError = t("Couldn't join. Try again.");
      }
    }, function () {
      live.joinError = t("Couldn't reach the class service. Check your connection and try again.");
    }).then(function () {
      live.joining = false;
      render();
      scheduleLivePoll();
    });
  }

  function renderLive(lesson) {
    live.shownKey = liveKey();

    if (!config.resultsUrl) {
      return el("p", { class: "notice", text: t("The live class needs the Google script connected (see README.md).") });
    }
    var parts = [];
    // Students see the vowel marks switch only once there are words to show.
    if (isLiveTeacher() || liveHere(lesson)) parts.push(el("div", { class: "toolbar study-toolbar no-print" }, [niqqudToggle(), gameOn() ? trToggle() : null]));
    if (live.error) parts.push(el("p", { class: "notice error", text: live.error }));
    parts.push(isLiveTeacher() ? renderLiveTeacher(lesson) : renderLiveStudent(lesson));
    return el("div", { class: "live-view" }, parts);
  }

  function liveCard(lesson, index, teacher) {
    var list = cardList(lesson);
    if (!list.length) return [el("p", { class: "notice", text: t("This lesson has no phrases yet.") })];
    index = Math.min(index, list.length - 1);
    var pct = Math.round(((index + 1) / list.length) * 100);
    var card = wordCard(list[index]);
    var nodes = [
      el("div", { class: "progress-bar", "aria-hidden": "true" }, [el("span", { style: "width:" + pct + "%" })]),
      card
    ];
    if (teacher) {
      addSwipe(card, moveLive);
      nodes.push(el("div", { class: "card-nav" }, [
        el("button", { class: "btn", type: "button", disabled: index === 0, onclick: function () { moveLive(-1); }, text: t("← Previous") }),
        el("span", { class: "card-count", "aria-live": "polite", text: (index + 1) + " / " + list.length }),
        el("button", { class: "btn primary", type: "button", disabled: index === list.length - 1, onclick: function () { moveLive(1); }, text: t("Next word →") })
      ]));
    } else {
      nodes.push(el("p", { class: "live-follow", "aria-live": "polite" }, [
        el("span", { class: "live-dot on", "aria-hidden": "true" }),
        t("Following your teacher") + " · " + (index + 1) + " / " + list.length
      ]));
    }
    var explanation = sectionExplanation(list[index]);
    if (explanation) nodes.push(explanation);
    return nodes;
  }

  function renderLiveTeacher(lesson) {
    var r = live.remote || {};
    var wrap = el("div");
    if (!live.checked) {
      wrap.appendChild(el("p", { class: "notice", text: t("Checking whether a class is live…") }));
      return wrap;
    }
    if (!liveHere(lesson)) {
      var other = r.running && findLesson(r.lessonId);
      // Before a class, the list opens another lesson to start it on.
      var picker = lessonPicker("live", t("Change lesson"), "live", lesson);
      wrap.appendChild(el("div", { class: "subtabs no-print" }, [picker.button, picker.menu]));
      // With a class running on another lesson (opened from an old link, or Back),
      // the class can come here, or a new one can start, which ends it.
      wrap.appendChild(el("div", { class: "card live-start" }, [
        el("h2", { text: t("Teach this lesson live") }),
        el("p", { text: t("Start the class, then share this page's link with your students. They join with their name and see whichever word you're on, a few seconds after you move.") }),
        r.running ? el("p", { class: "notice", text: t("A live class is running for “{lesson}”. Move it here to keep everyone in it, or start a new class here, which ends it.", { lesson: other ? lessonName(other) : r.lessonId }) }) : null,
        el("div", { class: "actions" }, [
          r.running ? el("button", { class: "btn primary", type: "button", disabled: live.busy || live.moving, onclick: function () { moveLiveClass(lesson); }, text: t("Move the class here") }) : null,
          el("button", { class: "btn" + (r.running ? "" : " primary"), type: "button", disabled: live.busy || live.moving, onclick: function () { startLiveClass(lesson); }, text: live.busy ? t("Starting…") : r.running ? t("Start a new class") : t("Start live class") })
        ])
      ]));
      var meter = usageMeter(t);
      if (meter) wrap.appendChild(meter);
      wrap.appendChild(teacherSignOut());
      return wrap;
    }

    var playing = gameOn();
    if (playing) {
      wrap.appendChild(renderGame(true));
    } else {
      // During the class, the list moves it to another lesson; everyone stays in it.
      var mover = lessonPicker("live", t("Change lesson"), "live", lesson, {
        choose: moveLiveClass,
        title: t("Move the class to another lesson. Everyone who joined stays in it.")
      });
      wrap.appendChild(el("div", { class: "subtabs no-print" }, [mover.button, mover.menu]));
      liveCard(lesson, liveIndex(), true).forEach(function (n) { wrap.appendChild(n); });
    }
    wrap.appendChild(callPanel());
    var people = live.attendees;
    wrap.appendChild(el("div", { class: "card live-panel" }, [
      el("div", { class: "live-panel-head" }, [
        el("h2", null, [el("span", { class: "live-dot on", "aria-hidden": "true" }), t("Live now")]),
        el("button", { class: "btn", type: "button", disabled: live.busy, onclick: endLiveClass, text: t("End class") })
      ]),
      el("p", { class: "muted", text: people.length ? t(people.length === 1 ? "1 student has joined:" : "{n} students have joined:", { n: people.length }) : t("No students have joined yet. Share this page's link with them.") }),
      people.length ? el("ul", { class: "live-people" }, people.map(function (p) {
        return el("li", { translate: "no", text: attendeeLabel(p) });
      })) : null,
      playing ? null : el("p", { class: "hint", text: t("Use the ← → arrow keys or the buttons to move. Students' screens follow within a few seconds.") })
    ]));
    if (!playing) {
      var launcher = gameLauncher(lesson);
      if (launcher) wrap.appendChild(launcher);
    }
    var meter = usageMeter(t);
    if (meter) wrap.appendChild(meter);
    return wrap;
  }

  /* ---------- Video minutes meter ----------
     For the teacher, on Live class and the Teacher page: this month's video
     minutes on the whole Daily account (every call, the test script's too)
     against Daily's 10,000 free ones, read by the script from Daily's records. */

  var USAGE_REFRESH_MS = 5 * 60000;
  var usage = { info: null, loading: false, at: 0 }; // info: { minutes, free, since } from the script

  function loadCallUsage() {
    if (!config.resultsUrl || !state.teacher.passcode || usage.loading || Date.now() - usage.at < USAGE_REFRESH_MS) return;
    usage.loading = true;
    var before = JSON.stringify(usage.info);
    callBackend({ action: "callUsage", passcode: state.teacher.passcode }).then(function (res) {
      if (res && res.ok) usage.info = { minutes: Number(res.minutes) || 0, free: Number(res.free) || 10000, since: res.since };
      // No meter without a Daily key, or with a script from before it (bad-request).
      else if (res && (res.error === "no-video" || res.error === "bad-request")) usage.info = null;
    }, function () { /* keep the last numbers */ }).then(function () {
      usage.loading = false;
      usage.at = Date.now();
      var onLive = state.route.view === "lesson" && state.route.tab === "live" && isLiveTeacher();
      if (JSON.stringify(usage.info) !== before && (onTeacherPage() || onLive)) render();
    });
  }

  // tr is t on Live class; the Teacher page passes english, as it stays in English.
  function usageMeter(tr) {
    var info = usage.info;
    if (!info) return null;
    var pct = info.minutes / info.free * 100;
    // Tenths below 10%, so the first minutes show; never more than the bar can hold.
    var shown = pct > 0 && pct < 10 ? Math.max(0.1, Math.round(pct * 10) / 10) : Math.round(pct);
    var level = pct >= 90 ? " high" : pct >= 75 ? " mid" : "";
    var locale = tr === t ? dateLocale() : undefined;
    var since = new Date(info.since).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" });
    return el("div", { class: "card usage-card no-print" + level }, [
      el("div", { class: "usage-head" }, [
        el("h2", { text: tr("Video minutes this month") }),
        el("span", { class: "usage-pct", text: shown.toLocaleString(locale) + "%" })
      ]),
      el("div", { class: "usage-bar", "aria-hidden": "true" }, [el("span", { style: "width:" + Math.min(100, pct) + "%" })]),
      el("p", { class: "usage-text", text: tr("{used} of {free} free minutes", { used: info.minutes.toLocaleString(locale), free: info.free.toLocaleString(locale) }) }),
      el("p", { class: "hint", text: tr("Since {date}, for every call on your Daily account. Daily charges for minutes above the free ones.", { date: since }) })
    ]);
  }

  function english(text, vars) {
    return vars ? text.replace(/\{(\w+)\}/g, function (m, key) { return key in vars ? String(vars[key]) : m; }) : text;
  }

  function teacherSignOut() {
    return el("p", { class: "hint" }, [
      t("You're signed in as the teacher on this browser.") + " ",
      el("button", { class: "linklike", type: "button", text: t("Sign out"), onclick: signOut })
    ]);
  }

  function renderLiveStudent(lesson) {
    var r = live.remote || {};
    var wrap = el("div");
    if (!live.checked) {
      wrap.appendChild(el("p", { class: "notice", text: t("Checking whether the class is live…") }));
    } else if (!r.running) {
      wrap.appendChild(el("div", { class: "card live-start" }, [
        el("h2", { text: live.joinedThisVisit ? t("The live class has ended") : t("The class isn't live right now") }),
        el("p", { text: live.joinedThisVisit ? t("Thanks for joining! You can keep practising with Word by word or the quiz.") : t("When your teacher starts the class, you can join here. This page checks every few seconds, so you can leave it open.") })
      ]));
    } else if (r.lessonId !== lesson.id) {
      var other = findLesson(r.lessonId);
      wrap.appendChild(el("div", { class: "card live-start" }, [
        el("h2", { text: t("The live class is on another lesson") }),
        other ? el("a", { class: "btn primary", href: lessonUrl(other, "live"), text: t("Go to “{lesson}”", { lesson: lessonName(other) }) }) : el("p", { text: t("Reload the page to see the newest lessons.") })
      ]));
    } else if (live.joinedSession !== r.sessionId) {
      wrap.appendChild(joinForm());
    } else {
      live.joinedThisVisit = true;
      if (gameOn()) wrap.appendChild(renderGame(false));
      else liveCard(lesson, liveIndex(), false).forEach(function (n) { wrap.appendChild(n); });
      wrap.appendChild(callPanel());
      wrap.appendChild(el("p", { class: "hint live-signed", text: t("Joined as {name}", { name: live.joinedAs || state.studentName }) }));
    }
    return wrap;
  }

  function joinForm() {
    var nameInput = el("input", {
      type: "text",
      id: "live-name",
      required: true,
      maxlength: "60",
      autocomplete: "name",
      value: state.studentName
    });
    var emailInput = el("input", {
      type: "email",
      id: "live-email",
      autocomplete: "email",
      value: live.email,
      oninput: function (e) { live.email = e.target.value; }
    });
    return el("form", {
      class: "card live-start",
      onsubmit: function (e) {
        e.preventDefault();
        var name = nameInput.value.trim();
        if (name && !live.joining) joinLiveClass(name, emailInput.value.trim());
      }
    }, [
      el("h2", null, [el("span", { class: "live-dot on", "aria-hidden": "true" }), t("The class is live")]),
      el("p", { text: t("Enter your name to join. You'll see the word your teacher is on.") }),
      el("div", { class: "field" }, [el("label", { for: "live-name", text: t("Your name") }), nameInput]),
      el("div", { class: "field" }, [el("label", { for: "live-email", text: t("Your email (optional)") }), emailInput]),
      live.joinError ? el("p", { class: "notice error", text: live.joinError }) : null,
      el("button", { class: "btn primary", type: "submit", disabled: live.joining, text: live.joining ? t("Joining…") : t("Join the class") })
    ]);
  }

  /* ---------- Live quiz game ----------
     During a live class the teacher can play a quiz game on the lesson with
     everyone in the class. Each question opens on every student's page at the
     same moment, with up to four answers marked א ב ג ד: it shows a meaning
     to choose the Hebrew for (only that way round, so it suits beginners, as
     the teacher asked; the Advanced Quiz in Self study goes both ways). A right
     answer scores 500 to 1,000 points (more the faster), plus a bonus for
     answers right in a row. When the time is up, or everyone playing has answered,
     everyone sees the right answer and the leaderboard; after the last
     question, the podium. The teacher's page makes the questions and moves the
     game on; the Google script keeps the game and does the scoring (Code.gs). */

  var GAME_SIZES = [5, 10, 15, 20];
  var GAME_SECONDS = [15, 25, 35]; // 5 more than at first, as the teacher asked (Code.gs allows these)
  var GAME_MARKS = ["א", "ב", "ג", "ד"];
  var GAME_POLL_MS = 1500;         // the teacher's page while a question is open, to count the answers
  var GAME_REVEAL_AFTER_MS = 2000; // the teacher's page shows the answer this long after the time is up, for answers on their way

  var game = {
    remote: null,    // the game in the script's last reply, or null
    size: 10,        // the teacher's choices for the next game
    seconds: 25,
    kind: "",        // "words" or "pictures" when the teacher chose; "" for the other kind than the last game's
    sending: false,  // the teacher's Start, Show the answer, Next or End is on its way
    pending: "",     // which of those, for its button to say so
    acts: 0,        // counts the starts and ends of those, so a check from before one isn't used
    error: "",
    opens: {},       // "game|question" -> when the question opens, on this computer's clock
    seen: {},        // "game|question" -> when it was first on this student's screen, open (later than opens if it arrived late)
    picks: {},      // "game|question" -> { choice, status: "sending", "sent", "failed" or "late" }
    revealed: {},    // "game|question" -> the teacher's page has asked to show the answer
    heard: {},       // the answers and podiums whose sound has played
    party: "",       // the game whose confetti has fallen
    count: null,     // the number counting down
    worth: null,     // what a right answer is worth now, counting down from 1,000
    timer: null
  };

  function gameOn() {
    return !!(game.remote && live.remote && live.remote.running);
  }

  function gameQuestionKey(g) {
    return g.id + "|" + g.index;
  }

  // A phrase's form by its place in the lesson file: "section-row.form".
  function gameFormId(form) {
    return form.row.id + "." + form.row.forms.indexOf(form);
  }

  function gameForm(lesson, id) {
    var m = /^(\d+)-(\d+)\.(\d+)$/.exec(id || "");
    var section = m && lesson.sections[Number(m[1])];
    var row = section && section.rows[Number(m[2])];
    return (row && row.forms[Number(m[3])]) || null;
  }

  // The lesson's phrases, each once (two rows with the same Hebrew count as one).
  function gameRows(lesson) {
    var seen = {};
    var rows = [];
    lesson.sections.forEach(function (section) {
      section.rows.forEach(function (row) {
        var key = plain(row.forms[0].he);
        if (seen[key]) return;
        seen[key] = true;
        rows.push(row);
      });
    });
    return rows;
  }

  // Questions on the lesson's phrases in a new mixed order: each shows the
  // meaning, or in a picture game the phrase's picture, to choose the Hebrew for.
  function makeGameQuestions(lesson, size, kind) {
    var pictures = kind === "pictures";
    var pool = pictures ? pictureForms(lesson) : lesson.forms;
    return shuffle(pictures ? pictureRows(lesson) : gameRows(lesson)).slice(0, size).map(function (row) {
      var form = anyForm(row);
      var options = gameOptions(form, pool);
      return { ask: pictures ? "picture" : "meaning", forms: options.map(gameFormId), answer: options.indexOf(form) };
    });
  }

  // Every other game of a class is a picture game, as the teacher asked: the
  // script says which kind the class's last game was. A lesson without
  // pictures has only word games. The teacher can choose the other kind.
  function gameKind(lesson) {
    if (!hasPictures(lesson)) return "words";
    if (game.kind) return game.kind;
    return live.remote && live.remote.lastGame === "words" ? "pictures" : "words";
  }

  // How many answers to wait for: everyone who joined, until someone has
  // answered; then only those playing (who answered a question of this game),
  // so a student who joined but isn't playing doesn't hold everyone up.
  function gamePlayersExpected(g) {
    var joined = live.attendees.length;
    return g.players ? Math.min(joined || g.players, g.players) : joined;
  }

  // The right form and up to three from other phrases, no two alike in Hebrew or in meaning in any language.
  function gameOptions(form, allForms) {
    var chosen = [form];
    shuffle(allForms.slice()).forEach(function (f) {
      if (chosen.length >= GAME_MARKS.length) return;
      var alike = chosen.some(function (c) {
        return c.row === f.row || plain(c.he) === plain(f.he) || LANGUAGES.some(function (l) {
          return promptFor(c, l.code) === promptFor(f, l.code);
        });
      });
      if (!alike) chosen.push(f);
    });
    return shuffle(chosen);
  }

  // From each reply about the class.
  function noteGame(res) {
    var g = (res && res.running && res.game) || null;
    game.remote = g;
    if (!g) {
      gameTick();
      return;
    }
    var key = gameQuestionKey(g);
    if (g.phase === "question" && typeof g.opensIn === "number") {
      var at = Date.now() + g.opensIn;
      // A later check moves it only when it was well off, so the countdown doesn't jump.
      if (!game.opens[key] || (Date.now() < game.opens[key] && Math.abs(at - game.opens[key]) > 1500)) game.opens[key] = at;
    }
    var me = g.me;
    var pick = game.picks[key];
    // Answered before the page was reloaded.
    if (me && typeof me.choice === "number" && (!pick || pick.status === "failed")) game.picks[key] = { choice: me.choice, status: "sent" };
    var expected = gamePlayersExpected(g);
    if (isLiveTeacher() && g.phase === "question" && expected && g.answered >= expected && gameStage() === "open") {
      revealQuestion(); // everyone playing has answered
    }
    if ((g.phase === "reveal" || g.phase === "final") && !game.heard[key + g.phase] && onLivePage()) {
      game.heard[key + g.phase] = true;
      if (g.phase === "final") gameSound("win");
      else if (me && me.last) gameSound(me.last.points ? "right" : "wrong");
    }
    gameTick();
  }

  // During a question: "ready" until it opens, "open", then "over" until the answer shows. Otherwise the phase.
  function gameStage() {
    var g = game.remote;
    if (!g) return "";
    if (g.phase !== "question") return g.phase;
    var now = Date.now();
    var at = game.opens[gameQuestionKey(g)] || now;
    return now < at ? "ready" : now < at + g.seconds * 1000 ? "open" : "over";
  }

  // Counts down, redraws the page as the question opens and closes, and on the
  // teacher's page shows the answer once the time is up.
  function gameTick() {
    clearTimeout(game.timer);
    game.timer = null;
    var g = game.remote;
    if (!g || g.phase !== "question" || !onLivePage()) return;
    renderLiveIfChanged(); // its key has the stage
    gameTickText();
    markGameSeen();
    var ends = (game.opens[gameQuestionKey(g)] || 0) + g.seconds * 1000;
    var now = Date.now();
    if (now < ends) {
      game.timer = setTimeout(gameTick, 250);
    } else if (isLiveTeacher()) {
      if (now >= ends + GAME_REVEAL_AFTER_MS) revealQuestion();
      else game.timer = setTimeout(gameTick, ends + GAME_REVEAL_AFTER_MS - now);
    }
  }

  // A student's time counts from when the open question is first on their
  // screen: a page in the background, or a slow connection, can get it late.
  function markGameSeen() {
    var g = game.remote;
    if (!g || isLiveTeacher() || document.hidden || gameStage() !== "open" || !onLivePage()) return;
    var key = gameQuestionKey(g);
    if (!game.seen[key]) game.seen[key] = Date.now();
  }

  // Once per question, when the time is up or everyone has answered.
  function revealQuestion() {
    var g = game.remote;
    if (!g || g.phase !== "question" || game.sending || game.revealed[gameQuestionKey(g)]) return;
    game.revealed[gameQuestionKey(g)] = true;
    sendGameMove("gameReveal");
  }

  function startGame(lesson) {
    var kind = gameKind(lesson);
    var questions = makeGameQuestions(lesson, Math.min(game.size, gameSizeMost(lesson, kind)), kind);
    game.kind = ""; // the next game is the other kind again, unless the teacher chooses
    if (questions.length) sendGameMove("gameStart", { lessonId: lesson.id, seconds: game.seconds, questions: questions });
  }

  function gameSizeMost(lesson, kind) {
    return (kind === "pictures" ? pictureRows(lesson) : gameRows(lesson)).length;
  }

  function endGame() {
    if (window.confirm(t("End the game for everyone?"))) sendGameMove("gameEnd");
  }

  // The teacher's Start, Show the answer, Next and End.
  function sendGameMove(action, extra) {
    var g = game.remote;
    var key = g ? gameQuestionKey(g) : "";
    var body = { action: action, passcode: state.teacher.passcode, id: g ? g.id : "", index: g ? g.index : 0 };
    Object.keys(extra || {}).forEach(function (k) { body[k] = extra[k]; });
    if (action === "gameReveal") game.revealed[key] = true;
    gameSound(""); // a click lets the page play the sounds after it
    game.sending = true;
    game.pending = action;
    game.acts += 1;
    game.error = "";
    if (onLivePage()) render();
    callBackend(body).then(function (res) {
      if (res && res.ok) {
        live.remote = res;
        noteKeep(res);
        noteGame(res);
        return;
      }
      if (action === "gameReveal") delete game.revealed[key];
      if (res && res.error === "wrong-passcode") {
        forgetTeacherPasscode();
        state.teacher.error = "That passcode didn't work. Check it matches the one in your Google script.";
      } else if (res && res.error === "not-live") {
        live.remote = { running: false };
        live.teacherIndex = null;
        game.remote = null;
        noteKeep(live.remote);
      } else if (res && res.error === "bad-request") {
        game.error = t("The quiz game needs the new Google script. Paste the latest Code.gs into Apps Script and deploy a new version.");
      } else {
        game.error = t("That didn't work. Try again.");
      }
    }, function () {
      if (action === "gameReveal") delete game.revealed[key];
      game.error = t("Couldn't reach the class service. Check your connection and try again.");
    }).then(function () {
      game.sending = false;
      game.pending = "";
      game.acts += 1;
      if (onLivePage()) render();
      gameTick();
      scheduleLivePoll();
    });
  }

  // A student's answer. The time counts from when the question showed on this page.
  function answerGame(choice) {
    var g = game.remote;
    if (!g || g.phase !== "question" || gameStage() !== "open") return;
    var key = gameQuestionKey(g);
    var pick = game.picks[key];
    if (pick && pick.status !== "failed") return;
    markGameSeen();
    var ms = Date.now() - (game.seen[key] || game.opens[key] || Date.now());
    pick = game.picks[key] = { choice: choice, status: "sending" };
    gameSound("tap");
    render();
    callBackend({
      action: "gameAnswer", id: g.id, index: g.index, choice: choice, ms: ms,
      name: live.joinedAs || state.studentName, token: state.student ? state.student.token : ""
    }).then(function (res) {
      if (res && res.ok) {
        pick.choice = res.choice; // an earlier answer, from another tab, is the one that counts
        pick.status = "sent";
      } else {
        pick.status = res && res.error === "closed" ? "late" : "failed";
      }
    }, function () {
      pick.status = "failed";
    }).then(function () {
      if (onLivePage()) render();
    });
  }

  // What the page shows of the game, for renderLiveIfChanged.
  function gameKey() {
    var g = game.remote;
    var shown = null;
    if (g) {
      shown = {};
      Object.keys(g).forEach(function (k) { if (k !== "opensIn") shown[k] = g[k]; });
    }
    return JSON.stringify([shown, gameStage(), g ? game.picks[gameQuestionKey(g)] || null : null, game.pending, game.error]);
  }

  /* Short sounds made by the browser: a tap, right, wrong and the podium. A
     browser plays sound only after a click on the page, which every player makes. */
  var gameAudio = null;

  function gameSound(kind) {
    var Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      if (!gameAudio) gameAudio = new Context();
      if (gameAudio.state === "suspended") gameAudio.resume();
      var notes = {
        tap: [[700, 0, 0.08]],
        right: [[660, 0, 0.12], [990, 0.12, 0.3]],
        wrong: [[311, 0, 0.18], [233, 0.18, 0.35]],
        win: [[523, 0, 0.14], [659, 0.14, 0.14], [784, 0.28, 0.14], [1047, 0.42, 0.5]]
      }[kind] || [];
      var start = gameAudio.currentTime + 0.02;
      notes.forEach(function (n) {
        var osc = gameAudio.createOscillator();
        var gain = gameAudio.createGain();
        var at = start + n[1];
        osc.type = "triangle";
        osc.frequency.value = n[0];
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + n[2]);
        osc.connect(gain);
        gain.connect(gameAudio.destination);
        osc.start(at);
        osc.stop(at + n[2] + 0.05);
      });
    } catch (e) { /* no sound */ }
  }

  // Confetti over the page when the podium shows, once per game. Outside #app, so redrawing leaves it falling.
  function gameConfetti(id) {
    if (game.party === id) return;
    game.party = id;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var box = el("div", { class: "confetti no-print", "aria-hidden": "true" });
    for (var i = 0; i < 90; i++) {
      box.appendChild(el("span", {
        class: "game-c" + (i % 5 + 1),
        style: "left:" + (Math.random() * 100).toFixed(1) + "%;--turn:" + Math.floor(Math.random() * 360) + "deg;" +
          "animation-delay:" + (Math.random() * 1.2).toFixed(2) + "s;animation-duration:" + (2.4 + Math.random() * 1.6).toFixed(2) + "s"
      }));
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 5000);
  }

  // What a right answer is worth after `ms` of a question's time, as the
  // script scores it (Code.gs, revealGame): 1,000 at once, down to 500 at the end.
  function gameWorth(ms, seconds) {
    return Math.round(1000 - 500 * Math.min(1, Math.max(0, ms) / (seconds * 1000)));
  }

  function gameWorthText(n) {
    return t("Worth {points}", { points: gamePointsText(n) });
  }

  function gamePointsText(n) {
    return t("{n} points", { n: Number(n || 0).toLocaleString(dateLocale()) });
  }

  // The name this student plays under, as the script compares names.
  function gameMyName() {
    return isLiveTeacher() ? "" : nameKeyOf(live.joinedAs || state.studentName);
  }

  function nameKeyOf(name) {
    return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
  }

  // The teacher's card for starting a game, under the class.
  function gameLauncher(lesson) {
    if (gameRows(lesson).length < 2) return null;
    var pictures = hasPictures(lesson);
    var kind = gameKind(lesson);
    var available = gameSizeMost(lesson, kind);
    var sizes = GAME_SIZES.filter(function (n) { return n < available; });
    if (available <= GAME_SIZES[GAME_SIZES.length - 1]) sizes.push(available);
    if (sizes.indexOf(game.size) < 0) game.size = sizes.indexOf(10) >= 0 ? 10 : sizes[sizes.length - 1];
    return el("section", { class: "card game-launch no-print" }, [
      el("h2", { text: t("Quiz game") }),
      el("p", { text: t("Play a quiz on this lesson with everyone in the class. Each question opens on every student's screen at the same moment, with four answers to choose from. A right answer scores 500 to 1,000 points (more for a fast one), with a bonus for answers right in a row. After each question everyone sees who answered fastest, and the leaderboard.") }),
      pictures ? el("p", { class: "hint", text: t("Every other game is a picture game: each question shows a picture, to choose its Hebrew.") }) : null,
      el("div", { class: "game-options" }, [
        pictures ? el("div", { class: "field" }, [
          el("label", { for: "game-kind", text: t("Kind of game") }),
          el("select", { id: "game-kind", onchange: function (e) { game.kind = e.target.value; render(); } }, [
            el("option", { value: "words", selected: kind === "words", text: t("Words") }),
            el("option", { value: "pictures", selected: kind === "pictures", text: t("Pictures") })
          ])
        ]) : null,
        el("div", { class: "field" }, [
          el("label", { for: "game-size", text: t("Questions") }),
          el("select", { id: "game-size", onchange: function (e) { game.size = Number(e.target.value); } }, sizes.map(function (n) {
            return el("option", { value: String(n), selected: n === game.size, text: String(n) });
          }))
        ]),
        el("div", { class: "field" }, [
          el("label", { for: "game-seconds", text: t("Time for each question") }),
          el("select", { id: "game-seconds", onchange: function (e) { game.seconds = Number(e.target.value); } }, GAME_SECONDS.map(function (s) {
            return el("option", { value: String(s), selected: s === game.seconds, text: t("{n} seconds", { n: s }) });
          }))
        ])
      ]),
      game.error ? el("p", { class: "notice error", text: game.error }) : null,
      el("button", {
        class: "btn primary", type: "button", disabled: game.sending,
        onclick: function () { startGame(lesson); },
        text: game.sending ? t("Starting…") : t("Start the game")
      })
    ]);
  }

  // The game, in place of the word: on the teacher's page and on each student's.
  function renderGame(teacher) {
    var g = game.remote;
    var lesson = findLesson(g.lessonId);
    if (!lesson) return el("section", { class: "card game-card" }, [el("p", { text: t("Reload the page to see the newest lessons.") })]);
    var card = g.phase === "final" ? renderGameFinal(g, teacher) : renderGameQuestion(g, lesson, teacher);
    if (game.error) card.appendChild(el("p", { class: "notice error", text: game.error }));
    return card;
  }

  function renderGameQuestion(g, lesson, teacher) {
    var key = gameQuestionKey(g);
    var stage = gameStage();
    var reveal = g.phase === "reveal";
    var pick = teacher ? null : game.picks[key] || null;
    var asked = gameForm(lesson, g.prompt);
    var forms = (g.forms || []).map(function (id) { return gameForm(lesson, id); });
    if (!asked || forms.indexOf(null) >= 0) return el("section", { class: "card game-card" }, [el("p", { text: t("Reload the page to see the newest lessons.") })]);
    var ends = (game.opens[key] || Date.now()) + g.seconds * 1000;

    game.count = null;
    game.worth = null;
    var head = el("div", { class: "game-head" }, [
      el("span", { class: "game-step", text: t("Question {q} of {count}", { q: g.index + 1, count: g.count }) })
    ]);
    if (stage === "ready") {
      game.count = el("p", { class: "game-ready-count", "aria-hidden": "true" });
      gameTickText();
      return el("section", { class: "card game-card" }, [
        head,
        el("p", { class: "game-ready", text: t("Get ready!") }),
        game.count,
        el("p", { class: "hint game-ready-hint", text: gameReadyHint(g.ask) })
      ]);
    }
    if (stage === "open") {
      game.count = el("span", { class: "game-count", "aria-hidden": "true" });
      head.appendChild(game.count);
      gameTickText();
    } else if (stage === "over") {
      head.appendChild(el("span", { class: "game-count over", text: "0" }));
    }

    var nodes = [head];
    if (stage === "open") {
      var left = Math.max(0, ends - Date.now());
      nodes.push(el("div", { class: "game-time", "aria-hidden": "true" }, [el("span", {
        style: "animation-duration:" + g.seconds + "s;animation-delay:-" + ((g.seconds * 1000 - left) / 1000).toFixed(2) + "s"
      })]));
      // Not once the student has answered: their points are on their way.
      if (teacher || !pick || pick.status === "failed") {
        game.worth = el("p", { class: "game-worth", "aria-hidden": "true" });
        nodes.push(game.worth);
        gameTickText();
      }
    } else {
      nodes.push(el("div", { class: "game-time done", "aria-hidden": "true" }, [el("span")]));
    }

    nodes.push(gamePrompt(g.ask, asked));

    var mine = reveal && g.me && g.me.last ? g.me.last.choice : pick ? pick.choice : -1;
    var canAnswer = !teacher && stage === "open" && (!pick || pick.status === "failed");
    nodes.push(el("div", { class: "game-tiles" + (g.ask === "he" ? " meanings" : "") }, forms.map(function (form, i) {
      var cls = "game-tile game-c" + (i + 1);
      if (reveal) cls += i === g.answer ? " right" : i === mine ? " wrong" : " dim";
      else if (mine >= 0) cls += i === mine ? " picked" : " dim";
      var text = g.ask === "he"
        ? [el("span", { class: "game-tile-text", text: promptFor(form) })]
        : [
          el("span", { class: "game-tile-text", lang: "he", dir: "rtl", text: heb(form.he) }),
          form.tr && state.showTr ? el("span", { class: "game-tile-tr", translate: "no", text: trOf(form) }) : null
        ];
      var count = reveal && g.counts ? g.counts[i] || 0 : null;
      return el("button", {
        class: cls, type: "button", disabled: !canAnswer,
        onclick: function () { answerGame(i); }
      }, [el("span", { class: "game-mark", lang: "he", "aria-hidden": "true", text: GAME_MARKS[i] })].concat(text, [
        reveal && i === g.answer ? el("span", { class: "game-tick", text: "✓" }) : null,
        count !== null ? el("span", { class: "game-tile-count", title: t("How many chose it"), text: String(count) }) : null
      ]));
    })));

    if (reveal) {
      var right = forms[g.answer];
      nodes.push(el("p", { class: "game-answer" }, [
        el("span", { lang: "he", dir: "rtl", text: heb(right.he) }), " ",
        right.tr ? el("span", { class: "tr", translate: "no", text: "(" + trOf(right) + ")" }) : null,
        " = " + promptFor(right) + " ",
        speakButton(right.he)
      ]));
    }

    if (teacher) nodes = nodes.concat(gameTeacherBar(g, reveal));
    else nodes.push(gamePlayerStatus(g, stage, pick, reveal));
    // Who was fastest on this question (an older script doesn't say), then everyone's points.
    var round = reveal && g.round && g.round.length ? g.round : null;
    var top = reveal && g.top && g.top.length ? g.top : null;
    if (round || top) {
      nodes.push(el("div", { class: "game-boards" }, [
        round ? el("div", null, [el("h3", { class: "game-board-title", text: t("This question") }), gameRoundList(round)]) : null,
        top ? el("div", null, [el("h3", { class: "game-board-title", text: t("Leaderboard") }), gameBoardList(top)]) : null
      ]));
    }
    return el("section", { class: "card game-card" + (reveal ? " revealed" : "") }, nodes);
  }

  // Everyone who answered the question: the right answers fastest first, with
  // their time and the points they won, then those who got it wrong.
  function gameRoundList(list) {
    var myName = gameMyName();
    return el("ol", { class: "game-board game-round" }, list.map(function (p) {
      var cls = (myName && nameKeyOf(p.name) === myName ? "me " : "") + (p.right ? "" : "game-wrong");
      return el("li", { class: cls.trim() || null }, [
        el("span", { class: "game-board-place", text: String(p.place) }),
        el("span", { class: "game-board-name", translate: "no", text: p.name }),
        p.right
          ? el("span", { class: "game-board-time", text: gameSecondsText(p.ms) })
          : el("span", { class: "game-board-time", title: t("Not this time"), text: "✗" }),
        el("span", { class: "game-board-points", text: p.right ? "+" + Number(p.points || 0).toLocaleString(dateLocale()) : "" })
      ]);
    }));
  }

  function gameSecondsText(ms) {
    var n = (Math.max(0, Number(ms) || 0) / 1000).toLocaleString(dateLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return t("{n} s", { n: n });
  }

  // What a question asks with, in the game and the Advanced Quizzes: the
  // Hebrew (choose what it means), the meaning or the phrase's picture (choose the Hebrew).
  function gamePrompt(ask, form) {
    if (ask === "he") {
      return el("div", { class: "game-prompt" }, [
        el("p", { class: "game-q", text: t("What does it mean?") }),
        el("p", { class: "game-he", lang: "he", dir: "rtl", text: heb(form.he) }),
        form.tr && state.showTr ? el("p", { class: "game-tr", translate: "no", text: trOf(form) }) : null,
        speakButton(form.he)
      ]);
    }
    return el("div", { class: "game-prompt" }, [
      el("p", { class: "game-q", text: t("How do you say it in Hebrew?") }),
      ask === "picture" && form.row.picture
        ? el("p", { class: "game-picture", role: "img", "aria-label": promptFor(form), translate: "no", text: form.row.picture })
        : el("p", { class: "game-meaning", text: promptFor(form) })
    ]);
  }

  function gameReadyHint(ask) {
    return ask === "he" ? t("Read the Hebrew and choose what it means.")
      : ask === "picture" ? t("Look at the picture and choose the Hebrew.")
      : t("Read the meaning and choose the Hebrew.");
  }

  function gameTickText() {
    var g = game.remote;
    if (!game.count || !g) return;
    var at = game.opens[gameQuestionKey(g)] || Date.now();
    var now = Date.now();
    game.count.textContent = String(Math.max(0, Math.ceil(((now < at ? at : at + g.seconds * 1000) - now) / 1000)));
    if (game.worth) {
      // From when the question was first on this student's screen, as their answer's time is counted.
      var key = gameQuestionKey(g);
      game.worth.textContent = gameWorthText(gameWorth(now - (game.seen[key] || at), g.seconds));
    }
  }

  // Under a student's answers: how their answer is doing, then how they did.
  function gamePlayerStatus(g, stage, pick, reveal) {
    if (reveal) {
      var me = g.me || {};
      var last = me.last;
      var right = !!(last && last.points);
      return el("div", { class: "game-result " + (right ? "good" : "bad"), "aria-live": "polite" }, [
        el("p", { class: "game-result-head", text: !last ? t("No answer this time") : right ? t("Correct!") + " +" + (last.points + last.bonus).toLocaleString(dateLocale()) : t("Not this time") }),
        right && last.bonus ? el("p", { text: t("With a {bonus}-point bonus for {n} right in a row!", { bonus: last.bonus, n: me.streak }) }) : null,
        me.place ? el("p", { class: "game-result-place", text: t("You're in place {place} of {count}, with {points}.", { place: me.place, count: g.players, points: gamePointsText(me.points) }) }) : null
      ]);
    }
    var text = "";
    var cls = "game-status";
    if (pick && pick.status === "sending") text = t("Sending…");
    else if (pick && pick.status === "sent") text = t("Your answer is in! Wait for the others…");
    else if (pick && pick.status === "late") text = t("Too late for this one. Get ready for the next!");
    else if (pick && pick.status === "failed") { text = t("Your answer didn't go through. Tap it again."); cls += " error"; }
    else if (stage === "over") text = t("Time's up!");
    else text = t("Tap your answer. The faster, the more points!");
    return el("p", { class: cls, "aria-live": "polite", text: text });
  }

  // The teacher's buttons, and how many have answered. A button says what it's
  // doing while it waits for the script, which takes a second or two.
  function gameTeacherBar(g, reveal) {
    var people = live.attendees.length;
    var last = g.index + 1 >= g.count;
    var busy = game.pending;
    return [
      el("p", { class: "game-status", "aria-live": "polite", text: reveal
        ? t(g.players === 1 ? "1 player" : "{n} players", { n: g.players })
        : people ? t("{n} of {count} answered", { n: g.answered || 0, count: people }) : t("{n} answered", { n: g.answered || 0 }) }),
      el("div", { class: "actions game-actions" }, [
        reveal
          ? el("button", { class: "btn primary", type: "button", disabled: game.sending, onclick: function () { sendGameMove("gameNext"); },
            text: busy === "gameNext" ? t("Moving on…") : last ? t("See the winners") : t("Next question →") })
          : el("button", { class: "btn primary", type: "button", disabled: game.sending, onclick: function () { sendGameMove("gameReveal"); },
            text: busy === "gameReveal" ? t("Showing the answer…") : t("Show the answer") }),
        el("button", { class: "btn", type: "button", disabled: game.sending, onclick: endGame, text: busy === "gameEnd" ? t("Ending…") : t("End game") })
      ]),
      // The teacher's tiles can't be pressed: the students answer.
      reveal ? null : el("p", { class: "hint game-hint", text: t("Students tap their answers on their own screens. Yours shows how many have answered.") })
    ];
  }

  function gameBoardList(list) {
    var myName = gameMyName();
    return el("ol", { class: "game-board" }, list.map(function (p) {
      return el("li", { class: myName && nameKeyOf(p.name) === myName ? "me" : null }, [
        el("span", { class: "game-board-place", text: String(p.place) }),
        el("span", { class: "game-board-name", translate: "no", text: p.name }),
        el("span", { class: "game-board-points", text: gamePointsText(p.points) })
      ]);
    }));
  }

  // After the last question: the podium, everyone's points, and for the teacher Play again.
  function renderGameFinal(g, teacher) {
    var top = g.top || [];
    var me = g.me || {};
    var medals = ["🥇", "🥈", "🥉"];
    var nodes = [el("h2", { class: "game-final-title", text: t("Final results") })];
    if (!top.length) {
      nodes.push(el("p", { class: "game-status", text: t("Nobody answered this time.") }));
    } else {
      gameConfetti(g.id);
      // Second, first and third, as on a podium.
      nodes.push(el("div", { class: "game-podium" }, [1, 0, 2].map(function (i) {
        var p = top[i];
        if (!p) return el("div", { class: "game-stand empty" });
        return el("div", { class: "game-stand place-" + Math.min(p.place, 3) }, [
          el("span", { class: "game-medal", "aria-hidden": "true", text: medals[Math.min(p.place, 3) - 1] }),
          el("span", { class: "game-stand-name", translate: "no", text: p.name }),
          el("span", { class: "game-stand-points", text: gamePointsText(p.points) }),
          el("span", { class: "game-stand-block", text: String(p.place) })
        ]);
      })));
      if (!teacher && me.place) {
        nodes.push(el("p", { class: "game-result-place", text: t("You finished in place {place} of {count}, with {points}.", { place: me.place, count: g.players, points: gamePointsText(me.points) }) }));
      }
      if (top.length > 3) nodes.push(gameBoardList(top));
    }
    if (teacher) {
      var lesson = findLesson(g.lessonId);
      nodes.push(el("div", { class: "actions game-actions" }, [
        lesson ? el("button", { class: "btn primary", type: "button", disabled: game.sending, onclick: function () { startGame(lesson); },
          text: game.pending === "gameStart" ? t("Starting…") : !hasPictures(lesson) ? t("Play again") : gameKind(lesson) === "pictures" ? t("Play a picture game") : t("Play a word game") }) : null,
        el("button", { class: "btn", type: "button", disabled: game.sending, onclick: function () { sendGameMove("gameEnd"); }, text: game.pending === "gameEnd" ? t("Ending…") : t("Back to the words") })
      ]));
    } else {
      nodes.push(el("p", { class: "hint", text: t("Well done! Your teacher will go on with the class in a moment.") }));
    }
    return el("section", { class: "card game-card game-final" }, nodes);
  }

  /* ---------- Live class video call ----------
     When the Google script has a Daily key, everyone in the live class is in a
     video call on the Live class page. The teacher and the first 10 students to
     join can turn on their camera and see each other; everyone can listen and
     talk. The page draws the videos itself with Daily's call object, so Show
     videos can hide them (and stop downloading them) while the sound keeps
     playing. Students start muted with the camera off; the teacher starts with
     both on. Leaving the Live class page leaves the call; coming back rejoins. */

  var DAILY_SCRIPT = "https://unpkg.com/@daily-co/daily-js@0.94.0/dist/daily.js";

  // Why there's no call, from the script or from Daily. The class goes on without it.
  // The script keeps calls within Daily's free minutes (see Code.gs).
  var CALL_STOPS = {
    "used-up": "This month's free video minutes are used up, so this class has no video call. Everything else works as usual.",
    "call-full": "The video call is full. Everything else works as usual.",
    "meeting-full": "The video call is full. Everything else works as usual.",
    "time-up": "The video call's time is up for this class. Everything else works as usual.",
    "exp-room": "The video call's time is up for this class. Everything else works as usual.",
    "exp-token": "The video call's time is up for this class. Everything else works as usual."
  };

  var call = {
    session: "",         // the class session the call is for, "" when there's none
    status: "",          // "starting", "joined", "failed" or "off" (no call for this class)
    error: "",           // a problem to show, such as a blocked camera
    frame: null,         // Daily's call object
    canVideo: false,     // the teacher, or one of the first students to join
    seats: 10,           // how many students get video, as the script says
    endsAt: 0,           // when Daily ends the call
    shortened: false,    // ended early to stay within the free minutes
    mic: false,
    cam: false,
    showVideos: readSetting("hebrewClass.showVideos", "1") !== "0",
    soundBlocked: false, // the browser wants a tap before it plays sound
    asked: {},           // what was last asked of Daily for each person, so it's asked once
    tiles: {},           // session id -> { box, video, initial, name, muted }
    audios: {},          // session id -> <audio>
    audioBox: null,      // outside the page's content, so re-drawing the page never stops the sound
    leaving: null,       // while the last call closes
    ui: null             // the panel's elements, kept across renders so the videos keep playing
  };
  var dailyLoading = null;

  // The class session this page should be in the call for, or "".
  function callWanted() {
    if (state.route.view !== "lesson" || state.route.tab !== "live") return "";
    var r = live.remote;
    if (!r || !r.running || r.lessonId !== state.route.lessonId) return "";
    return isLiveTeacher() || live.joinedSession === r.sessionId ? r.sessionId : "";
  }

  // Joins or leaves the call to match the page. Runs after every render.
  function syncCall() {
    var want = callWanted();
    if (call.session === want) return;
    if (call.session) leaveCall();
    if (want) joinCall(want);
  }

  function joinCall(session) {
    call.session = session;
    call.status = "starting";
    call.error = "";
    updateCallPanel();
    var body = isLiveTeacher()
      ? { action: "liveCall", passcode: state.teacher.passcode }
      : { action: "liveCall", name: live.joinedAs || state.studentName, email: live.email, token: state.student ? state.student.token : "" };
    callBackend(body).then(function (res) {
      if (call.session !== session) return; // they left meanwhile
      if (res && res.ok) {
        return Promise.all([loadDaily(), call.leaving]).then(function () {
          if (call.session === session) return startDaily(res);
        });
      }
      var error = res && res.error;
      if (error === "wrong-passcode") {
        forgetTeacherPasscode();
        render();
      } else if (error === "not-joined") {
        // The script has no join under this name for the class: join again.
        live.joinedSession = "";
        removeSetting("hebrewClass.liveSession");
        render();
      } else if (error === "bad-request" || error === "no-video" || error === "not-live") {
        // A script from before the call, no Daily key, or the class just ended.
        call.status = "off";
        updateCallPanel();
      } else if (CALL_STOPS[error]) {
        pauseCall(t(CALL_STOPS[error]));
      } else {
        failCall(error === "wrong-pin" ? t("Sign out and sign in again to use the video call.") : t("The video call couldn't start."));
      }
    }).catch(function () {
      if (call.session === session) failCall(t("The video call couldn't start. Check your connection."));
    });
  }

  // daily-js is loaded only for a live class that has the call.
  function loadDaily() {
    if (window.Daily || window.DailyIframe) return Promise.resolve();
    if (!dailyLoading) {
      dailyLoading = new Promise(function (resolve, reject) {
        var script = el("script", { src: DAILY_SCRIPT, crossorigin: "anonymous" });
        script.onload = resolve;
        script.onerror = function () {
          dailyLoading = null;
          script.remove();
          reject(new Error("daily-js didn't load"));
        };
        document.head.appendChild(script);
      });
    }
    return dailyLoading;
  }

  function startDaily(info) {
    var Daily = window.Daily || window.DailyIframe;
    var teacher = isLiveTeacher();
    var frame = Daily.createCallObject({ subscribeToTracksAutomatically: false });
    call.frame = frame;
    call.canVideo = !!info.video;
    call.seats = info.seats || call.seats;
    call.endsAt = info.endsAt || 0;
    call.shortened = !!info.shortened;
    call.mic = teacher;
    call.cam = teacher && call.canVideo;
    // Events from a call this page has since left are ignored.
    function current(fn) {
      return function (e) { if (call.frame === frame) fn(e); };
    }
    ["participant-joined", "participant-updated", "participant-left", "track-started", "track-stopped"].forEach(function (name) {
      frame.on(name, current(onCallChange));
    });
    frame.on("joined-meeting", current(function () {
      call.status = "joined";
      onCallChange();
    }));
    frame.on("camera-error", current(function (e) {
      call.mic = !!frame.localAudio();
      call.cam = !!frame.localVideo();
      call.error = deviceError(e && e.error);
      updateCallPanel();
    }));
    frame.on("error", current(function (e) {
      var type = e && e.error && e.error.type;
      if (CALL_STOPS[type]) pauseCall(t(CALL_STOPS[type]));
      else failCall(t("The video call was disconnected."));
    }));
    frame.on("left-meeting", current(function () { failCall(t("The video call was disconnected.")); }));
    return frame.join({ url: info.url, token: info.token, startAudioOff: !call.mic, startVideoOff: !call.cam });
  }

  function deviceError(error) {
    var type = (error && error.type) || "";
    if (type === "permissions") return t("Your browser blocked the camera or microphone. Allow them for this site (the icon next to the address), then try again.");
    if (type === "not-found") return t("No camera or microphone was found on this device.");
    if (/in-use/.test(type)) return t("Another app is using the camera or microphone. Close it and try again.");
    return t("The camera or microphone couldn't start.");
  }

  // Stays on this class's session, so it isn't tried again by itself: Try again does that.
  function failCall(message) {
    var session = call.session;
    closeCall();
    call.session = session;
    call.status = "failed";
    call.error = message;
    updateCallPanel();
  }

  // No call for the rest of this class, and no Try again: it wouldn't help.
  function pauseCall(message) {
    failCall(message);
    call.status = "paused";
    updateCallPanel();
  }

  function retryCall() {
    var session = call.session;
    closeCall();
    if (session) joinCall(session);
  }

  function leaveCall() {
    closeCall();
    updateCallPanel();
  }

  function closeCall() {
    var frame = call.frame;
    call.frame = null;
    call.session = "";
    call.status = "";
    call.error = "";
    call.canVideo = false;
    call.endsAt = 0;
    call.shortened = false;
    call.soundBlocked = false;
    call.asked = {};
    Object.keys(call.tiles).forEach(removeTile);
    Object.keys(call.audios).forEach(removeAudio);
    if (!frame) return;
    var closing = Promise.resolve().then(function () { return frame.destroy(); }).catch(function () { /* already gone */ });
    call.leaving = closing;
    closing.then(function () { if (call.leaving === closing) call.leaving = null; });
  }

  // The teacher and the first students to join have "v-" at the start of their call ID (see Code.gs).
  function hasVideoSeat(p) {
    return !!p.owner || /^v-/.test(p.user_id || "");
  }

  function personName(p) {
    var name = p.owner ? t("Teacher") : p.user_name || "?";
    return p.local ? name + " " + t("(you)") : name;
  }

  function micOn(p) {
    var audio = p.tracks && p.tracks.audio;
    return !!audio && audio.state !== "off" && audio.state !== "blocked";
  }

  function videoTrack(p) {
    var video = p.tracks && p.tracks.video;
    return video && video.state === "playable" && video.persistentTrack || null;
  }

  // Everyone's sound, always; videos only for someone with video who has Show videos on.
  function onCallChange() {
    var frame = call.frame;
    if (!frame) return;
    var people = frame.participants();
    var here = {};
    Object.keys(people).forEach(function (k) {
      var p = people[k];
      if (p.local) return;
      var id = p.session_id;
      here[id] = true;
      var video = call.canVideo && call.showVideos && hasVideoSeat(p);
      var ask = video ? "sound+video" : "sound";
      if (call.asked[id] !== ask) {
        call.asked[id] = ask;
        try {
          frame.updateParticipant(id, { setSubscribedTracks: { audio: true, video: video, screenVideo: false } });
        } catch (e) { delete call.asked[id]; }
      }
      playSound(id, p.tracks && p.tracks.audio);
    });
    Object.keys(call.audios).forEach(function (id) { if (!here[id]) removeAudio(id); });
    Object.keys(call.asked).forEach(function (id) { if (!here[id]) delete call.asked[id]; });
    updateCallPanel();
  }

  function playSound(id, track) {
    var media = track && track.persistentTrack;
    if (!media) return;
    var audio = call.audios[id];
    if (!audio) {
      if (!call.audioBox) {
        call.audioBox = el("div", { hidden: true });
        document.body.appendChild(call.audioBox);
      }
      audio = el("audio", { autoplay: true });
      call.audioBox.appendChild(audio);
      call.audios[id] = audio;
    }
    if (!audio.srcObject || audio.srcObject.getAudioTracks()[0] !== media) {
      audio.srcObject = new MediaStream([media]);
      playMedia(audio);
    }
  }

  function playMedia(media) {
    var playing = media.play();
    if (playing && playing.catch) playing.catch(function (e) {
      if (e && e.name === "NotAllowedError" && media.tagName === "AUDIO" && !call.soundBlocked) {
        call.soundBlocked = true;
        updateCallPanel();
      }
    });
  }

  // A tap lets the browser play the sound it held back after a reload.
  function unblockSound() {
    call.soundBlocked = false;
    Object.keys(call.audios).forEach(function (id) { playMedia(call.audios[id]); });
    updateCallPanel();
  }

  function removeAudio(id) {
    var audio = call.audios[id];
    audio.srcObject = null;
    audio.remove();
    delete call.audios[id];
  }

  function toggleMic() {
    if (!call.frame) return;
    call.mic = !call.mic;
    call.error = "";
    call.frame.setLocalAudio(call.mic);
    if (call.soundBlocked) unblockSound();
    updateCallPanel();
  }

  function toggleCam() {
    if (!call.frame || !call.canVideo) return;
    call.cam = !call.cam;
    call.error = "";
    call.frame.setLocalVideo(call.cam);
    if (call.soundBlocked) unblockSound();
    updateCallPanel();
  }

  function setShowVideos(on) {
    call.showVideos = on;
    writeSetting("hebrewClass.showVideos", on ? "1" : "0");
    if (call.frame) onCallChange(); else updateCallPanel();
  }

  // The call's card, made once and only updated after that.
  function callPanel() {
    if (!call.ui) {
      var ui = {};
      ui.title = el("h2");
      ui.showBox = el("input", { type: "checkbox", onchange: function (e) { setShowVideos(e.target.checked); } });
      ui.showText = el("span");
      ui.show = el("label", { class: "toggle call-show" }, [ui.showBox, ui.showText]);
      ui.mic = el("button", { class: "btn call-btn", type: "button", onclick: toggleMic });
      ui.cam = el("button", { class: "btn call-btn", type: "button", onclick: toggleCam });
      ui.sound = el("button", { class: "btn primary", type: "button", onclick: unblockSound });
      ui.retry = el("button", { class: "btn", type: "button", onclick: retryCall });
      ui.status = el("p", { class: "call-status", "aria-live": "polite" });
      ui.grid = el("div", { class: "call-grid" });
      ui.others = el("p", { class: "call-others" });
      ui.note = el("p", { class: "hint call-note" });
      ui.box = el("section", { class: "card call-panel no-print" }, [
        el("div", { class: "call-head" }, [ui.title, ui.show]),
        el("div", { class: "call-controls" }, [ui.mic, ui.cam, ui.sound, ui.retry]),
        ui.status, ui.grid, ui.others, ui.note
      ]);
      call.ui = ui;
    }
    updateCallPanel();
    return call.ui.box;
  }

  function updateCallPanel() {
    var ui = call.ui;
    if (!ui) return;
    var joined = call.status === "joined";
    var failed = call.status === "failed";
    var paused = call.status === "paused";
    ui.box.hidden = call.status === "off";
    ui.title.textContent = t("Video call");
    ui.show.hidden = !call.canVideo;
    ui.showBox.checked = call.showVideos;
    ui.showText.textContent = t("Show videos");
    ui.mic.hidden = !joined;
    ui.mic.textContent = call.mic ? t("Mute") : t("Unmute");
    ui.mic.classList.toggle("is-off", !call.mic);
    ui.cam.hidden = !joined || !call.canVideo;
    ui.cam.textContent = call.cam ? t("Turn camera off") : t("Turn camera on");
    ui.cam.classList.toggle("is-off", !call.cam);
    ui.sound.hidden = !joined || !call.soundBlocked;
    ui.sound.textContent = t("Turn on sound");
    ui.retry.hidden = !failed;
    ui.retry.textContent = t("Try again");
    var status = call.error || (joined || failed || paused ? "" : t("Connecting to the video call…"));
    if (!call.error && joined && call.shortened && call.endsAt) {
      var time = new Date(call.endsAt).toLocaleTimeString(dateLocale(), { hour: "numeric", minute: "2-digit" });
      status = t("To stay within this month's free minutes, the video call ends at {time}.", { time: time });
    }
    ui.status.textContent = status;
    ui.status.hidden = !status;
    ui.status.classList.toggle("error", !!call.error && !paused);

    var people = joined && call.frame ? call.frame.participants() : {};
    var list = Object.keys(people).map(function (k) { return people[k]; });
    var withVideo = list.filter(hasVideoSeat).sort(function (a, b) {
      if (!!a.owner !== !!b.owner) return a.owner ? -1 : 1;
      return joinedAt(a) - joinedAt(b);
    });
    var showGrid = joined && call.canVideo && call.showVideos;
    ui.grid.hidden = !showGrid;
    if (showGrid) updateTiles(withVideo);
    else Object.keys(call.tiles).forEach(removeTile);
    // The people not in the grid, by name.
    var others = list.filter(function (p) { return !p.local && (!showGrid || !hasVideoSeat(p)); }).map(personName);
    ui.others.textContent = others.length ? t(showGrid ? "Sound only: {names}" : "In the call: {names}", { names: others.join(", ") }) : "";
    ui.others.hidden = !others.length;
    ui.note.textContent = t("Video is for your teacher and the first {n} students to join. You can still listen and talk.", { n: call.seats });
    ui.note.hidden = !joined || call.canVideo;
  }

  function joinedAt(p) {
    return p.joined_at ? new Date(p.joined_at).getTime() : 0;
  }

  function updateTiles(list) {
    var grid = call.ui.grid;
    var keep = {};
    list.forEach(function (p, i) {
      var id = p.session_id;
      keep[id] = true;
      var tile = call.tiles[id] || makeTile(id);
      var track = videoTrack(p);
      var video = tile.video;
      if (track) {
        if (!video.srcObject || video.srcObject.getVideoTracks()[0] !== track) video.srcObject = new MediaStream([track]);
        if (video.paused) playMedia(video);
      } else if (video.srcObject) {
        video.srcObject = null;
      }
      var name = personName(p);
      tile.box.classList.toggle("cam-off", !track);
      tile.box.classList.toggle("is-local", !!p.local);
      tile.initial.textContent = name.charAt(0).toUpperCase();
      tile.name.textContent = name;
      tile.muted.hidden = micOn(p);
      tile.muted.setAttribute("aria-label", t("Microphone off"));
      tile.muted.title = t("Microphone off");
      if (grid.children[i] !== tile.box) grid.insertBefore(tile.box, grid.children[i] || null);
    });
    Object.keys(call.tiles).forEach(function (id) { if (!keep[id]) removeTile(id); });
  }

  function makeTile(id) {
    var video = el("video", { autoplay: true, playsinline: true, muted: true });
    video.muted = true; // the sound plays from its own element, so hiding videos keeps it
    var tile = {
      video: video,
      initial: el("span", { class: "call-initial", "aria-hidden": "true" }),
      name: el("span", { class: "call-name" }),
      muted: el("span", { class: "call-muted", role: "img", text: "🔇" })
    };
    tile.box = el("div", { class: "call-tile" }, [video, tile.initial, el("span", { class: "call-label" }, [tile.muted, tile.name])]);
    call.tiles[id] = tile;
    return tile;
  }

  function removeTile(id) {
    var tile = call.tiles[id];
    tile.video.srcObject = null;
    tile.box.remove();
    delete call.tiles[id];
  }

  // Closing or leaving the page leaves the call straight away; coming back to it rejoins.
  window.addEventListener("pagehide", function () {
    if (call.frame) call.frame.leave();
  });
  window.addEventListener("pageshow", function (e) {
    if (e.persisted && call.session) retryCall();
  });

  /* ---------- Teacher dashboard ---------- */

  function loadResults() {
    var t = state.teacher;
    if (!config.resultsUrl || !t.passcode || t.loading) return;
    var rejected = false;
    t.loading = true;
    loadTeacherBoard();
    loadCallUsage(); // every few minutes
    callBackend({ action: "list", passcode: t.passcode }).then(function (res) {
      if (res && res.ok) {
        t.results = res.results || [];
        t.practice = res.practice || [];
        t.students = res.students || [];
        t.pinChanges = res.pinChanges || null; // null: a Google script from before the PIN log
        t.signIns = res.signIns || null;
        t.classes = res.classes || null;
        t.classNames = res.classNames || null;
        t.error = "";
        t.updatedAt = new Date();
      } else if (res && res.error === "wrong-passcode") {
        t.passcode = "";
        t.results = null;
        t.error = "That passcode didn't work. Check it matches the one in your Google script.";
        writeSetting("hebrewClass.teacherPasscode", "");
        rejected = true;
      } else {
        t.error = "The results service replied with an error.";
      }
    }, function () {
      t.error = "Couldn't reach the results service. Check your connection; it will retry.";
    }).then(function () {
      t.loading = false;
      // A rejected passcode signs the teacher out, whatever page they are on.
      if (rejected || onTeacherPage()) render();
    });
  }

  // Everyone's points this week and last, for the championship board card.
  // A wrong passcode is dealt with by loadResults, which runs alongside.
  function loadTeacherBoard() {
    var t = state.teacher;
    if (!config.resultsUrl || !t.passcode || t.boardLoading || t.boardOff) return;
    t.boardLoading = true;
    callBackend({ action: "board", passcode: t.passcode }).then(function (res) {
      if (res && res.ok && res.students) t.board = res;
      else if (res && res.error === "bad-request") t.boardOff = true; // a Google script from before the board
    }, function () { /* tried again with the next refresh */ }).then(function () {
      t.boardLoading = false;
      if (onTeacherPage()) render();
    });
  }

  function setBoardHidden(student, hidden) {
    var t = state.teacher;
    if (t.boardBusy) return;
    t.boardBusy = student.name;
    t.boardError = "";
    render();
    callBackend({ action: "boardHide", passcode: t.passcode, name: student.name, hidden: hidden }).then(function (res) {
      if (res && res.ok && res.students) t.board = res;
      else t.boardError = "Couldn't change that. Try again.";
    }, function () {
      t.boardError = "Couldn't reach the class service. Try again.";
    }).then(function () {
      t.boardBusy = "";
      resetBoard(); // the Lessons page on this device shows the change straight away,
      removeSetting(BOARD_SAVED); // without the saved board showing a hidden name first
      render();
    });
  }

  function renderBoardCard(t) {
    var head = el("div", null, [
      el("h2", { text: "Championship board" }),
      el("p", { class: "hint", text: "Last week's champion and this week's top 3 show at the top of the Lessons page. Points: 1 per correct quiz answer (best try at each quiz), 2 per Word of the day, 10 per live class. Hide a name to keep it off the board, such as a test name or a student who'd rather not appear." })
    ]);
    if (t.boardOff) {
      return el("div", { class: "card dash-card" }, [head,
        el("p", { class: "notice", text: "To switch the board on, paste the new results-sheet/Code.gs into your Google script and deploy a new version (Deploy → Manage deployments → Edit → Version: New version)." })]);
    }
    if (!t.board) {
      return el("div", { class: "card dash-card" }, [head, el("p", { class: "notice", text: "Loading the board…" })]);
    }
    var rows = t.board.students.map(function (s) {
      var busy = t.boardBusy === s.name;
      return el("tr", { class: s.hidden ? "board-hidden" : null }, [
        el("th", { scope: "row" }, [s.name, s.hidden ? el("span", { class: "board-tag", text: "Hidden" }) : null]),
        el("td", { class: s.points ? null : "empty", text: s.points ? String(s.points) : "–" }),
        el("td", { class: s.lastWeek ? null : "empty", text: s.lastWeek ? String(s.lastWeek) : "–" }),
        el("td", null, [el("button", {
          class: "btn board-toggle",
          type: "button",
          disabled: !!t.boardBusy,
          "aria-label": (s.hidden ? "Show " : "Hide ") + s.name + " on the board",
          text: busy ? "Saving…" : s.hidden ? "Show" : "Hide",
          onclick: function () { setBoardHidden(s, !s.hidden); }
        })])
      ]);
    });
    return el("div", { class: "card dash-card" }, [
      head,
      t.boardError ? el("p", { class: "notice error", role: "alert", text: t.boardError }) : null,
      rows.length ? el("div", { class: "grid-scroll" }, [el("table", { class: "score-grid board-grid" }, [
        el("thead", null, [el("tr", null, [
          el("th", { scope: "col", text: "Student" }),
          el("th", { scope: "col", text: "This week" }),
          el("th", { scope: "col", text: "Last week" }),
          el("th", { scope: "col" }, [el("span", { class: "visually-hidden", text: "On the board" })])
        ])]),
        el("tbody", null, rows)
      ])]) : el("p", { class: "notice", text: "No students yet." })
    ]);
  }

  // The dashboard is at #/teacher, and at #/progress for a signed-in teacher.
  function onTeacherPage() {
    return state.route.view === "teacher" || (state.route.view === "progress" && isTeacher());
  }

  function studentKey(name) {
    return String(name).trim().toLowerCase().replace(/\s+/g, " ");
  }

  function formatTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function scoreClass(score, total) {
    var pct = total ? score / total : 0;
    return pct >= 0.8 ? "good" : pct >= 0.5 ? "ok" : "low";
  }

  function renderTeacher() {
    var t = state.teacher;
    // The teacher reads it in English: Chrome shouldn't translate it (it was
    // changing words and spacing on the teacher's screen).
    var wrap = el("section", { translate: "no" }, [
      el("a", { class: "back", href: "#/", text: "← All lessons" }),
      el("h1", { text: "Teacher dashboard" })
    ]);

    if (!config.resultsUrl) {
      wrap.appendChild(el("p", { class: "notice", text: "Quiz results aren't connected yet. Follow “Getting quiz results” in README.md, then add the script URL to config.js." }));
      return wrap;
    }

    if (!t.passcode) {
      var input = el("input", { type: "password", required: true, autocomplete: "current-password", id: "teacher-passcode" });
      wrap.appendChild(el("form", {
        class: "card",
        onsubmit: function (e) {
          e.preventDefault();
          var code = input.value.trim();
          if (!code) return;
          signInTeacher(code);
        }
      }, [
        el("p", { style: "margin-top:0", text: "Enter the passcode you set in your Google script. This device will remember it." }),
        t.error ? el("p", { class: "notice error", text: t.error }) : null,
        el("label", { class: "field" }, [el("span", { text: "Passcode" }), input]),
        el("div", { class: "actions" }, [el("button", { class: "btn primary", type: "submit", text: "Open dashboard" })])
      ]));
      return wrap;
    }

    var status = t.loading && !t.results ? "Loading results…"
      : t.updatedAt ? "Updated " + t.updatedAt.toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " · refreshes every 30 seconds"
      : "";
    wrap.appendChild(el("div", { class: "toolbar dash-toolbar" }, [
      el("p", { class: "dash-status", text: status }),
      el("button", { class: "btn", type: "button", text: t.loading ? "Refreshing…" : "Refresh", disabled: t.loading, onclick: loadResults })
    ]));
    if (t.error) wrap.appendChild(el("p", { class: "notice error", text: t.error }));
    if (!t.results) return wrap;

    wrap.appendChild(renderSuggestionsCard());
    var meter = usageMeter(english);
    if (meter) wrap.appendChild(meter);
    if (!t.results.length && !t.practice.length && !t.students.length) {
      wrap.appendChild(el("p", { class: "notice", text: "No students yet. They appear here as soon as someone signs in, finishes a quiz or practises the word of the day." }));
      return wrap;
    }
    wrap.appendChild(renderActivityCard(t));
    wrap.appendChild(renderWeekCard(t));
    if (t.report) wrap.appendChild(renderStudentReport(t));
    wrap.appendChild(renderBoardCard(t));
    wrap.appendChild(renderInvitesCard(t));
    if (t.results.length) {
      wrap.appendChild(renderScoreGrid(t));
      if (t.selected) wrap.appendChild(renderAttempts(t));
      var missedCard = renderMissedCard(t);
      if (missedCard) wrap.appendChild(missedCard);
    }
    var countriesCard = renderCountriesCard(t);
    if (countriesCard) wrap.appendChild(countriesCard);
    var pinCard = renderPinChanges(t);
    if (pinCard) wrap.appendChild(pinCard);
    return wrap;
  }

  // How many students are in each country, most first; clicking a country
  // lists its students. Hidden until the Google script saves countries.
  function renderCountriesCard(t) {
    var names = {};
    var codes = {};
    var unknown = 0;
    t.students.forEach(function (s) {
      if (s.country) {
        (names[s.country] = names[s.country] || []).push(String(s.name).trim());
        if (s.countryCode) codes[s.country] = s.countryCode;
      } else unknown += 1;
    });
    var countries = Object.keys(names).sort(function (a, b) { return names[b].length - names[a].length || a.localeCompare(b); });
    if (!countries.length) return null;
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: "Where students are" }),
      el("p", { class: "hint", text: "From each student's device time zone, saved when they sign in or next open the site." + (unknown ? " Not known yet: " + unknown + (unknown === 1 ? " student." : " students.") : "") + " Click a country to see who is there." }),
      el("ul", { class: "country-list" }, countries.map(function (country, i) {
        var open = t.countryOpen === country;
        var listId = "country-names-" + i;
        return el("li", null, [
          el("button", {
            type: "button",
            class: "country-row",
            "aria-expanded": open ? "true" : "false",
            "aria-controls": open ? listId : null,
            onclick: function () { t.countryOpen = open ? null : country; render(); }
          }, [
            el("span", null, [flagIcon(codes[country]), country]),
            el("span", { class: "country-count", text: String(names[country].length) })
          ]),
          open ? el("ul", { class: "name-list country-names", id: listId }, names[country].sort(function (a, b) { return a.localeCompare(b); }).map(function (name) {
            return el("li", { text: name });
          })) : null
        ]);
      }))
    ]);
  }

  function renderSuggestionsCard() {
    var items = state.suggestions.items;
    // The teacher's own notes aren't waiting for a response.
    var waiting = items ? items.filter(function (s) { return !s.response && s.student !== "Teacher"; }).length : 0;
    var text = !items ? "Read your students' suggestions and respond to them."
      : waiting ? waiting + (waiting === 1 ? " suggestion is" : " suggestions are") + " waiting for your response."
      : items.length ? "You've responded to every suggestion."
      : "No suggestions yet.";
    return el("div", { class: "card dash-card suggest-card" }, [
      el("div", null, [el("h2", { text: "Suggestions box" }), el("p", { class: "hint", text: text })]),
      el("a", { class: "btn" + (waiting ? " primary" : ""), href: "#/suggestions", text: waiting ? "Respond" : "Open" })
    ]);
  }

  // Every student the sheet knows: signed in, took a quiz or practised.
  function knownStudents(t) {
    var names = {};
    function add(name) {
      var key = studentKey(name);
      if (key && !names[key]) names[key] = String(name).trim();
    }
    t.students.forEach(function (s) { add(s.name); });
    t.results.forEach(function (r) { add(r.student); });
    t.practice.forEach(function (p) { add(p.student); });
    return Object.keys(names).sort().map(function (key) { return { key: key, name: names[key] }; });
  }

  function studentData(t, key) {
    function mine(r) { return studentKey(r.student) === key; }
    return { results: t.results.filter(mine), practice: t.practice.filter(mine) };
  }

  // One week for the whole class: quizzes taken, average score, word of the day.
  function teacherWeekStart(t) {
    return addDays(weekStart(new Date()), 7 * t.week);
  }

  // What each student did in the week the teacher is looking at.
  function weekRows(t) {
    var start = teacherWeekStart(t);
    var startKey = dayKey(start);
    var endKey = dayKey(addDays(start, 6));
    return knownStudents(t).map(function (s) {
      var data = studentData(t, s.key);
      var quizzes = data.results.filter(function (r) {
        var d = new Date(r.finishedAt);
        return !isNaN(d) && dayKey(weekStart(d)) === startKey;
      });
      // Counted in the week they were practised, like the championship points.
      var days = {};
      var words = 0;
      data.practice.forEach(function (p) {
        var d = practisedOn(p);
        if (d && dayKey(weekStart(d)) === startKey) { days[d.getDay()] = true; words += 1; }
      });
      return { student: s, quizzes: quizzes, days: days, words: words, avg: averagePercent(quizzes) };
    });
  }

  // The class's week: totals, then one row per student. linked: names open
  // that student's report (on screen); the PDF has plain names.
  function weekNodes(t, linked) {
    var rows = weekRows(t);
    var active = 0, quizzes = 0, words = 0, sum = 0, marked = 0;
    rows.forEach(function (r) {
      if (r.quizzes.length || countDays(r.days)) active += 1;
      quizzes += r.quizzes.length;
      words += r.words;
      if (r.avg !== null) { sum += r.avg; marked += 1; }
    });
    var body = el("tbody", null, rows.map(function (r) {
      var s = r.student;
      var open = t.report === s.key;
      return el("tr", null, [
        el("th", { scope: "row" }, [linked ? el("button", {
          class: "linklike",
          type: "button",
          "aria-expanded": open ? "true" : "false",
          text: s.name,
          onclick: function () {
            t.report = open ? null : s.key;
            render();
            // The report opens below the table, often off screen: go to it.
            var card = document.getElementById("student-report");
            if (card) card.scrollIntoView({ block: "start" });
          }
        }) : s.name]),
        el("td", { class: r.quizzes.length ? null : "empty", text: r.quizzes.length ? String(r.quizzes.length) : "–" }),
        el("td", { class: r.avg === null ? "empty" : null }, [
          r.avg === null ? "–" : el("strong", { class: "score-pill " + scoreClass(r.avg, 100), text: r.avg + "%" })
        ]),
        el("td", null, [dayDots(r.days)])
      ]);
    }));
    return [
      el("div", { class: "stats" }, [
        statTile(active + " of " + rows.length, "students active"),
        statTile(quizzes, quizzes === 1 ? "quiz taken" : "quizzes taken"),
        statTile(marked ? Math.round(sum / marked) + "%" : "–", "class average"),
        statTile(words, "words of the day practised")
      ]),
      el("div", { class: "grid-scroll" }, [el("table", { class: "score-grid week-grid" }, [
        el("thead", null, [el("tr", null, [
          el("th", { scope: "col", text: "Student" }),
          el("th", { scope: "col", text: "Quizzes taken" }),
          el("th", { scope: "col", text: "Average of best scores" }),
          el("th", { scope: "col", text: "Word of the day" })
        ])]),
        body
      ])])
    ];
  }

  // One week for the whole class: quizzes taken, average score, word of the day.
  function renderWeekCard(t) {
    var start = teacherWeekStart(t);
    return el("div", { class: "card dash-card" }, [
      el("div", { class: "week-head" }, [
        el("div", null, [
          el("h2", { text: "Weekly progress" }),
          el("p", { class: "hint", text: weekLabel(start) + (t.week === 0 ? " · this week" : "") + ". Tap a name for that student's full report and PIN buttons (it opens below the table)." })
        ]),
        el("div", { class: "week-nav" }, [
          el("button", { class: "btn", type: "button", "aria-label": "Previous week", text: "←", onclick: function () { t.week -= 1; render(); } }),
          el("button", { class: "btn", type: "button", "aria-label": "Next week", text: "→", disabled: t.week >= 0, onclick: function () { t.week += 1; render(); } }),
          pdfButton(function () { printClassReport(t); })
        ])
      ])
    ].concat(weekNodes(t, true)));
  }

  // The class report as a PDF: the chosen week, then everything so far.
  function printClassReport(t) {
    var nodes = weekNodes(t, false);
    if (t.results.length) {
      nodes.push(el("h3", { class: "report-title", text: "Best score per lesson, all weeks" }), scoreGrid(t, false));
      var missed = missedPhrases(t.results);
      if (missed.length) nodes.push(el("h3", { class: "report-title", text: "Most missed phrases" }), missedList(missed, 15, true));
    }
    printReport("Class report", "Week of " + weekLabel(teacherWeekStart(t)), nodes);
  }

  function renderStudentReport(t) {
    var student = knownStudents(t).filter(function (s) { return s.key === t.report; })[0];
    if (!student) return null;
    var data = studentData(t, student.key);
    var onFile = t.students.filter(function (s) { return studentKey(s.name) === student.key; })[0];
    var email = onFile && onFile.email;
    var pin = t.pinReset && t.pinReset.key === student.key ? t.pinReset : null;
    var history = (t.pinChanges || []).filter(function (c) { return studentKey(c.student) === student.key; });
    return el("div", { class: "card dash-card", id: "student-report" }, [
      el("div", { class: "week-head" }, [
        el("h2", { text: student.name + " · full report" }),
        el("div", { class: "week-nav" }, [
          onFile && onFile.hasPin && email ? el("button", { class: "btn", type: "button", disabled: !!(pin && pin.busy), text: pin && pin.busy === "email" ? "Sending…" : "Email temporary PIN", onclick: function () { emailTempPin(onFile); } }) : null,
          onFile && onFile.hasPin ? el("button", { class: "btn", type: "button", disabled: !!(pin && pin.busy), text: pin && pin.busy === "clear" ? "Clearing…" : "Clear PIN", onclick: function () { clearPin(onFile); } }) : null,
          pdfButton(function () { printReport("Progress report", student.name, reportNodes(data.results, data.practice)); }),
          el("button", { class: "btn", type: "button", text: "Close", onclick: function () { t.report = null; t.pinReset = null; render(); } })
        ])
      ]),
      email || (onFile && onFile.timeZone) ? el("p", { class: "hint" }, [
        onFile && onFile.timeZone ? el("span", { title: "Time zone " + onFile.timeZone }, [flagIcon(onFile.countryCode), onFile.country || onFile.timeZone]) : null,
        email && onFile && onFile.timeZone ? " · " : null,
        email ? el("a", { href: "mailto:" + email, text: email }) : null
      ]) : null,
      pin && pin.message ? el("p", { class: "notice" + (pin.error ? " error" : ""), role: "status", text: pin.message }) : null,
      // Until the student uses it. The PIN itself is only in their email (and the sheet).
      onFile && onFile.tempPinSent && !(pin && pin.message && !pin.error) ? el("p", { class: "notice", role: "status", text: "A temporary PIN was emailed to " + onFile.name + " and hasn't been used yet. It works until they sign in with it and choose their own PIN." }) : null,
      history.length ? el("details", { class: "pin-history" }, [
        el("summary", { text: "PIN history (" + history.length + ")" }),
        pinChangeList(history.slice().reverse(), false)
      ]) : null
    ].concat(reportNodes(data.results, data.practice)));
  }

  // Newest first. withNames: the class list (names shown); a student's own list leaves them out.
  function pinChangeList(changes, withNames) {
    return el("ul", { class: "recent pin-changes" }, changes.map(function (c) {
      return el("li", null, [
        withNames ? el("span", { class: "recent-name", text: c.student.trim() }) : null,
        el("span", { text: c.change }),
        el("span", { class: "muted", text: formatTime(c.at) })
      ]);
    }));
  }

  // Every PIN set, reset or changed, and every sign-in pause, newest first. Never the PINs.
  function renderPinChanges(t) {
    if (!t.pinChanges) return null;
    var all = t.pinChanges.slice().reverse();
    var shown = t.allPinChanges ? all : all.slice(0, 10);
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: "PIN changes" }),
      el("p", { class: "hint", text: all.length ? "PINs chosen, reset or changed, and sign-ins paused after wrong PINs. The PINs themselves are never shown." : "No PIN changes yet." }),
      all.length ? pinChangeList(shown, true) : null,
      all.length > 10 ? el("button", { class: "btn", type: "button", text: t.allPinChanges ? "Show the latest 10" : "Show all " + all.length, onclick: function () { t.allPinChanges = !t.allPinChanges; render(); } }) : null
    ]);
  }

  // A PIN action on a student's report; busy is "email" or "clear".
  function pinAction(onFile, busy, body, onOk, failText) {
    var t = state.teacher;
    var key = studentKey(onFile.name);
    t.pinReset = { key: key, busy: busy };
    render();
    function done(message, error) {
      t.pinReset = { key: key, message: message, error: error };
      render();
    }
    body.passcode = t.passcode;
    body.name = onFile.name;
    callBackend(body).then(function (res) {
      if (res && res.ok) {
        done(onOk(res));
        loadResults(); // brings in the PIN history line
      } else if (res && res.error === "mail-failed") {
        done("The email couldn't be sent, so the PIN hasn't changed. Try again later, or use Clear PIN.", true);
      } else if (res && res.error === "no-email") {
        done("There's no email saved for " + onFile.name + ". Use Clear PIN instead.", true);
      } else {
        done(backendMessage(res, failText + " Try again."), true);
      }
    }, function () {
      done(failText + " Check your connection and try again.", true);
    });
  }

  // A 3-digit temporary PIN, sent only to the student's own email.
  function emailTempPin(onFile) {
    if (!window.confirm("Send " + onFile.name + " a temporary PIN by email (" + onFile.email + ")? Their old PIN stops working; they sign in with the temporary PIN and then choose their own.")) return;
    pinAction(onFile, "email", { action: "emailTempPin", siteUrl: config.siteUrl || "" }, function (res) {
      onFile.tempPinSent = true;
      return "Temporary PIN sent to " + (res.sentTo || onFile.email) + ". " + onFile.name + " signs in with it and then chooses their own PIN.";
    }, "Couldn't send the temporary PIN.");
  }

  // For a student with no email: their name works without a PIN until they choose one.
  function clearPin(onFile) {
    if (!window.confirm("Are you sure you want to clear the PIN for " + onFile.name + "? Until they sign in and choose a new PIN, anyone who types their name can sign in as them.")) return;
    pinAction(onFile, "clear", { action: "resetPin" }, function () {
      onFile.hasPin = false;
      onFile.tempPinSent = false;
      return "PIN cleared. Ask " + onFile.name + " to sign in soon with just their name and type a new PIN.";
    }, "Couldn't clear the PIN.");
  }

  // Which phrases the class gets wrong most: what to go over again.
  function renderMissedCard(t) {
    var missed = missedPhrases(t.results);
    if (!missed.length) return null;
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: "Most missed phrases" }),
      el("p", { class: "hint", text: "The phrases most students got wrong in quizzes: good ones to go over in class." }),
      missedList(missed, 10, true)
    ]);
  }

  // Students down the side, lessons across the top; each cell is the best score.
  function renderScoreGrid(t) {
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: "Best score per lesson" }),
      el("p", { class: "hint", text: "Tap a score to see each try and the phrases missed." }),
      scoreGrid(t, true)
    ]);
  }

  // linked: a score opens its tries (on screen); the PDF has plain scores.
  function scoreGrid(t, linked) {
    var students = {};
    var lessonIds = releasedLessons().reverse().map(function (l) { return l.id; });
    var lessonTitles = {};
    t.results.forEach(function (r) {
      var key = studentKey(r.student);
      if (!students[key]) students[key] = { name: r.student.trim(), byLesson: {} };
      var cell = students[key].byLesson[r.lessonId] || (students[key].byLesson[r.lessonId] = []);
      cell.push(r);
      if (lessonIds.indexOf(r.lessonId) === -1) lessonIds.push(r.lessonId);
      lessonTitles[r.lessonId] = r.lessonTitle;
    });
    var keys = Object.keys(students).sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });

    var head = el("tr", null, [el("th", { scope: "col", text: "Student" })].concat(lessonIds.map(function (id) {
      var lesson = findLesson(id);
      return el("th", { scope: "col" }, [
        el("span", { class: "col-title", text: lesson ? lessonName(lesson) : lessonTitles[id] || id })
      ]);
    })));

    var body = el("tbody", null, keys.map(function (key) {
      var s = students[key];
      return el("tr", null, [el("th", { scope: "row", text: s.name })].concat(lessonIds.map(function (id) {
        var attempts = s.byLesson[id];
        if (!attempts) return el("td", { class: "empty", text: "–" });
        var best = attempts.reduce(function (a, b) {
          return b.score / b.total > a.score / a.total ? b : a;
        });
        var selected = linked && t.selected && t.selected.student === key && t.selected.lessonId === id;
        var inside = [
          el("span", { class: "cell-score", text: best.score + "/" + best.total }),
          el("span", { class: "cell-tries", text: attempts.length === 1 ? "1 try" : attempts.length + " tries" })
        ];
        var look = "cell " + scoreClass(best.score, best.total) + (selected ? " selected" : "");
        return el("td", null, [linked ? el("button", {
          type: "button",
          class: look,
          "aria-label": s.name + ": best " + best.score + " of " + best.total + ", " + attempts.length + " tries. Show details",
          onclick: function () {
            t.selected = selected ? null : { student: key, lessonId: id };
            render();
          }
        }, inside) : el("span", { class: look }, inside)]);
      })));
    }));

    return el("div", { class: "grid-scroll" }, [el("table", { class: "score-grid" }, [el("thead", null, [head]), body])]);
  }

  function renderAttempts(t) {
    var sel = t.selected;
    var attempts = t.results.filter(function (r) {
      return studentKey(r.student) === sel.student && r.lessonId === sel.lessonId;
    }).sort(function (a, b) { return a.finishedAt < b.finishedAt ? 1 : -1; });
    if (!attempts.length) return null;
    var lesson = findLesson(sel.lessonId);
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: attempts[attempts.length - 1].student.trim() + " · " + (lesson ? lessonName(lesson) : attempts[0].lessonTitle) }),
      el("ul", { class: "attempts" }, attempts.map(function (r) {
        return el("li", null, [
          el("div", { class: "attempt-head" }, [
            el("strong", { class: "score-pill " + scoreClass(r.score, r.total), text: r.score + " / " + r.total }),
            el("span", { class: "muted", text: (r.quiz ? quizName(lesson, r.quiz, true) + " · " : "") + formatTime(r.finishedAt) })
          ]),
          r.missed ? el("p", { class: "attempt-missed", text: "Missed: " + r.missed }) : el("p", { class: "attempt-missed", text: "No mistakes." })
        ]);
      }))
    ]);
  }

  /* ---------- Recent activity ---------- */

  var ACTIVITY_KINDS = [
    { kind: "all", label: "All" },
    { kind: "signin", label: "Sign-ins" },
    { kind: "quiz", label: "Quizzes" },
    { kind: "practice", label: "Word of the day" },
    { kind: "live", label: "Live class" },
    { kind: "suggestion", label: "Suggestions" }
  ];

  // What students did, newest first: sign-ins (the first one is the Joined
  // date on the Students sheet), quizzes, Words of the day, live class joins
  // and suggestions.
  function activityItems(t) {
    var items = [];
    function add(kind, at, student, tag, detail, result) {
      var date = new Date(at);
      var name = String(student || "").trim();
      if (isNaN(date) || !name) return;
      items.push({ kind: kind, at: date, student: name, tag: tag, detail: detail, result: result || null });
    }
    t.students.forEach(function (s) {
      add("signin", s.joinedAt, s.name, "New student", "First sign-in" + (s.invitedBy ? " · invited by " + s.invitedBy.trim() : ""));
    });
    (t.signIns || []).forEach(function (s) { add("signin", s.at, s.student, "Signed in", ""); });
    t.results.forEach(function (r) {
      var lesson = findLesson(r.lessonId);
      add("quiz", r.finishedAt, r.student, "Quiz", (lesson ? lessonName(lesson) : r.lessonTitle) + (r.quiz ? " · " + quizName(lesson, r.quiz, true).toLowerCase() : ""), r);
    });
    t.practice.forEach(function (p) { add("practice", p.at, p.student, "Word of the day", p.word); });
    // Each student once per class, when they first joined it (the rows come oldest first).
    var joined = {};
    var byEmail = studentEmails(t);
    (t.classes || []).forEach(function (c) {
      var name = byEmail[studentKey(c.student)] || c.student;
      var key = c.classId + "|" + studentKey(name);
      if (joined[key]) return;
      joined[key] = true;
      var lesson = findLesson(c.lessonId);
      add("live", c.at, name, "Live class", lesson ? lessonName(lesson) : c.lessonId);
    });
    (state.suggestions.items || []).forEach(function (s) {
      if (s.student === "Teacher") return; // the teacher's own notes
      var text = String(s.text || "").replace(/\s+/g, " ").trim();
      add("suggestion", s.at, s.student, s.onlyTeacher ? "Private suggestion" : "Suggestion", "“" + (text.length > 90 ? text.slice(0, 89).trim() + "…" : text) + "”");
    });
    return items.sort(function (a, b) { return b.at - a.at; });
  }

  // "Just now", "5 min ago", "Today, 14:05", "Yesterday, 09:12", or the date.
  function whenText(date) {
    var mins = Math.floor((Date.now() - date.getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return mins + " min ago";
    var time = date.toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit" });
    var today = new Date();
    if (dayKey(date) === dayKey(today)) return "Today, " + time;
    if (dayKey(date) === dayKey(addDays(today, -1))) return "Yesterday, " + time;
    return formatTime(date.toISOString());
  }

  // Each signed-in student's name by their email, for live class joins
  // saved with only an email.
  function studentEmails(t) {
    var names = {};
    t.students.forEach(function (s) { if (s.email) names[studentKey(s.email)] = String(s.name).trim(); });
    return names;
  }

  // Names with "test" in them are left out of the numbers.
  function isTestName(name) {
    return /test/i.test(name);
  }

  // Everyone who signed in, took a quiz, practised or joined a live class,
  // each once, without test names: { key: name }.
  function countedStudents(t) {
    var byEmail = studentEmails(t);
    var names = {};
    function add(name) {
      name = byEmail[studentKey(name)] || String(name || "").trim();
      var key = studentKey(name);
      if (key && !isTestName(name) && !names[key]) names[key] = name;
    }
    knownStudents(t).forEach(function (s) { add(s.name); });
    (t.classNames || (t.classes || []).map(function (c) { return c.student; })).forEach(add);
    return names;
  }

  // Each signed-in student's country, by name key: { country, code }. The
  // code, for the flag, needs the latest Google script.
  function studentPlaces(t) {
    var places = {};
    t.students.forEach(function (s) {
      if (s.country) places[studentKey(s.name)] = { country: s.country, code: s.countryCode || "" };
    });
    return places;
  }

  // A country's flag from its two-letter code, "IL" → 🇮🇱. Windows has no flag
  // emoji, so styles.css draws them with the Twemoji Country Flags font.
  function flagIcon(code) {
    if (!/^[A-Z]{2}$/.test(code || "")) return null;
    var flag = String.fromCodePoint(0x1F1E6 + code.charCodeAt(0) - 65, 0x1F1E6 + code.charCodeAt(1) - 65);
    return el("span", { class: "flag", "aria-hidden": "true", text: flag });
  }

  // The flag and the country, or nothing when the country isn't known.
  function countryLabel(place) {
    return place ? el("span", { class: "activity-country" }, [flagIcon(place.code), place.country]) : null;
  }

  // The four numbers, each with the names behind it, without test names.
  function activityNumbers(t, items) {
    var now = new Date();
    var today = dayKey(now);
    var weekAgo = now.getTime() - 7 * 86400000;
    var activeToday = {};
    var activeWeek = {};
    items.forEach(function (a) {
      if (isTestName(a.student)) return;
      var key = studentKey(a.student);
      if (a.at.getTime() >= weekAgo && !activeWeek[key]) activeWeek[key] = a.student;
      if (dayKey(a.at) === today && !activeToday[key]) activeToday[key] = a.student;
    });
    var joined = {};
    t.students.forEach(function (s) {
      var name = String(s.name).trim();
      if (!isTestName(name) && new Date(s.joinedAt).getTime() >= weekAgo) joined[studentKey(name)] = name;
    });
    return [
      { id: "total", names: countedStudents(t), one: "student in total", many: "students in total" },
      { id: "today", names: activeToday, one: "active today", many: "active today" },
      { id: "week", names: activeWeek, one: "active in the last 7 days", many: "active in the last 7 days" },
      { id: "new", names: joined, one: "new student in the last 7 days", many: "new students in the last 7 days" }
    ];
  }

  // The numbers as buttons; the one tapped lists its names underneath.
  function activityStats(t, items, places) {
    var numbers = activityNumbers(t, items);
    var open = numbers.filter(function (n) { return n.id === t.activityOpen; })[0];
    var nodes = [el("div", { class: "stats" }, numbers.map(function (n) {
      var count = Object.keys(n.names).length;
      var on = n === open;
      return el("button", {
        type: "button",
        class: "stat stat-button" + (on ? " active" : ""),
        "aria-expanded": on ? "true" : "false",
        "aria-controls": on ? "activity-names" : null,
        onclick: function () { t.activityOpen = on ? null : n.id; render(); }
      }, [
        el("span", { class: "stat-value", text: String(count) }),
        el("span", { class: "stat-label", text: count === 1 ? n.one : n.many })
      ]);
    }))];
    if (open) {
      var keys = Object.keys(open.names).sort(function (a, b) { return open.names[a].localeCompare(open.names[b]); });
      nodes.push(el("div", { class: "activity-names", id: "activity-names" }, [
        el("div", { class: "activity-names-head" }, [
          el("strong", { text: keys.length + " " + (keys.length === 1 ? open.one : open.many) }),
          el("button", { class: "btn", type: "button", text: "Close", onclick: function () { t.activityOpen = null; render(); } })
        ]),
        keys.length ? el("ul", { class: "name-list" }, keys.map(function (key) {
          return el("li", null, [el("span", { text: open.names[key] }), countryLabel(places[key])]);
        })) : el("p", { class: "hint", text: "No one yet." })
      ]));
    }
    return nodes;
  }

  function activityLine(a, places) {
    var iso = a.at.toISOString();
    return el("li", null, [
      el("span", { class: "recent-name" }, [
        a.student,
        countryLabel(places[studentKey(a.student)]),
        el("span", { class: "activity-tag" + (a.tag === "New student" ? " new" : ""), text: a.tag })
      ]),
      el("span", { class: "muted" }, [
        a.detail ? a.detail + " · " : null,
        el("time", { datetime: iso, title: formatTime(iso), text: whenText(a.at) })
      ]),
      a.result ? el("strong", { class: "score-pill " + scoreClass(a.result.score, a.result.total), text: a.result.score + " / " + a.result.total }) : null
    ]);
  }

  /* ---------- Invites ---------- */

  // Who brought whom with their Share link, for rewarding students who invite
  // friends. A friend is active once they've taken a quiz, practised the Word
  // of the day or joined a live class; test names are listed but not counted.
  function renderInvitesCard(t) {
    var head = [
      el("h2", { text: "Invites" }),
      el("p", { class: "hint", text: "Friends who signed up for the first time with a student's own link from the Share page. Active: took a quiz, practised the Word of the day or joined a live class. Names with “test” in them aren't counted." })
    ];
    // A Google script from before invites sends no invitedBy at all.
    if (t.students.length && !t.students.some(function (s) { return "invitedBy" in s; })) {
      return el("div", { class: "card dash-card" }, head.concat([el("p", { class: "notice", text: "To record invites, paste the new results-sheet/Code.gs into your Google script and deploy a new version (Deploy → Manage deployments → Edit → Version: New version)." })]));
    }
    var byEmail = studentEmails(t);
    var did = {};
    t.results.forEach(function (r) { did[studentKey(r.student)] = true; });
    t.practice.forEach(function (p) { did[studentKey(p.student)] = true; });
    (t.classNames || (t.classes || []).map(function (c) { return c.student; })).forEach(function (name) {
      did[studentKey(byEmail[studentKey(name)] || name)] = true;
    });
    var groups = {};
    t.students.forEach(function (s) {
      var inviter = String(s.invitedBy || "").trim();
      if (!inviter) return;
      var key = studentKey(inviter);
      var g = groups[key] || (groups[key] = { key: key, name: inviter, friends: [], joined: 0, active: 0 });
      var name = String(s.name).trim();
      var friend = { name: name, active: !!did[studentKey(name)], test: isTestName(name) };
      g.friends.push(friend);
      if (!friend.test) {
        g.joined += 1;
        if (friend.active) g.active += 1;
      }
    });
    var list = Object.keys(groups).map(function (key) { return groups[key]; }).sort(function (a, b) {
      return b.active - a.active || b.joined - a.joined || a.name.localeCompare(b.name);
    });
    if (!list.length) {
      return el("div", { class: "card dash-card" }, head.concat([el("p", { class: "notice", text: "No one has signed up with a classmate's link yet. Each student finds their own link on the Share page." })]));
    }
    var places = studentPlaces(t);
    return el("div", { class: "card dash-card" }, head.concat([
      el("ul", { class: "invite-list" }, list.map(function (g) {
        return el("li", null, [
          el("div", { class: "invite-head" }, [
            el("strong", { text: g.name }),
            countryLabel(places[g.key]),
            el("span", { class: "muted invite-count", text: g.joined + (g.joined === 1 ? " friend joined" : " friends joined") + " · " + g.active + " active" })
          ]),
          el("ul", { class: "invite-friends" }, g.friends.map(function (f) {
            return el("li", null, [
              f.name,
              el("span", {
                class: "activity-tag" + (f.active && !f.test ? " new" : ""),
                text: f.test ? "Test name, not counted" : f.active ? "Active" : "Not active yet"
              })
            ]);
          }))
        ]);
      }))
    ]));
  }

  // The class's numbers, then everything students did, newest first, with a
  // filter by kind and "Show more".
  function renderActivityCard(t) {
    var all = activityItems(t);
    var kind = t.activityKind;
    var items = kind === "all" ? all : all.filter(function (a) { return a.kind === kind; });
    var shown = items.slice(0, t.activityShown);
    var oldScript = t.signIns === null && (kind === "all" || kind === "signin" || kind === "live");
    var places = studentPlaces(t);
    return el("div", { class: "card dash-card" }, [
      el("h2", { text: "Recent activity" }),
      el("p", { class: "hint", text: "Students: everyone who has signed in, taken a quiz, practised or joined a live class; the numbers leave out names with “test” in them. Active: did any of those, or posted a suggestion. Tap a number to see the names. The list is newest first. Students stay signed in on their devices, so a sign-in shows only on a new device or after signing out." })
    ].concat(activityStats(t, all, places), [
      el("div", { class: "subtabs activity-filters", role: "group", "aria-label": "Show" }, ACTIVITY_KINDS.map(function (k) {
        var on = k.kind === kind;
        return el("button", {
          type: "button",
          class: "subtab activity-filter" + (on ? " active" : ""),
          "aria-pressed": on ? "true" : "false",
          text: k.label,
          onclick: function () { t.activityKind = k.kind; t.activityShown = ACTIVITY_PAGE; render(); }
        });
      })),
      oldScript ? el("p", { class: "notice", text: "Sign-ins after the first one, and live class joins, show here once you paste the new results-sheet/Code.gs into your Google script and deploy a new version (Deploy → Manage deployments → Edit → Version: New version)." }) : null,
      shown.length ? el("ul", { class: "recent activity-list" }, shown.map(function (a) { return activityLine(a, places); }))
        : el("p", { class: "notice", text: "Nothing here yet." }),
      items.length > shown.length ? el("button", {
        class: "btn",
        type: "button",
        text: "Show more",
        onclick: function () { t.activityShown += ACTIVITY_PAGE; render(); }
      }) : null
    ]));
  }

  /* ---------- New versions ---------- */

  // A page left open (a phone keeps its tabs for days) checks version.js each
  // time it comes back on screen, and reloads itself when there is a new one.
  var checkingVersion = false;

  function checkForNewVersion() {
    if (checkingVersion || !window.fetch || !/^https?:$/.test(location.protocol)) return; // not from file://
    checkingVersion = true;
    fetch("version.js?t=" + Date.now(), { cache: "no-store" })
      .then(function (response) { return response.ok ? response.text() : ""; })
      .then(function (text) {
        var match = /\.version\s*=\s*"([^"]+)"/.exec(text);
        var latest = match && match[1];
        if (!latest || latest === HC.version || busyOnPage()) return;
        // Once per version, so a server still handing out the old files can't keep reloading the page.
        if (readSession("hebrewClass.reloadedFor") === latest) return;
        writeSession("hebrewClass.reloadedFor", latest);
        return refreshFiles().then(function () { location.reload(); });
      })
      .catch(function () { /* offline: it tries again next time */ })
      .then(function () { checkingVersion = false; });
  }

  // In the middle of a quiz, or with something typed and not sent, it waits
  // for the next time instead of losing it.
  function busyOnPage() {
    if (state.quiz && !state.quiz.done) return true;
    if (gameOn() && game.remote.phase !== "final") return true;
    return Array.prototype.some.call(document.querySelectorAll("#app input, #app textarea"), function (field) {
      return field.type !== "checkbox" && field.type !== "radio" && field.value !== field.defaultValue;
    });
  }

  // Downloads the page's files again first, or the reload could take the old
  // ones from the browser's cache (GitHub Pages lets it keep them 10 minutes).
  function refreshFiles() {
    var urls = [location.href.split("#")[0]];
    document.querySelectorAll("script[src], link[rel=stylesheet][href]").forEach(function (node) {
      var url = node.src || node.href;
      if (url.indexOf(location.origin + "/") === 0) urls.push(url);
    });
    return Promise.all(urls.map(function (url) {
      return fetch(url, { cache: "reload" }).then(function (response) { return response.text(); }).catch(function () {});
    }));
  }

  function readSession(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
  }

  function writeSession(key, value) {
    try { sessionStorage.setItem(key, value); } catch (e) { /* ignore */ }
  }

  /* ---------- Start ---------- */

  // The Teacher page also reloads the suggestions, for Recent activity.
  setInterval(function () {
    if (onTeacherPage() && !document.hidden) { loadResults(); loadSuggestions(); }
  }, REFRESH_MS);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    keepTick(); // a phone may have held its timers back
    checkForNewVersion();
    sendPlace(); // only when the time zone has changed
    if (onTeacherPage()) { loadResults(); loadSuggestions(); }
    // A page in the background checks the class only every 15 seconds: catch up now, and start a
    // game question's time for this student if it's already open.
    if (onLivePage()) {
      startLivePolling();
      gameTick();
    }
  });
  // Back on the page from the browser's back and forward cache.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) checkForNewVersion();
  });

  window.addEventListener("hashchange", onRouteChange);
  window.addEventListener("resize", scalePage);
  // A lesson list closes with a click elsewhere or Escape.
  document.addEventListener("click", function (e) {
    if (!(e.target.closest && e.target.closest(".subtab-picker, .lesson-menu"))) closeLessonMenus();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var opener = closeLessonMenus();
      if (opener) { opener.focus(); return; }
    }
    if (document.querySelector(".lesson-menu:not([hidden])")) return; // arrows don't turn cards behind an open list
    if (keep.box && keep.box.open) return; // or behind Still teaching?
    if (state.route.view !== "lesson" || (state.route.tab !== "cards" && state.route.tab !== "live")) return;
    if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var move = state.route.tab === "live" ? moveLive : moveCard;
    if (e.key === "ArrowRight") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
  });
  window.addEventListener("beforeprint", fitSheet);

  // Opened from the icon on a phone's home screen (not reloaded there): an
  // iPhone may start on whichever page the icon was added from.
  function openedFromHomeScreen() {
    if (!runningAsApp()) return false;
    var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    return !nav || nav.type === "navigate";
  }

  document.addEventListener("DOMContentLoaded", function () {
    // The icon opens on the Lessons page, as the teacher asked.
    if (openedFromHomeScreen() && location.hash && location.hash !== "#/") {
      try { history.replaceState(null, "", location.pathname + location.search + "#/"); } catch (e) { /* ignore */ }
    }
    keepInvite();
    loadLessons(function () {
      lessons.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      state.route = parseHash();
      rememberLesson();
      countVisitDay();
      loadForRoute();
      render();
      startLivePolling();
      sendPlace();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSheet);
    });
  });
})();

(() => {
  "use strict";

  const VERSION = "1.0.0";
  const STEPS = ["승부 예측", "리그", "랭챌", "홈런레이스", "스페셜매치"];
  const PREVIEWS = ["loading", "empty", "error", "offline", "stale", "running", "problem", "done"];
  const preview = PREVIEWS.includes(new URLSearchParams(location.search).get("state"));
  const appData = window.RunningData;
  const main = document.querySelector("#main");
  const tabs = document.querySelector("#tabs");
  const settingsLink = document.querySelector("#settings-link");
  const live = document.querySelector("#announcement");
  const pull = document.querySelector("#pull");
  const defaults = { introduced: false, theme: "system", size: "normal", interval: 0 };
  const prefs = { ...defaults, ...local("settings", {}) };
  const media = matchMedia("(prefers-color-scheme: dark)");
  const dateFormat = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  let personal = local("personal", []);
  let eventChecks = local("events", {});
  let data = null;
  let phase = "idle";
  let pending = false;
  let timer;
  let introReturn = "#/today";
  let introSeen = prefs.introduced || preview || appData.hasKey();

  function local(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`cpbv.${key}`)) ?? fallback; }
    catch { return fallback; }
  }

  function save(key, value) {
    try {
      localStorage.setItem(`cpbv.${key}`, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function applyPrefs() {
    const dark = prefs.theme === "dark" || (prefs.theme === "system" && media.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.size = prefs.size;
    document.querySelector('meta[name="theme-color"]').content = dark ? "#0b0b0b" : "#ffffff";
  }

  function el(tag, attrs = {}, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value !== null && value !== undefined) element.setAttribute(key, String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child instanceof Node) element.append(child);
      else if (child !== null && child !== undefined) element.append(document.createTextNode(String(child)));
    }
    return element;
  }

  function action(label, handler, attrs = {}) {
    const button = el("button", { type: "button", ...attrs }, label);
    button.addEventListener("click", handler);
    return button;
  }

  function route() {
    return location.hash || "#/today";
  }

  function heading(title, refresh = false) {
    const button = refresh ? action(pending ? "새로고침 중" : "새로고침", () => refreshData(), {
      id: "refresh",
      "aria-disabled": pending ? "true" : null,
    }) : null;
    return el("div", { class: "page-heading" }, el("h1", { tabindex: "-1" }, title), button);
  }

  function section(title, ...children) {
    return el("section", { class: "section" }, el("h2", {}, title), children);
  }

  function empty(message) {
    return el("p", { class: "muted empty" }, message);
  }

  function layout(...columns) {
    return el("div", { class: "columns" }, columns.map((column) => el("div", { class: "column" }, column)));
  }

  function notice(title, description, extra, danger = false) {
    return el("div", { class: `notice${danger ? " danger" : ""}` },
      el("strong", {}, title), description ? el("p", {}, description) : null, extra);
  }

  function intro() {
    const continueButton = action(introSeen && appData.hasKey() ? "돌아가기" : "시작", () => {
      introSeen = true;
      prefs.introduced = true;
      if (!save("settings", prefs)) live.textContent = "이 기기에 소개 확인 여부를 저장할 수 없습니다.";
      if (route() === "#/intro") location.replace(introReturn);
      else render(true);
    }, { class: "primary" });
    return el("div", { class: "intro" },
      heading("CPBV Running"),
      el("p", { class: "intro-lead" }, "매일 아침 자동으로 진행되는 숙제의 결과를 확인할 수 있습니다."),
      el("p", {}, "계정별 진행 상황과 직접 해야 할 일을 확인하세요."),
      continueButton,
      section("홈 화면에 추가",
        el("dl", { class: "instructions" },
          el("div", {}, el("dt", {}, "아이폰 Safari"), el("dd", {}, "공유 버튼을 누른 뒤 ‘홈 화면에 추가’를 선택하세요.")),
          el("div", {}, el("dt", {}, "안드로이드 Chrome"), el("dd", {}, "메뉴를 열고 ‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택하세요.")))));
  }

  function passwordScreen() {
    const input = el("input", {
      id: "password", name: "password", type: "password", required: "", autocomplete: "current-password",
      "aria-describedby": "password-message",
    });
    const visibility = action("보기", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      visibility.textContent = show ? "숨기기" : "보기";
    }, { "aria-controls": "password" });
    const message = el("p", { class: "danger form-message", id: "password-message", role: "alert" });
    const submit = el("button", { type: "submit", class: "primary" }, "열기");
    const form = el("form", { class: "unlock-form" },
      el("label", { for: "password" }, "비밀번호"),
      el("div", { class: "input-row" }, input, visibility), message, submit);

    input.addEventListener("input", () => {
      message.textContent = "";
      input.removeAttribute("aria-invalid");
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      message.textContent = "";
      submit.disabled = true;
      input.readOnly = true;
      submit.textContent = "여는 중";
      try {
        data = await appData.unlock(input.value);
        phase = "ready";
        resetTimer();
        render(true);
      } catch (error) {
        if (error.name === "WrongPassword") {
          message.textContent = "비밀번호가 맞지 않습니다.";
          input.setAttribute("aria-invalid", "true");
        } else if (error.name === "Offline") {
          message.textContent = "인터넷에 연결되지 않았습니다. 연결을 확인한 뒤 다시 시도하세요.";
        } else {
          message.textContent = "자료를 불러오지 못했습니다. 다시 시도하세요.";
        }
        input.focus();
      } finally {
        input.readOnly = false;
        submit.disabled = false;
        submit.textContent = "열기";
      }
    });
    return el("div", { class: "intro" }, heading("비밀번호 입력"), form);
  }

  function timestamp(text) {
    const match = /^(\d{2})월 (\d{2})일 (\d{2}):(\d{2})$/.exec(text ?? "");
    if (!match) return NaN;
    const [month, day, hour, minute] = match.slice(1).map(Number);
    if (hour > 23 || minute > 59) return NaN;
    const now = Date.now();
    const year = new Date(now + 9 * 3_600_000).getUTCFullYear();
    const candidates = [year - 1, year, year + 1].map((candidate) => {
      const date = new Date(Date.UTC(candidate, month - 1, day, hour, minute));
      return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() - 9 * 3_600_000 : NaN;
    }).filter(Number.isFinite);
    return candidates.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
  }

  function indicators() {
    const updated = data?.status?.updated;
    const notes = [];
    if (phase === "offline") {
      notes.push(notice("오프라인", data
        ? `마지막 자료를 표시합니다. 갱신 시각 ${updated || "없음"}`
        : "이 기기에 표시할 자료가 없습니다.",
      action("다시 시도", () => refreshData(), { id: "retry" })));
    }
    if (phase === "error") {
      notes.push(notice("자료를 불러오지 못했습니다.", null,
        action("다시 시도", () => refreshData(), { id: "retry" }), true));
    }
    if (Date.now() - timestamp(updated) > 2 * 3_600_000) {
      notes.push(notice("자료가 2시간 넘게 지났습니다.", `갱신 시각 ${updated}`));
    }
    return notes;
  }

  function skeleton() {
    return el("div", { class: "skeleton", role: "status" },
      el("span", { class: "sr-only" }, "자료를 불러오는 중입니다."),
      el("span", { "aria-hidden": "true" }), el("span", { "aria-hidden": "true" }),
      el("span", { "aria-hidden": "true" }), el("span", { "aria-hidden": "true" }));
  }

  function accountList(accounts) {
    if (!accounts.length) return empty("표시할 계정이 없습니다.");
    return el("ul", { class: "rows" }, accounts.map((account, index) => {
      const completed = STEPS.filter((step) => account.done.includes(step)).length;
      return el("li", {}, el("a", { class: "row-link", href: `#/account/${index + 1}` },
        el("span", {}, account.name),
        el("span", { class: "row-value" }, completed === STEPS.length ? "끝남" : `${completed}/${STEPS.length} 완료`)));
    }));
  }

  function conclusion(status) {
    if (status.schedule.some((job) => job.bad)) return "문제 있음";
    if (status.now || status.running) return "도는 중";
    if (status.accounts.length && status.accounts.every((account) => STEPS.every((step) => account.done.includes(step)))) {
      return "모두 끝남";
    }
    return "시작 전";
  }

  function remainingEvents() {
    return [...(data?.todos ?? [])].sort((a, b) => (Date.parse(a.due) || Infinity) - (Date.parse(b.due) || Infinity));
  }

  function eventDone(todo) {
    return Object.hasOwn(eventChecks, todo.id) ? eventChecks[todo.id] : todo.done;
  }

  const late = (todo) => Date.parse(todo.due) < Date.now();      // 마감이 지난 것

  function dueText(value) {
    const date = new Date(value);
    return value && Number.isFinite(date.getTime()) ? `${dateFormat.format(date)} 마감` : "마감 시각 없음";
  }

  function today() {
    const { status } = data;
    if (!status.accounts.length && !status.now && !status.schedule.length && !status.note && !status.running && !data.todos.length) {
      return empty("오늘 표시할 자료가 없습니다.");
    }
    const result = conclusion(status);
    const upcoming = remainingEvents().filter((todo) => !eventDone(todo) && !late(todo)).slice(0, 3);
    return layout([
      el("section", { class: "summary" },
        el("h2", { class: `conclusion${result === "문제 있음" ? " danger" : ""}` }, result),
        status.now
          ? el("p", { class: "current-run" }, status.now.account, " · ", status.now.step)
          : status.running ? el("p", { class: "current-run" }, status.running) : null,
        status.updated ? el("p", { class: "muted" }, "갱신 시각 ", status.updated) : null),
      status.note ? section("확인할 것", el("p", { class: "check-note" }, status.note)) : null,
      upcoming.length ? section("마감이 가까운 할 일",
        el("ul", { class: "rows" }, upcoming.map((todo) => el("li", {}, el("a", { class: "row-link", href: "#/todos" },
          el("span", {}, todo.title), el("span", { class: "row-value" }, dueText(todo.due))))))) :
        section("마감이 가까운 할 일", empty("남은 참여 할 일이 없습니다.")),
    ], section("계정별 진행", accountList(status.accounts)));
  }

  function detail(index) {
    const account = data.status.accounts[index];
    if (!account) return null;
    const statusRow = (label, value) => el("li", { class: "status-row" },
      el("span", {}, label), el("span", { class: "row-value" }, value));
    const claims = data.status.claims.map((claim) => {
      const state = !claim.auto ? "자동 아님" : claim.got.includes(account.name) ? "끝남" :
        claim.missing.includes(account.name) ? "남음" : "기록 없음";
      return statusRow(claim.name, state);
    });
    return layout(section("숙제 단계", el("ul", { class: "rows" }, STEPS.map((step) => statusRow(step,
      account.done.includes(step) ? "끝남" : account.left.includes(step) ? "남음" : "기록 없음")))),
    section("보상 받기", claims.length ? el("ul", { class: "rows" }, claims) : empty("표시할 보상이 없습니다.")));
  }

  function changeTodos(key, value) {
    const saved = save(key, value);
    if (key === "personal") personal = value;
    else eventChecks = value;
    render();
    live.textContent = saved ? "" : "이 기기에 변경을 저장할 수 없습니다.";
  }

  function todoRow(todo, isPersonal) {
    const done = isPersonal ? todo.done : eventDone(todo);
    const id = `check-${isPersonal ? "personal" : "event"}-${encodeURIComponent(todo.id)}`;
    const checkbox = el("input", { type: "checkbox", id });
    checkbox.checked = done;
    checkbox.addEventListener("change", () => {
      if (isPersonal) changeTodos("personal", personal.map((item) => item.id === todo.id ? { ...item, done: checkbox.checked } : item));
      else changeTodos("events", { ...eventChecks, [todo.id]: checkbox.checked });
      const next = document.getElementById(id);
      const group = next?.closest("details");
      if (group && !group.open) group.querySelector("summary").focus();
      else next?.focus();
    });
    const remove = isPersonal ? action("삭제", () => {
      changeTodos("personal", personal.filter((item) => item.id !== todo.id));
      document.querySelector("#todo-title").focus();
    }, { "aria-label": `${todo.title} 삭제` }) : null;
    return el("li", { class: "todo-row" }, el("label", { class: "todo-label" }, checkbox,
      el("span", { class: "todo-text" }, el("span", { class: done ? "checked-text" : null }, todo.title),
        isPersonal ? null : el("span", { class: "muted" }, dueText(todo.due), !done && late(todo) ? " · 마감 지남" : ""),
        todo.note ? el("span", { class: "muted" }, todo.note) : null)), remove);
  }

  function todoList(items, isPersonal, id, placeholder) {
    const isDone = isPersonal ? (item) => item.done : eventDone;
    const open = items.filter((item) => !isDone(item));
    const done = items.filter(isDone);
    return [
      open.length ? el("ul", { class: "rows" }, open.map((item) => todoRow(item, isPersonal))) : empty(placeholder),
      done.length ? el("details", { id, class: "completed" },
        el("summary", {}, `끝낸 할 일 ${done.length}개`), el("ul", { class: "rows" }, done.map((item) => todoRow(item, isPersonal)))) : null,
    ];
  }

  function todos() {
    const title = el("input", { id: "todo-title", name: "title", required: "", maxlength: "100" });
    const form = el("form", { class: "add-todo" }, el("label", { for: "todo-title" }, "새 할 일"),
      el("div", { class: "input-row" }, title, el("button", { type: "submit", class: "primary" }, "추가")));
    title.addEventListener("input", () => title.setCustomValidity(""));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const trimmed = title.value.trim();
      if (!trimmed) {
        title.setCustomValidity("할 일을 입력하세요.");
        title.reportValidity();
        return;
      }
      const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      title.value = "";
      changeTodos("personal", [...personal, { id, title: trimmed, done: false }]);
      document.querySelector("#todo-title").focus();
    });
    return layout(
      section("참여 보상", ...todoList(remainingEvents(), false, "event-completed", "남은 참여 할 일이 없습니다.")),
      section("내가 적은 할 일", form, ...todoList(personal, true, "personal-completed", "남은 할 일이 없습니다.")));
  }

  function schedule() {
    const jobs = data.status.schedule;
    if (!jobs.length) return empty("표시할 시간표가 없습니다.");
    const entries = jobs.map((job) => {
      const fields = [
        ["언제", job.when], ["상태", job.bad ? `문제 · ${job.state}` : job.state],
        ["마지막", job.last], ["다음", job.next],
      ];
      const rows = fields.map(([label, value]) => el("div", {}, el("dt", {}, label),
        el("dd", { class: job.bad && label === "상태" ? "danger" : null }, value || "기록 없음")));
      return section(job.name, el("dl", { class: "job" }, rows));
    });
    return layout(entries.filter((_, index) => index % 2 === 0), entries.filter((_, index) => index % 2 === 1));
  }

  function setting(name, label, choices) {
    const select = el("select", { id: name });
    for (const [value, text] of choices) select.append(el("option", { value }, text));
    select.value = String(prefs[name]);
    select.addEventListener("change", () => {
      prefs[name] = name === "interval" ? Number(select.value) : select.value;
      live.textContent = save("settings", prefs) ? "" : "이 기기에 설정을 저장할 수 없습니다.";
      applyPrefs();
      if (name === "interval") resetTimer();
    });
    return el("div", { class: "setting-row" }, el("label", { for: name }, label), select);
  }

  function settings() {
    const lock = action("이 기기에서 잠그기", () => {
      if (!window.confirm("이 기기에 저장된 비밀번호와 자료를 지우고 잠그시겠습니까?")) return;
      appData.lock();
      requestNumber++;
      pending = false;
      phase = "idle";
      data = null;
      resetTimer();
      if (route() === "#/today") render(true);
      else location.replace("#/today");
    });
    const introduction = el("a", { href: "#/intro", class: "button-link" }, "지난 소개 다시 보기");
    introduction.addEventListener("click", () => { introReturn = "#/settings"; });
    return layout([
      section("화면",
        setting("theme", "화면 모드", [["system", "기기 설정"], ["light", "밝게"], ["dark", "어둡게"]]),
        setting("size", "글자 크기", [["normal", "보통"], ["large", "크게"], ["larger", "더 크게"]])),
      section("자료",
        setting("interval", "자동 새로고침", [[0, "끔"], [1, "1분"], [5, "5분"], [10, "10분"]]),
        el("dl", { class: "job" },
          el("div", {}, el("dt", {}, "마지막 갱신"), el("dd", {}, (data ?? appData.cached())?.status?.updated || "기록 없음")),
          el("div", {}, el("dt", {}, "앱 버전"), el("dd", {}, VERSION)))),
    ], section("이 기기", el("div", { class: "settings-actions" }, introduction, lock)));
  }

  function notFound() {
    return [heading("페이지를 찾을 수 없습니다"),
      el("a", { href: "#/today", class: "button-link primary" }, "오늘로 가기")];
  }

  function render(focusHeading = false) {
    const active = document.activeElement;
    const activeId = main.contains(active) ? active.id : "";
    const openDetails = [...main.querySelectorAll("details[open]")].map((item) => item.id);
    const draft = main.querySelector("#todo-title")?.value;
    const path = route();
    const showIntro = path === "#/intro" || !introSeen;
    const unlocked = appData.hasKey();
    const showShell = !showIntro && unlocked;
    tabs.hidden = !showShell;
    settingsLink.hidden = !showShell;
    const detailPath = /^#\/account\/([1-9]\d*)$/.exec(path);
    const tabPath = detailPath ? "#/accounts" : path;
    for (const link of [...tabs.querySelectorAll("a"), settingsLink]) {
      if (link.getAttribute("href") === tabPath) link.setAttribute("aria-current", detailPath ? "location" : "page");
      else link.removeAttribute("aria-current");
    }
    let content;
    if (showIntro) content = intro();
    else if (!unlocked) content = passwordScreen();
    else if (path === "#/settings") content = [heading("설정"), settings()];
    else {
      const index = detailPath ? Number(detailPath[1]) - 1 : -1;
      const labels = { "#/today": "오늘", "#/accounts": "계정", "#/todos": "할 일", "#/schedule": "시간표" };
      const title = detailPath ? data?.status.accounts[index]?.name ?? "계정 상세" : labels[path];
      if (!title || (detailPath && data && !data.status.accounts[index])) content = notFound();
      else {
        let body;
        if (path === "#/todos" && phase !== "loading") body = todos();
        else if (phase === "loading") body = skeleton();
        else if (data && path === "#/today") body = today();
        else if (data && path === "#/accounts") {
          body = el("div", { class: "account-index" }, section("계정 목록", accountList(data.status.accounts)));
        }
        else if (data && path === "#/schedule") body = schedule();
        else if (data && detailPath) body = detail(index);
        content = [detailPath ? el("a", { href: "#/accounts", class: "back-link" }, "계정 목록") : null,
          heading(title, true), indicators(), body];
      }
    }
    main.replaceChildren(...[content].flat(Infinity).filter(Boolean));
    for (const id of openDetails) {
      const previous = document.getElementById(id);
      if (previous) previous.open = true;
    }
    const newTitle = main.querySelector("#todo-title");
    if (newTitle && draft) newTitle.value = draft;
    if (focusHeading) main.querySelector("h1")?.focus();
    else if (activeId) (document.getElementById(activeId) ?? main.querySelector("h1"))?.focus({ preventScroll: true });
    document.title = showIntro ? "CPBV Running" : `${main.querySelector("h1")?.textContent ?? "오늘"} | CPBV Running`;
  }

  let requestNumber = 0;
  async function refreshData(initial = false) {
    if (pending || !appData.hasKey()) return;
    const request = ++requestNumber;
    pending = true;
    if (initial) phase = "loading";
    render();
    if (!initial) live.textContent = "자료를 새로고침합니다.";
    try {
      const result = await appData.load();
      if (request !== requestNumber) return;
      data = result;
      phase = "ready";
      live.textContent = "자료를 갱신했습니다.";
    } catch (error) {
      if (request !== requestNumber) return;
      phase = error.name === "Offline" ? "offline" : "error";
      data = phase === "offline" ? appData.cached() : null;
      live.textContent = phase === "offline" ? "인터넷에 연결되지 않았습니다." : "자료를 불러오지 못했습니다.";
    } finally {
      if (request === requestNumber) {
        pending = false;
        if (route() !== "#/intro") render();
      }
    }
  }

  function resetTimer() {
    clearInterval(timer);
    if (!appData.hasKey() || !prefs.interval) return;
    timer = setInterval(() => {
      if (document.visibilityState === "visible" && route() !== "#/intro") refreshData();
    }, prefs.interval * 60_000);
  }

  let touchStart = null;
  function clearPull() {
    touchStart = null;
    pull.hidden = true;
  }
  document.addEventListener("touchstart", (event) => {
    clearPull();
    if (event.touches.length === 1 && window.scrollY <= 0 && main.querySelector("#refresh") && !pending) {
      const { clientX, clientY } = event.touches[0];
      touchStart = { x: clientX, y: clientY, distance: 0 };
    }
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (!touchStart) return;
    if (event.touches.length !== 1 || window.scrollY > 0) return clearPull();
    const { clientX, clientY } = event.touches[0];
    const distance = clientY - touchStart.y;
    if (Math.abs(clientX - touchStart.x) > Math.abs(distance) || distance < -10) return clearPull();
    if (distance < 12 && pull.hidden) return;
    if (distance > 12 && event.cancelable) event.preventDefault();
    touchStart.distance = distance;
    pull.hidden = distance < 12;
    pull.textContent = distance >= 72 ? "놓으면 새로고침" : "당겨서 새로고침";
  }, { passive: false });
  document.addEventListener("touchend", () => {
    if (touchStart?.distance >= 72) refreshData();
    clearPull();
  }, { passive: true });
  document.addEventListener("touchcancel", clearPull, { passive: true });
  document.querySelector(".skip").addEventListener("click", (event) => {
    event.preventDefault();
    main.focus();
  });
  window.addEventListener("hashchange", () => render(true));
  window.addEventListener("online", () => {
    if (phase === "offline" && route() !== "#/intro") refreshData();
  });
  window.addEventListener("offline", () => {
    if (phase === "ready" && route() !== "#/intro") refreshData();
  });
  media.addEventListener("change", applyPrefs);
  applyPrefs();
  if (appData.hasKey()) refreshData(true);
  else render();
  resetTimer();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
})();

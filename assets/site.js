const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "yclid"];
const query = new URLSearchParams(location.search);

for (const link of document.querySelectorAll('a[href^="/"]')) {
  const destination = new URL(link.href);
  if (destination.origin !== location.origin) continue;
  for (const key of campaignKeys) {
    if (query.has(key)) destination.searchParams.set(key, query.get(key).slice(0, 300));
  }
  link.href = destination.pathname + destination.search + destination.hash;
}

const menu = document.querySelector(".menu-toggle");
const nav = document.querySelector("#site-nav");

menu.hidden = false;

function setMenu(open, returnFocus = false) {
  menu.setAttribute("aria-expanded", String(open));
  nav.classList.toggle("open", open);
  if (returnFocus) menu.focus();
}

menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") === "false"));
nav.addEventListener("click", (event) => {
  if (event.target.closest("a") && nav.classList.contains("open")) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") setMenu(false, true);
});

const reflectionMotion = matchMedia(
  "(min-width: 768px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
);
const taskGallery = document.querySelector(".task-exhibit");
if (taskGallery) {
  const previews = taskGallery.querySelectorAll(".sculpture");
  let selected = previews[0];
  selected.classList.add("is-current");
  document.querySelectorAll(".home-task-grid a").forEach((link, index) => {
    function showTask() {
      if (selected === previews[index]) return;
      selected.classList.remove("is-current");
      selected = previews[index];
      selected.classList.add("is-current");
    }
    // Tabbing can scroll another link under a stationary cursor.
    link.addEventListener("pointermove", showTask, { passive: true });
    link.addEventListener("focus", showTask);
  });
}

// Each group enters once. Content is visible by default, including direct
// links to a section, browsers without observers, and restored scroll positions.
function revealHomeSections() {
  if (!document.body.classList.contains("home-page") || !reflectionMotion.matches ||
      !("IntersectionObserver" in window) || !Element.prototype.animate) return;

  const groups = document.querySelectorAll(
    "main > section :is(.team-grid, .service-grid, .steps) > *, " +
    "#choose-task > *, #home-blog .section-heading, #team-heading, " +
    "#overview > *, .case-spotlight, " +
    "#how-we-work .section-heading, .product-showcase > *, .guide-promo, .home-page .callout"
  );

  const observer = new IntersectionObserver((entries) => {
    let delay = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const element = entry.target;
      observer.unobserve(element);
      if (element.matches(":focus-within") || element.closest("section:target")) continue;
      element.animate([
        { opacity: .08, translate: "0 18px" },
        { opacity: 1, translate: "0 0" },
      ], {
        id: "section-arrival",
        duration: 640, delay, easing: "cubic-bezier(.21,.74,.28,1)", fill: "backwards",
      });
      delay = Math.min(delay + 58, 174);
    }
  }, { rootMargin: "0px 0px 8px" });

  for (const element of groups) {
    if (element.getBoundingClientRect().top >= innerHeight) observer.observe(element);
  }
  document.addEventListener("focusin", (event) => {
    for (const animation of document.getAnimations()) {
      if (animation.id === "section-arrival" && animation.effect.target.contains(event.target)) {
        animation.finish();
      }
    }
  });
  reflectionMotion.addEventListener("change", () => {
    observer.disconnect();
    for (const animation of document.getAnimations()) {
      if (animation.id === "section-arrival") animation.cancel();
    }
  }, { once: true });
}

revealHomeSections();

const introAnimations = new Set(["stage-camera", "polish-assembled-bevel", "wordmark-shine", "reveal-stage-card"]);
const logoStage = document.querySelector(".stage-intro");

if (logoStage) {
  const mark = logoStage.querySelector(".metal-mark");
  const renderer = document.querySelector("#metal-renderer");
  function loadMetal() {
    if (!renderer || !reflectionMotion.matches || !window.WebGL2RenderingContext) return;
    reflectionMotion.removeEventListener("change", loadMetal);
    const script = document.createElement("script");
    script.src = renderer.href;
    document.head.append(script);
  }
  reflectionMotion.addEventListener("change", loadMetal);
  loadMetal();

  const replay = logoStage.querySelector(".stage-replay");
  const lockup = logoStage.querySelector(".stage-lockup");
  const isRunning = (animation) => animation.pending || animation.playState === "running";
  const finishNavigation = () => {
    for (const animation of logoStage.getAnimations({ subtree: true })) {
      if (["reveal-stage-card", "reveal-stage-offer"].includes(animation.animationName) && isRunning(animation)) {
        animation.finish();
      }
    }
  };
  // Keyboard users can tab directly to the links, even during the opening sequence.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && reflectionMotion.matches) finishNavigation();
  });
  function allowReplay() {
    replay.hidden = false;
    replay.removeAttribute("aria-disabled");
  }
  mark.addEventListener("animationend", (event) => {
    if (event.animationName === "polish-assembled-bevel") allowReplay();
  });
  // The CSS intro can finish before a deferred script arrives.
  if (reflectionMotion.matches && mark.getAnimations?.({ subtree: true }).some(animation =>
    animation.animationName === "polish-assembled-bevel" && animation.playState === "finished"
  )) allowReplay();
  replay.addEventListener("click", () => {
    if (!reflectionMotion.matches || replay.hasAttribute("aria-disabled")) return;
    replay.setAttribute("aria-disabled", "true");
    // Recreate the CSS timeline together, including the delayed seam and spark effects.
    lockup.classList.add("rewinding");
    void lockup.offsetWidth;
    lockup.classList.remove("rewinding");
  });
  reflectionMotion.addEventListener("change", () => {
    replay.hidden = true;
    replay.removeAttribute("aria-disabled");
  });
}


for (const surface of document.querySelectorAll(".metal-pointer-frame, .service-grid:not(.blog-grid) .service-card")) {
  const isMetalMark = surface.classList.contains("metal-pointer-frame");
  const stage = isMetalMark ? surface.closest(".stage-intro") : null;
  const mark = isMetalMark ? surface.querySelector(".metal-mark") : null;
  let pointer;
  let target;
  let position;
  let activeBlade;
  let blockingAnimations;
  let pendingFrame = 0;
  let lastFrameTime = 0;

  function drawReflection(time) {
    pendingFrame = 0;
    if (!pointer || !reflectionMotion.matches) return;

    const active = surface.classList.contains("has-live-reflection");
    if (stage && !active) {
      blockingAnimations ??= stage.getAnimations({ subtree: true }).filter((animation) =>
        introAnimations.has(animation.animationName),
      );
      if (blockingAnimations.some((animation) => animation.pending || animation.playState === "running")) return;
    }

    if (!target) {
      if (isMetalMark) {
        const blade = document.elementFromPoint(pointer.x, pointer.y)?.closest(".metal-piece");
        if (!blade || !surface.contains(blade)) {
          clearReflection();
          return;
        }
        lightBlade(blade);
      }
      const { left, top, width, height } = surface.getBoundingClientRect();
      if (!width || !height) return;
      target = {
        x: Math.max(0, Math.min(width, pointer.x - left)),
        y: Math.max(0, Math.min(height, pointer.y - top)),
        width,
        height,
      };
    }

    position ??= { x: target.x, y: target.y };
    const dx = target.x - position.x;
    const dy = target.y - position.y;
    const reached = Math.hypot(dx, dy) < .5;
    const elapsed = lastFrameTime ? Math.min(time - lastFrameTime, 35) : 16;
    const ease = reached ? 1 : 1 - Math.exp(-elapsed / 80);
    position.x += dx * ease;
    position.y += dy * ease;

    if (mark?.classList.contains("has-depth")) {
      surface.dispatchEvent(new CustomEvent("metal-light", {
        detail: [position.x / target.width, position.y / target.height],
      }));
    } else {
      surface.style.setProperty("--live-reflection-x", `${position.x.toFixed(2)}px`);
      surface.style.setProperty("--live-reflection-y", `${position.y.toFixed(2)}px`);
    }
    if (!isMetalMark) {
      const horizontal = Math.max(-1, Math.min(1, (2 * position.x) / target.width - 1));
      const vertical = Math.max(-1, Math.min(1, (2 * position.y) / target.height - 1));
      const pitch = (-vertical * 1.7).toFixed(2);
      const yaw = (horizontal * 2.2).toFixed(2);
      surface.style.setProperty("--service-card-tilt", `rotateX(${pitch}deg) rotateY(${yaw}deg)`);
    }

    if (!active) surface.classList.add("has-live-reflection");
    lastFrameTime = reached ? 0 : time;
    if (!reached) queueReflection();
  }

  function queueReflection() {
    if (!pendingFrame) pendingFrame = requestAnimationFrame(drawReflection);
  }

  function lightBlade(blade) {
    if (activeBlade === blade) return;
    activeBlade?.classList.remove("metal-reflection-active");
    activeBlade = blade;
    activeBlade?.classList.add("metal-reflection-active");
  }

  function clearReflection() {
    pointer = target = position = undefined;
    cancelAnimationFrame(pendingFrame);
    pendingFrame = lastFrameTime = 0;
    surface.classList.remove("has-live-reflection");
    if (isMetalMark) {
      lightBlade(undefined);
      surface.dispatchEvent(new CustomEvent("metal-light"));
    } else {
      surface.style.removeProperty("--service-card-tilt");
    }
  }

  surface.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || !reflectionMotion.matches) return;
    pointer = { x: event.clientX, y: event.clientY };
    target = undefined;
    queueReflection();
  }, { passive: true });
  surface.addEventListener("pointerleave", clearReflection);
  surface.addEventListener("pointercancel", clearReflection);
  reflectionMotion.addEventListener("change", () => {
    blockingAnimations = undefined;
    clearReflection();
  });
  stage?.addEventListener("animationstart", (event) => {
    if (event.animationName === "stage-camera") {
      blockingAnimations = undefined;
      clearReflection();
    }
  });
  stage?.addEventListener("animationend", (event) => {
    if (pointer && introAnimations.has(event.animationName)) queueReflection();
  });
}

const printGuide = document.querySelector("#print-guide");
if (printGuide) {
  printGuide.hidden = false;
  printGuide.addEventListener("click", () => window.print());
}

const phoneControls = [...document.querySelectorAll(".phone-controls button")];
for (const button of phoneControls) {
  button.addEventListener("click", () => {
    for (const control of phoneControls) {
      const active = button === control;
      control.setAttribute("aria-pressed", String(active));
      document.getElementById(control.getAttribute("aria-controls")).hidden = !active;
    }
  });
}

function enableGallery(container) {
  const track = container.querySelector(".app-gallery-track");
  const controls = container.querySelector(".app-gallery-controls");
  const count = container.querySelector(".app-gallery-count");
  const caption = container.querySelector(".app-gallery-caption");
  const currentSlide = () => Math.round(track.scrollLeft / track.clientWidth);
  const updateStatus = () => {
    const index = currentSlide();
    const slide = track.children[index];
    if (!slide) return;
    const label = `${index + 1} из ${track.children.length}`;
    if (count.textContent !== label) count.textContent = label;
    if (caption.textContent !== slide.dataset.caption) caption.textContent = slide.dataset.caption;
  };
  const showSlide = (index) => {
    track.scrollTo({ left: index * track.clientWidth });
    updateStatus();
  };
  const step = (direction) => {
    const total = track.children.length;
    showSlide((currentSlide() + direction + total) % total);
  };

  controls.hidden = false;
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-gallery-step]");
    if (button) step(Number(button.dataset.galleryStep));
  });
  track.addEventListener("scroll", updateStatus, { passive: true });
  return { track, showSlide, step };
}

for (const gallery of document.querySelectorAll(".app-gallery")) {
  const preview = enableGallery(gallery);
  const dialog = gallery.querySelector(".app-gallery-dialog");
  if (typeof dialog.showModal !== "function") continue;

  const large = enableGallery(dialog);
  preview.track.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!large.track.children.length) {
      for (const slide of preview.track.children) {
        const item = slide.cloneNode(false);
        item.append(slide.querySelector("img").cloneNode());
        large.track.append(item);
      }
    }
    dialog.showModal();
    large.showSlide([...preview.track.children].indexOf(link.parentElement));
  });
  function hitBackdrop(event) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right
      || event.clientY < top || event.clientY >= bottom;
  }

  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = hitBackdrop(event);
  });
  dialog.addEventListener("click", (event) => {
    if (pressedBackdrop && hitBackdrop(event)) dialog.close();
    pressedBackdrop = false;
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    large.step(event.key === "ArrowLeft" ? -1 : 1);
  });
}

const quiz = document.querySelector("#quiz");
if (quiz) {
  const fields = [...quiz.querySelectorAll("[data-step]")];
  const back = document.querySelector("#quiz-back");
  const next = document.querySelector("#quiz-next");
  const error = quiz.querySelector(".quiz-error");
  const result = document.querySelector("#quiz-result");
  const download = document.querySelector("#download-brief");
  const telegramBrief = document.querySelector("#send-telegram-brief");
  const edit = document.querySelector("#edit-brief");
  const preview = document.querySelector("#brief-preview");
  const endpoint = quiz.dataset.endpoint;
  const goalOptions = [...quiz.querySelectorAll('input[name="goal"]')];
  const goalSummary = document.querySelector("#quiz-goal-summary");
  const contextLabel = document.querySelector("#quiz-context");
  const contextQuestion = document.querySelector("#quiz-context-question");
  const contextInput = quiz.elements.namedItem("context");
  const contextAnswers = new Map();
  let contextGoal;

  const selectedGoal = goalOptions.find((input) => input.value === query.get("service"));
  if (selectedGoal) selectedGoal.checked = true;

  let step = 0;
  let brief = "";
  const localQuizEvents = new Set();

  function recordLocalQuizEvent(event) {
    if (!["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || localQuizEvents.has(event)) return;
    localQuizEvents.add(event);
    try {
      const key = "artgesheft-quiz-funnel";
      const counts = JSON.parse(localStorage.getItem(key)) ?? {};
      counts[event] = (counts[event] ?? 0) + 1;
      localStorage.setItem(key, JSON.stringify(counts));
    } catch {
      // The quiz also works when the browser blocks local storage.
    }
  }

  function showStep(index, focus = true) {
    step = index;
    fields.forEach((field, position) => {
      field.hidden = position !== step;
      field.disabled = position !== step;
    });
    const goal = goalOptions.find((input) => input.checked);
    goalSummary.hidden = step === 0 || !goal;
    goalSummary.querySelector("strong").textContent = goal?.closest("label").textContent.trim() ?? "";
    if (step === 1) {
      recordLocalQuizEvent("step_two");
      if (contextGoal) contextAnswers.set(contextGoal, contextInput.value);
      contextGoal = goal?.value;
      contextQuestion.textContent = goal?.dataset.question ?? "";
      contextInput.value = contextAnswers.get(contextGoal) ?? "";
      contextLabel.hidden = !contextGoal;
    }
    back.hidden = step === 0;
    back.textContent = step === 1 ? "Изменить направление" : "Назад";
    next.textContent = step === fields.length - 1 ? next.dataset.submit : "Далее";
    document.querySelector("#step-count").textContent = `Шаг ${step + 1} из ${fields.length}`;
    document.querySelector("#step-progress").value = step + 1;
    error.hidden = true;
    if (focus) fields[step].querySelector("legend").focus();
  }

  function answer(name) {
    const control = quiz.elements.namedItem(name);
    return typeof control?.value === "string" ? control.value.trim() : "";
  }

  function makePayload() {
    const goal = goalOptions.find((input) => input.checked);
    const context = answer("context");
    const problem = answer("problem");
    const source = Object.fromEntries(campaignKeys.filter((key) => query.has(key))
      .map((key) => [key, query.get(key).slice(0, 300)]));

    return {
      goal: goal.closest("label").innerText.trim(),
      business: answer("business"),
      problem: context ? `${problem}\n${goal.dataset.question} ${context}` : problem,
      tools: answer("tools"),
      website: answer("website"),
      name: answer("name"),
      contact: answer("contact"),
      consent: Boolean(quiz.elements.namedItem("consent")?.checked),
      source,
    };
  }

  function showResult(payload) {
    recordLocalQuizEvent("brief_ready");
    quiz.hidden = true;
    result.hidden = false;
    const heading = result.querySelector("h2");
    heading.textContent = endpoint ? "Заявка отправлена" : "Бриф готов";
    result.querySelector(".result-description").textContent = endpoint
      ? "Свяжемся с вами по указанному контакту, чтобы договориться о встрече."
      : "Скачайте ответы, чтобы взять их на первую встречу.";
    if (!endpoint) {
      brief = [
        telegramBrief ? "Заявка на диагностику бизнеса — Артгешефт" : "Бриф для диагностики бизнеса",
        payload.name && `Имя: ${payload.name}`,
        `Задача: ${payload.goal}`,
        `Бизнес: ${payload.business}`,
        `Что нужно решить: ${payload.problem}`,
        payload.tools && `CRM или каналы: ${payload.tools}`,
        payload.website && `Ссылка: ${payload.website}`,
      ].filter(Boolean).join("\n\n");
      preview.textContent = brief;
      preview.hidden = false;
      download.hidden = false;
      if (telegramBrief) {
        const destination = new URL(telegramBrief.href);
        destination.searchParams.set("text", brief);
        telegramBrief.href = destination;
        telegramBrief.hidden = false;
        heading.textContent = "Сообщение для Telegram готово";
        result.querySelector(".result-description").textContent =
          "Откройте чат с готовым сообщением и нажмите «Отправить» в Telegram.";
      }
      edit.hidden = false;
    }
    heading.focus();
  }

  telegramBrief?.addEventListener("click", () => recordLocalQuizEvent("telegram_open"));
  back.addEventListener("click", () => showStep(step - 1));
  edit.addEventListener("click", () => {
    result.hidden = true;
    quiz.hidden = false;
    showStep(step);
  });

  download.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([brief], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "artgesheft-brief.txt";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  quiz.addEventListener("input", () => { error.hidden = true; });

  quiz.addEventListener("submit", async (event) => {
    event.preventDefault();
    const emptyRequired = [...fields[step].querySelectorAll("input[required], textarea[required]")]
      .find((control) => !["radio", "checkbox"].includes(control.type) && !control.value.trim());
    if (emptyRequired) {
      error.textContent = "Заполните обязательное поле.";
      error.hidden = false;
      emptyRequired.focus();
      return;
    }

    if (step < fields.length - 1) {
      showStep(step + 1);
      return;
    }

    const payload = makePayload();
    if (!endpoint) {
      showResult(payload);
      return;
    }

    next.disabled = true;
    back.disabled = true;
    error.hidden = true;
    next.textContent = "Отправляем…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error("Lead rejected");
      showResult(payload);
    } catch {
      error.textContent = "Не удалось подтвердить отправку. Ответы сохранены в форме. Попробуйте ещё раз.";
      error.hidden = false;
    } finally {
      clearTimeout(timeout);
      next.disabled = false;
      back.disabled = false;
      next.textContent = next.dataset.submit;
    }
  });

  quiz.hidden = false;
  recordLocalQuizEvent("quiz_open");
  showStep(selectedGoal ? 1 : 0, false);

}

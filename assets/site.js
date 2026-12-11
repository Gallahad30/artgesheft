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
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") setMenu(false, true);
});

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

const quiz = document.querySelector("#quiz");
if (quiz) {
  const fields = [...quiz.querySelectorAll("[data-step]")];
  const back = document.querySelector("#quiz-back");
  const next = document.querySelector("#quiz-next");
  const error = quiz.querySelector(".quiz-error");
  const result = document.querySelector("#quiz-result");
  const download = document.querySelector("#download-brief");
  const edit = document.querySelector("#edit-brief");
  const preview = document.querySelector("#brief-preview");
  const endpoint = quiz.dataset.endpoint;
  const goalOptions = quiz.querySelectorAll('input[name="goal"]');
  const selectedGoal = [...goalOptions].find((input) => input.value === query.get("service"));
  if (selectedGoal) selectedGoal.checked = true;

  let step = 0;
  let brief = "";

  function showStep(index, focus = true) {
    step = index;
    fields.forEach((field, position) => {
      field.hidden = position !== step;
      field.disabled = position !== step;
    });
    back.hidden = step === 0;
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
    const goal = [...goalOptions].find((input) => input.checked);
    const source = Object.fromEntries(campaignKeys.filter((key) => query.has(key))
      .map((key) => [key, query.get(key).slice(0, 300)]));

    return {
      goal: goal.closest("label").innerText.trim(),
      business: answer("business"),
      problem: answer("problem"),
      tools: answer("tools"),
      website: answer("website"),
      name: answer("name"),
      contact: answer("contact"),
      consent: Boolean(quiz.elements.namedItem("consent")?.checked),
      source,
    };
  }

  function showResult(payload) {
    quiz.hidden = true;
    result.hidden = false;
    const heading = result.querySelector("h2");
    heading.textContent = endpoint ? "Заявка отправлена" : "Бриф готов";
    result.querySelector(".result-description").textContent = endpoint
      ? "Свяжемся с вами по указанному контакту, чтобы договориться о встрече."
      : "Скачайте ответы, чтобы взять их на первую встречу.";
    if (!endpoint) {
      brief = [
        "Бриф для диагностики бизнеса",
        `Задача: ${payload.goal}`,
        `Бизнес: ${payload.business}`,
        `Что нужно решить: ${payload.problem}`,
        payload.tools && `CRM или каналы: ${payload.tools}`,
        payload.website && `Ссылка: ${payload.website}`,
      ].filter(Boolean).join("\n\n");
      preview.textContent = brief;
      preview.hidden = false;
      download.hidden = false;
      edit.hidden = false;
    }
    heading.focus();
  }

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
  showStep(0, false);

}

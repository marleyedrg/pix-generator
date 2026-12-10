const form = document.getElementById("pix-form");

const STORAGE_KEY = "pix-generator-fields";
const RESULT_KEY = "pix-generator-result";
const RECENT_AMOUNTS_KEY = "pix-generator-recent-amounts";
const STATE_CACHE_KEY = "pix-generator-state";
const SAVED_FIELDS = ["key"];
const MAX_RECENT_AMOUNTS = 4;

let detectedState = "";
try {
  detectedState = sessionStorage.getItem(STATE_CACHE_KEY) || "";
} catch {
  /* ignore blocked storage */
}
let statePromise = null;

function detectCurrentState() {
  if (detectedState) {
    return Promise.resolve(detectedState);
  }

  if (statePromise) {
    return statePromise;
  }

  if (!("geolocation" in navigator) || !navigator.onLine) {
    return Promise.resolve("");
  }

  statePromise = new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { latitude, longitude } = position.coords;
          const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=pt`;
          const response = await fetch(url);
          if (!response.ok) {
            resolve("");
            return;
          }
          const data = await response.json();
          const state = data.city || data.locality || data.principalSubdivision || "";
          if (state) {
            detectedState = state;
            try {
              sessionStorage.setItem(STATE_CACHE_KEY, state);
            } catch {
              /* ignore blocked storage */
            }
          }
          resolve(detectedState);
        } catch {
          resolve("");
        }
      },
      () => resolve(""),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
    );
  });

  return statePromise;
}

detectCurrentState();

const recentAmountsSection = document.getElementById("recent-amounts");
const recentAmountsList = document.getElementById("recent-amounts-list");

function loadSavedFields() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");

    SAVED_FIELDS.forEach((name) => {
      if (saved[name]) {
        form[name].value = saved[name];
      }
    });
  } catch {
    /* ignore invalid stored data */
  }
}

function saveFields() {
  const data = {};

  SAVED_FIELDS.forEach((name) => {
    data[name] = form[name].value;
  });

  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

SAVED_FIELDS.forEach((name) => {
  form[name].addEventListener("input", saveFields);
});

loadSavedFields();

function getRecentAmounts() {
  try {
    const amounts = JSON.parse(localStorage.getItem(RECENT_AMOUNTS_KEY) || "[]");
    return Array.isArray(amounts) ? amounts : [];
  } catch {
    return [];
  }
}

function formatAmountDisplay(raw) {
  return formatAmount(raw).replace(".", ",");
}

function saveRecentAmount(raw) {
  const formatted = formatAmountDisplay(raw);
  const amounts = getRecentAmounts().filter((value) => value !== formatted);

  amounts.unshift(formatted);

  localStorage.setItem(
    RECENT_AMOUNTS_KEY,
    JSON.stringify(amounts.slice(0, MAX_RECENT_AMOUNTS))
  );

  renderRecentAmounts();
}

function renderRecentAmounts() {
  const amounts = getRecentAmounts().slice(0, MAX_RECENT_AMOUNTS);

  recentAmountsList.innerHTML = "";
  recentAmountsSection.hidden = amounts.length === 0;

  amounts.forEach((value) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-amounts__btn";
    button.textContent = `R$ ${value}`;
    button.addEventListener("click", () => {
      form.amount.value = value;
      form.amount.focus();
    });

    recentAmountsList.appendChild(button);
  });
}

renderRecentAmounts();

function clearErrors() {
  form.querySelectorAll(".field__error").forEach((el) => el.remove());
  form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
}

function showError(input, message) {
  input.classList.add("invalid");

  const error = document.createElement("span");
  error.className = "field__error";
  error.textContent = message;
  input.parentElement.appendChild(error);
}

function validateForm(data) {
  clearErrors();
  let valid = true;

  if (!data.key.trim()) {
    showError(document.getElementById("key"), "Informe a chave PIX");
    valid = false;
  }

  if (!data.amount.trim()) {
    showError(document.getElementById("amount"), "Informe o valor");
    valid = false;
  } else {
    try {
      formatAmount(data.amount);
    } catch {
      showError(document.getElementById("amount"), "Valor inválido");
      valid = false;
    }
  }

  if (data.reference.trim() && normalizeReference(data.reference) === null) {
    showError(
      document.getElementById("reference"),
      "Use apenas letras e números (máx. 25 caracteres)"
    );
    valid = false;
  }

  return valid;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const data = {
    key: form.key.value,
    amount: form.amount.value,
    description: form.description.value,
    reference: form.reference.value,
  };

  if (!validateForm(data)) {
    return;
  }

  const city =
    detectedState ||
    (await Promise.race([
      detectCurrentState(),
      new Promise((resolve) => setTimeout(() => resolve(""), 2500)),
    ]));

  try {
    const payload = buildPixPayload({ ...data, city });
    const amount = formatAmountDisplay(data.amount);
    const reference = normalizeReference(data.reference);

    saveFields();
    saveRecentAmount(data.amount);

    sessionStorage.setItem(
      RESULT_KEY,
      JSON.stringify({
        amount,
        payload,
        description: data.description.trim(),
        reference,
      })
    );

    const resultPagePath = window.location.pathname.includes("/frontend/")
      ? "./result.html"
      : "./frontend/result.html";

    window.location.href = resultPagePath;
  } catch (error) {
    if (error.message.includes("Referência")) {
      showError(document.getElementById("reference"), error.message);
      return;
    }

    showError(document.getElementById("amount"), error.message);
  }
});

form.addEventListener("reset", () => {
  setTimeout(() => {
    loadSavedFields();
    clearErrors();
  }, 0);
});

document.getElementById("amount").addEventListener("blur", (event) => {
  const raw = event.target.value.trim();

  if (!raw) {
    return;
  }

  try {
    event.target.value = formatAmountDisplay(raw);
  } catch {
    /* keep raw value for user correction */
  }
});

if ("serviceWorker" in navigator) {
  const serviceWorkerUrl = window.location.pathname.includes("/frontend/")
    ? "../../service-worker.js"
    : "./service-worker.js";

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(serviceWorkerUrl)
      .then(() => {
        console.log("Service Worker registrado com sucesso.");
      })
      .catch((error) => {
        console.warn("Falha ao registrar o Service Worker:", error);
      });
  });
}

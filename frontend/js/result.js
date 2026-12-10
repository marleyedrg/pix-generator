const RESULT_KEY = "pix-generator-result";

const amountValueEl = document.getElementById("payment-amount-value");
const qrContainer = document.getElementById("qr-container");
const descriptionRow = document.getElementById("description-row");
const descriptionEl = document.getElementById("payment-description");
const referenceEl = document.getElementById("payment-reference");
const copyBtn = document.getElementById("copy-btn");
const copyFeedback = document.getElementById("copy-feedback");

let payload = "";

const indexPagePath = window.location.pathname.includes("/frontend/")
  ? "../index.html"
  : "./index.html";

try {
  const result = JSON.parse(sessionStorage.getItem(RESULT_KEY) || "null");

  if (!result || !result.payload || !result.amount) {
    window.location.href = indexPagePath;
  } else {
    payload = result.payload;
    amountValueEl.textContent = result.amount;

    if (result.description) {
      const descriptionText = result.description.trim();

      if (descriptionText) {
        descriptionEl.textContent = descriptionText;
        descriptionRow.hidden = false;
      }
    }

    referenceEl.textContent = result.reference || "***";

    new QRCode(qrContainer, {
      text: payload,
      width: 240,
      height: 240,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H,
    });
  }
} catch {
  window.location.href = indexPagePath;
}

copyBtn.addEventListener("click", async () => {
  if (!payload) {
    return;
  }

  try {
    await navigator.clipboard.writeText(payload);
    copyFeedback.hidden = false;

    setTimeout(() => {
      copyFeedback.hidden = true;
    }, 2000);
  } catch {
    copyFeedback.hidden = false;
  }
});

if ("serviceWorker" in navigator) {
  const serviceWorkerUrl = window.location.pathname.includes("/frontend/")
    ? "../../service-worker.js"
    : "../service-worker.js";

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

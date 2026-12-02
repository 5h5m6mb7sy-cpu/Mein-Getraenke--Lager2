"use strict";

/* =========================================
   MEIN GETRÄNKE-LAGER 2.0
   Lokales Datenbank-Grundgerüst
   ========================================= */

const APP_NAME = "Mein Getränke-Lager";
const APP_VERSION = "2.0";

const DATABASE_NAME = "MeinGetraenkeLagerV2";
const DATABASE_VERSION = 1;

let database = null;

/* =========================================
   DATENBANK ÖFFNEN
   ========================================= */

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Lokale Datenspeicherung wird nicht unterstützt."));
      return;
    }

    const request = indexedDB.open(
      DATABASE_NAME,
      DATABASE_VERSION
    );

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains("articles")) {
        const store = db.createObjectStore("articles", {
          keyPath: "id",
          autoIncrement: true
        });

        store.createIndex("name", "name", {
          unique: false
        });

        store.createIndex("ean", "ean", {
          unique: false
        });
      }

      if (!db.objectStoreNames.contains("suppliers")) {
        db.createObjectStore("suppliers", {
          keyPath: "id",
          autoIncrement: true
        });
      }

      if (!db.objectStoreNames.contains("movements")) {
        const store = db.createObjectStore("movements", {
          keyPath: "id",
          autoIncrement: true
        });

        store.createIndex("articleId", "articleId", {
          unique: false
        });

        store.createIndex("date", "date", {
          unique: false
        });

        store.createIndex("bookingKey", "bookingKey", {
          unique: true
        });
      }

      if (!db.objectStoreNames.contains("events")) {
        db.createObjectStore("events", {
          keyPath: "id",
          autoIncrement: true
        });
      }

      if (!db.objectStoreNames.contains("consignments")) {
        db.createObjectStore("consignments", {
          keyPath: "id",
          autoIncrement: true
        });
      }

      if (!db.objectStoreNames.contains("equipment")) {
        db.createObjectStore("equipment", {
          keyPath: "id",
          autoIncrement: true
        });
      }

      if (!db.objectStoreNames.contains("settings")) {
        db.createObjectStore("settings", {
          keyPath: "key"
        });
      }
    };

    request.onsuccess = () => {
      database = request.result;

      database.onversionchange = () => {
        database.close();
        database = null;
      };

      resolve(database);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/* =========================================
   DATENBANK-TRANSAKTION
   ========================================= */

function databaseTransaction(storeNames, mode = "readonly") {
  if (!database) {
    throw new Error("Die Datenbank ist noch nicht geöffnet.");
  }

  return database.transaction(storeNames, mode);
}

/* =========================================
   HILFSFUNKTIONEN
   ========================================= */

function createBookingKey() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return (
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2)
  );
}

function currentDateTime() {
  return new Date().toISOString();
}

function validateWholeQuantity(quantity) {
  const value = Number(quantity);

  if (
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new Error(
      "Bitte eine ganze Menge größer als null eingeben."
    );
  }

  return value;
}

/* =========================================
   NAVIGATION
   ========================================= */

const pageTitles = {
  articles: "Artikelverwaltung",
  stock: "Bestand und Lager",
  receipt: "Wareneingang",
  sales: "Verkäufe",
  events: "Veranstaltungen",
  consignment: "Kommission",
  equipment: "Zapfanlagen",
  statistics: "Statistik",
  settings: "Einstellungen und Sicherung"
};

let previousPage = null;

function showPage(page) {
  const title = pageTitles[page];

  if (!title) {
    return;
  }

  previousPage = page;

  const dashboard = document.querySelector(".dashboard");
  const welcome = document.querySelector(".welcome-section");
  const container = document.getElementById("page-container");
  const content = document.getElementById("page-content");

  if (!dashboard || !welcome || !container || !content) {
    return;
  }

  dashboard.hidden = true;
  welcome.hidden = true;
  container.hidden = false;

  content.innerHTML = "";

  const heading = document.createElement("h2");
  heading.textContent = title;

  const message = document.createElement("p");
  message.textContent =
    "Dieser Bereich wird im nächsten Schritt eingerichtet.";

  content.appendChild(heading);
  content.appendChild(message);
}

function showDashboard() {
  const dashboard = document.querySelector(".dashboard");
  const welcome = document.querySelector(".welcome-section");
  const container = document.getElementById("page-container");

  if (!dashboard || !welcome || !container) {
    return;
  }

  dashboard.hidden = false;
  welcome.hidden = false;
  container.hidden = true;

  previousPage = null;
}

/* =========================================
   APP STARTEN
   ========================================= */

async function startApp() {
  try {
    await openDatabase();

    console.info(
      APP_NAME + " Version " + APP_VERSION + " gestartet."
    );

    document.querySelectorAll("[data-page]").forEach((button) => {
      button.addEventListener("click", () => {
        showPage(button.dataset.page);
      });
    });

    const backButton = document.getElementById("back-button");

    if (backButton) {
      backButton.addEventListener("click", showDashboard);
    }

  } catch (error) {
    console.error("App konnte nicht gestartet werden:", error);

    alert(
      "Die lokale Datenbank konnte nicht geöffnet werden. " +
      "Bitte lade die App erneut."
    );
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startApp);
} else {
  startApp();
}

/* =========================================
   OFFLINE-FUNKTION AKTIVIEREN
   ========================================= */

if ("serviceWorker" in navigator &&
    location.protocol === "https:") {

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then(() => {
        console.info("Offline-Funktion wurde registriert.");
      })
      .catch((error) => {
        console.error(
          "Offline-Funktion konnte nicht gestartet werden:",
          error
        );
      });
  });
}

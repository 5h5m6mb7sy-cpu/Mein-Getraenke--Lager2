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
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return (
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2) +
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
    console.error("Ein benötigter Seitenbereich wurde nicht gefunden.");
    return;
  }

  dashboard.hidden = true;
  welcome.hidden = true;
  container.hidden = false;

  // Alle vorhandenen Inhaltsseiten zunächst ausblenden.
  content.querySelectorAll(".app-page").forEach((section) => {
    section.hidden = true;
  });

  // Alte automatisch erzeugte Platzhalter entfernen.
  const oldPlaceholder = content.querySelector("[data-generated-page]");
  if (oldPlaceholder) {
    oldPlaceholder.remove();
  }

  // Prüfen, ob die gewünschte Seite bereits in der HTML-Datei existiert.
  const pageElement = document.getElementById(`${page}-page`);

  if (pageElement) {
    pageElement.hidden = false;
  } else {
    // Für noch nicht eingerichtete Bereiche einen Platzhalter anzeigen.
    const placeholder = document.createElement("section");
    placeholder.dataset.generatedPage = "true";

    const heading = document.createElement("h2");
    heading.textContent = title;

    const message = document.createElement("p");
    message.textContent = "Dieser Bereich wird im nächsten Schritt eingerichtet.";

    placeholder.appendChild(heading);
    placeholder.appendChild(message);
    content.appendChild(placeholder);
  }

  // Artikelliste beim Öffnen aktualisieren.
  if (page === "articles") {
    renderArticleList();
  }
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
    
    setupArticleSearch();
    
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

/* =========================================
   ARTIKELVERWALTUNG
   ========================================= */

/* Datenbank-Anfragen sicher ausführen */

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/* Artikel prüfen */

function validateArticle(article) {
  if (!article || typeof article !== "object") {
    throw new Error("Ungültige Artikeldaten.");
  }

  const name = String(article.name || "").trim();

  if (!name) {
    throw new Error("Bitte einen Artikelnamen eingeben.");
  }

  const stock = Number(article.stock ?? 0);
  const minimumStock = Number(article.minimumStock ?? 0);

  if (
    !Number.isSafeInteger(stock) ||
    stock < 0 ||
    !Number.isSafeInteger(minimumStock) ||
    minimumStock < 0
  ) {
    throw new Error("Bestand und Mindestbestand müssen ganze Zahlen sein.");
  }

  const packSizes = article.packSizes ?? [];

  if (!Array.isArray(packSizes)) {
    throw new Error("Die Gebindegrößen sind ungültig.");
  }

  for (const pack of packSizes) {
    if (
      !pack.name ||
      !Number.isSafeInteger(Number(pack.piecesPerPack)) ||
      Number(pack.piecesPerPack) <= 0
    ) {
      throw new Error(
        "Jede Gebindegröße benötigt einen Namen und eine ganze Stückzahl."
      );
    }
  }

  return {
    ...article,
    name,
    brand: String(article.brand || "").trim(),
    articleNumber: String(article.articleNumber || "").trim(),
    ean: String(article.ean || "").trim(),
    category: String(article.category || "").trim(),
    stock,
    minimumStock,
    packSizes: packSizes.map((pack) => ({
      name: String(pack.name).trim(),
      piecesPerPack: Number(pack.piecesPerPack)
    })),
    supplierIds: Array.isArray(article.supplierIds)
      ? article.supplierIds
      : [],
    updatedAt: currentDateTime()
  };
}

/* Neuen Artikel anlegen oder bestehenden ändern */

async function saveArticle(articleData) {
  const article = validateArticle(articleData);

  const transaction = databaseTransaction(
    ["articles"],
    "readwrite"
  );

  const store = transaction.objectStore("articles");

  const request = article.id
    ? store.put(article)
    : store.add({
        ...article,
        createdAt: currentDateTime()
      });

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const savedId = request.result;

      transaction.oncomplete = () => resolve(savedId);
    };

    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* Alle Artikel abrufen */

async function getAllArticles() {
  const transaction = databaseTransaction(
    ["articles"],
    "readonly"
  );

  const request = transaction
    .objectStore("articles")
    .getAll();

  const articles = await requestResult(request);

  return articles.sort((a, b) =>
    a.name.localeCompare(b.name, "de")
  );
}

/* Einzelnen Artikel abrufen */

async function getArticle(articleId) {
  const transaction = databaseTransaction(
    ["articles"],
    "readonly"
  );

  const request = transaction
    .objectStore("articles")
    .get(Number(articleId));

  return requestResult(request);
}

/* Artikel nur bei Bestand null löschen */

async function deleteArticle(articleId) {
  const transaction = databaseTransaction(
    ["articles"],
    "readwrite"
  );

  const store = transaction.objectStore("articles");
  const request = store.get(Number(articleId));

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const article = request.result;

      if (!article) {
        transaction.abort();
        reject(new Error("Artikel wurde nicht gefunden."));
        return;
      }

      if (article.stock !== 0) {
        transaction.abort();
        reject(
          new Error("Artikel kann nur bei Bestand null gelöscht werden.")
        );
        return;
      }

      store.delete(Number(articleId));
    };

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => {
      reject(transaction.error || new Error("Löschen abgebrochen."));
    };
  });
}

/* =========================================
   LIEFERANTENVERWALTUNG
   ========================================= */

/* Lieferanten speichern */

async function saveSupplier(supplierData) {
  if (!supplierData || typeof supplierData !== "object") {
    throw new Error("Ungültige Lieferantendaten.");
  }

  const name = String(supplierData.name || "").trim();

  if (!name) {
    throw new Error("Bitte einen Lieferantennamen eingeben.");
  }

  const supplier = {
    ...supplierData,
    name,
    contactPerson: String(supplierData.contactPerson || "").trim(),
    phone: String(supplierData.phone || "").trim(),
    email: String(supplierData.email || "").trim(),
    updatedAt: currentDateTime()
  };

  const transaction = databaseTransaction(
    ["suppliers"],
    "readwrite"
  );

  const store = transaction.objectStore("suppliers");

  const request = supplier.id
    ? store.put(supplier)
    : store.add({
        ...supplier,
        createdAt: currentDateTime()
      });

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const savedId = request.result;

      transaction.oncomplete = () => resolve(savedId);
    };

    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* Alle Lieferanten abrufen */

async function getAllSuppliers() {
  const transaction = databaseTransaction(
    ["suppliers"],
    "readonly"
  );

  const request = transaction
    .objectStore("suppliers")
    .getAll();

  const suppliers = await requestResult(request);

  return suppliers.sort((a, b) =>
    a.name.localeCompare(b.name, "de")
  );
}

/* Einzelnen Lieferanten abrufen */

async function getSupplier(supplierId) {
  const transaction = databaseTransaction(
    ["suppliers"],
    "readonly"
  );

  const request = transaction
    .objectStore("suppliers")
    .get(Number(supplierId));

  return requestResult(request);
}

/* Lieferant einem Artikel zuordnen */

async function assignSupplierToArticle(articleId, supplierId, preferred = false) {
  const transaction = databaseTransaction(
    ["articles", "suppliers"],
    "readwrite"
  );

  const articles = transaction.objectStore("articles");
  const suppliers = transaction.objectStore("suppliers");

  const articleRequest = articles.get(Number(articleId));
  const supplierRequest = suppliers.get(Number(supplierId));

  return new Promise((resolve, reject) => {
    let article = null;
    let supplier = null;

    let articleLoaded = false;
    let supplierLoaded = false;

    function updateWhenReady() {
      if (!articleLoaded || !supplierLoaded) {
        return;
      }

      if (!article || !supplier) {
        transaction.abort();
        reject(new Error("Artikel oder Lieferant wurde nicht gefunden."));
        return;
      }

      article.supplierIds = Array.isArray(article.supplierIds)
        ? article.supplierIds
        : [];

      if (!article.supplierIds.includes(supplier.id)) {
        article.supplierIds.push(supplier.id);
      }

      if (preferred) {
        article.preferredSupplierId = supplier.id;
      }

      article.updatedAt = currentDateTime();

      articles.put(article);
    }

    articleRequest.onsuccess = () => {
      article = articleRequest.result;
      articleLoaded = true;
      updateWhenReady();
    };

    supplierRequest.onsuccess = () => {
      supplier = supplierRequest.result;
      supplierLoaded = true;
      updateWhenReady();
    };

    articleRequest.onerror = () => reject(articleRequest.error);
    supplierRequest.onerror = () => reject(supplierRequest.error);

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => {
      reject(transaction.error || new Error("Zuordnung abgebrochen."));
    };
  });
}

/* Bevorzugten Lieferanten festlegen */

async function setPreferredSupplier(articleId, supplierId) {
  return assignSupplierToArticle(articleId, supplierId, true);
}

/* =========================================
   LAGERBUCHUNGEN
   ========================================= */

/*
  Jede Buchung benötigt einen bookingKey.
  Dieser Schlüssel muss für denselben Buchungsvorgang
  bei einem erneuten Absendeversuch gleich bleiben.
*/

async function postStockMovement(data) {
  if (!data || typeof data !== "object") {
    throw new Error("Ungültige Buchungsdaten.");
  }

  if (!data.bookingKey || typeof data.bookingKey !== "string") {
    throw new Error("Der Buchungsschlüssel fehlt.");
  }

  const quantity = validateWholeQuantity(data.quantity);

  const directions = {
    goods_receipt: 1,
    shop_sale: -1,
    internal_removal: -1,
    breakage: -1,
    return: 1
  };

  let direction = directions[data.type];

  if (data.type === "stock_correction") {
    if (data.direction === "increase") {
      direction = 1;
    } else if (data.direction === "decrease") {
      direction = -1;
    } else {
      throw new Error(
        "Bitte Erhöhung oder Verringerung auswählen."
      );
    }
  }

  if (direction === undefined) {
    throw new Error("Unbekannte Buchungsart.");
  }

  const transaction = databaseTransaction(
    ["articles", "movements"],
    "readwrite"
  );

  const articles = transaction.objectStore("articles");
  const movements = transaction.objectStore("movements");

  const articleRequest = articles.get(Number(data.articleId));

  return new Promise((resolve, reject) => {
    let failure = null;
    let newStockResult = null;

    articleRequest.onsuccess = () => {
      const article = articleRequest.result;

      if (!article) {
        failure = new Error("Artikel wurde nicht gefunden.");
        transaction.abort();
        return;
      }

      const currentStock = Number(article.stock);

      if (!Number.isSafeInteger(currentStock) || currentStock < 0) {
        failure = new Error("Der vorhandene Bestand ist ungültig.");
        transaction.abort();
        return;
      }

      const newStock = currentStock + direction * quantity;
      newStockResult = newStock;
      
      if (!Number.isSafeInteger(newStock) || newStock < 0) {
        failure = new Error(
          "Nicht genügend Bestand für diese Buchung."
        );
        transaction.abort();
        return;
      }

      if (newStock > Number.MAX_SAFE_INTEGER) {
        failure = new Error("Der neue Bestand ist zu groß.");
        transaction.abort();
        return;
      }

      const movement = {
        articleId: article.id,
        type: data.type,
        quantity,
        direction,
        oldStock: currentStock,
        newStock,
        date: currentDateTime(),
        bookingKey: data.bookingKey,
        note: String(data.note || "").trim()
      };

      article.stock = newStock;
      article.updatedAt = currentDateTime();

      articles.put(article);

      movements.add(movement);
    };

    articleRequest.onerror = () => {
      failure = articleRequest.error;
      transaction.abort();
    };

    transaction.oncomplete = () => {
  resolve({
    success: true,
    newStock: newStockResult
  });
};

    transaction.onabort = () => {
      if (failure) {
        reject(failure);
      } else {
        reject(
          new Error(
            "Buchung bereits vorhanden oder Buchung fehlgeschlagen."
          )
        );
      }
    };

    transaction.onerror = () => {
      if (transaction.error) {
        failure = transaction.error;
      }
    };
  });
}

/* =========================================
   BUCHUNGSSCHLÜSSEL VORBEREITEN
   ========================================= */

/*
  Einmal pro neuem Buchungsvorgang erzeugen.
  Bei einem erneuten Absendeversuch denselben
  Schlüssel wiederverwenden.
*/

function prepareBookingKey() {
  return createBookingKey();
}

/* =========================================
   BEWEGUNGEN ABRUFEN
   ========================================= */

async function getAllMovements() {
  const transaction = databaseTransaction(
    ["movements"],
    "readonly"
  );

  const request = transaction
    .objectStore("movements")
    .getAll();

  const movements = await requestResult(request);

  return movements.sort((a, b) =>
    b.date.localeCompare(a.date)
  );
}

async function getMovementsForArticle(articleId) {
  const transaction = databaseTransaction(
    ["movements"],
    "readonly"
  );

  const request = transaction
    .objectStore("movements")
    .index("articleId")
    .getAll(Number(articleId));

  const movements = await requestResult(request);

  return movements.sort((a, b) =>
    b.date.localeCompare(a.date)
  );
}

/* =========================================
   VERANSTALTUNGSVERWALTUNG
   ========================================= */

/* Neue Veranstaltung anlegen */

async function createEvent(eventData) {
  if (!eventData || typeof eventData !== "object") {
    throw new Error("Ungültige Veranstaltungsdaten.");
  }

  const name = String(eventData.name || "").trim();

  if (!name) {
    throw new Error("Bitte einen Veranstaltungsnamen eingeben.");
  }

  const event = {
    name,
    date: String(eventData.date || ""),
    location: String(eventData.location || "").trim(),
    notes: String(eventData.notes || "").trim(),
    status: "active",
    items: {},
    createdAt: currentDateTime(),
    updatedAt: currentDateTime()
  };

  const transaction = databaseTransaction(
    ["events"],
    "readwrite"
  );

  const request = transaction
    .objectStore("events")
    .add(event);

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const eventId = request.result;

      transaction.oncomplete = () => resolve(eventId);
    };

    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* Alle Veranstaltungen abrufen */

async function getAllEvents() {
  const transaction = databaseTransaction(
    ["events"],
    "readonly"
  );

  const request = transaction
    .objectStore("events")
    .getAll();

  const events = await requestResult(request);

  return events.sort((a, b) =>
    String(b.date).localeCompare(String(a.date))
  );
}

/* Einzelne Veranstaltung abrufen */

async function getEvent(eventId) {
  const transaction = databaseTransaction(
    ["events"],
    "readonly"
  );

  const request = transaction
    .objectStore("events")
    .get(Number(eventId));

  return requestResult(request);
}

/* Getränke aus dem Lager für eine Veranstaltung ausgeben */

async function issueToEvent(eventId, articleId, quantity, bookingKey) {
  const amount = validateWholeQuantity(quantity);

  if (!bookingKey || typeof bookingKey !== "string") {
    throw new Error("Der Buchungsschlüssel fehlt.");
  }

  const transaction = databaseTransaction(
    ["events", "articles", "movements"],
    "readwrite"
  );

  const events = transaction.objectStore("events");
  const articles = transaction.objectStore("articles");
  const movements = transaction.objectStore("movements");

  const eventRequest = events.get(Number(eventId));
  const articleRequest = articles.get(Number(articleId));

  return new Promise((resolve, reject) => {
    let event = null;
    let article = null;
    let eventLoaded = false;
    let articleLoaded = false;
    let failure = null;
    let newStock = null;

    function processIssue() {
      if (!eventLoaded || !articleLoaded) return;

      if (!event || !article) {
        failure = new Error("Veranstaltung oder Artikel nicht gefunden.");
        transaction.abort();
        return;
      }

      if (event.status !== "active") {
        failure = new Error("Diese Veranstaltung ist nicht mehr aktiv.");
        transaction.abort();
        return;
      }

      if (article.stock < amount) {
        failure = new Error("Nicht genügend Lagerbestand.");
        transaction.abort();
        return;
      }

      event.items = event.items || {};

      const key = String(article.id);
      const item = event.items[key] || {
        articleId: article.id,
        issued: 0,
        returned: 0,
        damaged: 0
      };

      item.issued += amount;
      event.items[key] = item;

      newStock = article.stock - amount;
      article.stock = newStock;

      event.updatedAt = currentDateTime();
      article.updatedAt = currentDateTime();

      events.put(event);
      articles.put(article);

      movements.add({
        articleId: article.id,
        type: "event_issue",
        eventId: event.id,
        quantity: amount,
        direction: -1,
        oldStock: newStock + amount,
        newStock,
        date: currentDateTime(),
        bookingKey,
        note: "Ausgabe für Veranstaltung: " + event.name
      });
    }

    eventRequest.onsuccess = () => {
      event = eventRequest.result;
      eventLoaded = true;
      processIssue();
    };

    articleRequest.onsuccess = () => {
      article = articleRequest.result;
      articleLoaded = true;
      processIssue();
    };

    eventRequest.onerror = () => {
      failure = eventRequest.error;
      transaction.abort();
    };

    articleRequest.onerror = () => {
      failure = articleRequest.error;
      transaction.abort();
    };

    transaction.oncomplete = () => {
      resolve({ success: true, newStock });
    };

    transaction.onabort = () => {
      reject(
        failure || transaction.error ||
        new Error("Ausgabe fehlgeschlagen oder bereits gebucht.")
      );
    };

    transaction.onerror = () => {
      failure = transaction.error;
    };
  });
}

/* Rückgabe von einer Veranstaltung ins Lager buchen */

async function returnFromEvent(eventId, articleId, quantity, bookingKey) {
  const amount = validateWholeQuantity(quantity);

  if (!bookingKey || typeof bookingKey !== "string") {
    throw new Error("Der Buchungsschlüssel fehlt.");
  }

  const transaction = databaseTransaction(
    ["events", "articles", "movements"],
    "readwrite"
  );

  const events = transaction.objectStore("events");
  const articles = transaction.objectStore("articles");
  const movements = transaction.objectStore("movements");

  const eventRequest = events.get(Number(eventId));
  const articleRequest = articles.get(Number(articleId));

  return new Promise((resolve, reject) => {
    let event = null;
    let article = null;
    let eventLoaded = false;
    let articleLoaded = false;
    let failure = null;
    let newStock = null;

    function processReturn() {
      if (!eventLoaded || !articleLoaded) return;

      if (!event || !article) {
        failure = new Error("Veranstaltung oder Artikel nicht gefunden.");
        transaction.abort();
        return;
      }

      event.items = event.items || {};

      const key = String(article.id);
      const item = event.items[key];

      if (!item || item.issued - item.returned < amount) {
        failure = new Error(
          "Es können nicht mehr Getränke zurückgegeben werden, als ausgegeben wurden."
        );
        transaction.abort();
        return;
      }

      newStock = article.stock + amount;

      if (!Number.isSafeInteger(newStock)) {
        failure = new Error("Der neue Bestand ist zu groß.");
        transaction.abort();
        return;
      }

      item.returned += amount;
      article.stock = newStock;

      event.updatedAt = currentDateTime();
      article.updatedAt = currentDateTime();

      events.put(event);
      articles.put(article);

      movements.add({
        articleId: article.id,
        type: "event_return",
        eventId: event.id,
        quantity: amount,
        direction: 1,
        oldStock: newStock - amount,
        newStock,
        date: currentDateTime(),
        bookingKey,
        note: "Rückgabe von Veranstaltung: " + event.name
      });
    }

    eventRequest.onsuccess = () => {
      event = eventRequest.result;
      eventLoaded = true;
      processReturn();
    };

    articleRequest.onsuccess = () => {
      article = articleRequest.result;
      articleLoaded = true;
      processReturn();
    };

    eventRequest.onerror = () => {
      failure = eventRequest.error;
      transaction.abort();
    };

    articleRequest.onerror = () => {
      failure = articleRequest.error;
      transaction.abort();
    };

    transaction.oncomplete = () => {
      resolve({ success: true, newStock });
    };

    transaction.onabort = () => {
      reject(
        failure || transaction.error ||
        new Error("Rückgabe fehlgeschlagen oder bereits gebucht.")
      );
    };

    transaction.onerror = () => {
      failure = transaction.error;
    };
  });
}

/* Verbrauch einer Veranstaltung berechnen */

function calculateEventConsumption(event, articleId) {
  const item = event?.items?.[String(articleId)];

  if (!item) return 0;

  return item.issued - item.returned;
}

/* Veranstaltung archivieren */

async function archiveEvent(eventId) {
  const transaction = databaseTransaction(
    ["events"],
    "readwrite"
  );

  const store = transaction.objectStore("events");
  const request = store.get(Number(eventId));

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const event = request.result;

      if (!event) {
        transaction.abort();
        reject(new Error("Veranstaltung nicht gefunden."));
        return;
      }

      event.status = "archived";
      event.updatedAt = currentDateTime();

      store.put(event);
    };

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* =========================================
   KOMMISSIONSVERWALTUNG
   ========================================= */

/* Neue Kommission anlegen */

async function createConsignment(data) {
  const name = String(data?.name || "").trim();

  if (!name) {
    throw new Error("Bitte einen Namen für die Kommission eingeben.");
  }

  const consignment = {
    name,
    recipient: String(data.recipient || "").trim(),
    date: String(data.date || ""),
    notes: String(data.notes || "").trim(),
    status: "active",
    items: {},
    createdAt: currentDateTime(),
    updatedAt: currentDateTime()
  };

  const transaction = databaseTransaction(
    ["consignments"],
    "readwrite"
  );

  const request = transaction
    .objectStore("consignments")
    .add(consignment);

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const id = request.result;
      transaction.oncomplete = () => resolve(id);
    };

    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* Alle Kommissionen abrufen */

async function getAllConsignments() {
  const transaction = databaseTransaction(
    ["consignments"],
    "readonly"
  );

  const request = transaction
    .objectStore("consignments")
    .getAll();

  const results = await requestResult(request);

  return results.sort((a, b) =>
    String(b.date).localeCompare(String(a.date))
  );
}

/* Einzelne Kommission abrufen */

async function getConsignment(id) {
  const transaction = databaseTransaction(
    ["consignments"],
    "readonly"
  );

  const request = transaction
    .objectStore("consignments")
    .get(Number(id));

  return requestResult(request);
}

/* Getränke für eine Kommission ausgeben */

async function issueToConsignment(
  consignmentId,
  articleId,
  quantity,
  bookingKey
) {
  const amount = validateWholeQuantity(quantity);

  if (!bookingKey || typeof bookingKey !== "string") {
    throw new Error("Der Buchungsschlüssel fehlt.");
  }

  const transaction = databaseTransaction(
    ["consignments", "articles", "movements"],
    "readwrite"
  );

  const consignments = transaction.objectStore("consignments");
  const articles = transaction.objectStore("articles");
  const movements = transaction.objectStore("movements");

  const consignmentRequest = consignments.get(Number(consignmentId));
  const articleRequest = articles.get(Number(articleId));

  return new Promise((resolve, reject) => {
    let consignment;
    let article;
    let consignmentLoaded = false;
    let articleLoaded = false;
    let failure = null;
    let newStock;

    function processIssue() {
      if (!consignmentLoaded || !articleLoaded) return;

      if (!consignment || !article) {
        failure = new Error("Kommission oder Artikel nicht gefunden.");
        transaction.abort();
        return;
      }

      if (consignment.status !== "active") {
        failure = new Error("Diese Kommission ist nicht mehr aktiv.");
        transaction.abort();
        return;
      }

      if (article.stock < amount) {
        failure = new Error("Nicht genügend Lagerbestand.");
        transaction.abort();
        return;
      }

      consignment.items = consignment.items || {};

      const key = String(article.id);
      const item = consignment.items[key] || {
        articleId: article.id,
        issued: 0,
        sold: 0,
        returned: 0
      };

      item.issued += amount;
      consignment.items[key] = item;

      newStock = article.stock - amount;
      article.stock = newStock;

      article.updatedAt = currentDateTime();
      consignment.updatedAt = currentDateTime();

      articles.put(article);
      consignments.put(consignment);

      movements.add({
        articleId: article.id,
        type: "consignment_issue",
        consignmentId: consignment.id,
        quantity: amount,
        direction: -1,
        oldStock: newStock + amount,
        newStock,
        date: currentDateTime(),
        bookingKey,
        note: "Kommissionsausgabe: " + consignment.name
      });
    }

    consignmentRequest.onsuccess = () => {
      consignment = consignmentRequest.result;
      consignmentLoaded = true;
      processIssue();
    };

    articleRequest.onsuccess = () => {
      article = articleRequest.result;
      articleLoaded = true;
      processIssue();
    };

    consignmentRequest.onerror = () => {
      failure = consignmentRequest.error;
      transaction.abort();
    };

    articleRequest.onerror = () => {
      failure = articleRequest.error;
      transaction.abort();
    };

    transaction.oncomplete = () => resolve({
      success: true,
      newStock
    });

    transaction.onabort = () => reject(
      failure || transaction.error ||
      new Error("Kommissionsausgabe fehlgeschlagen.")
    );

    transaction.onerror = () => {
      failure = transaction.error;
    };
  });
}

/* Verkauf oder Verbrauch innerhalb der Kommission erfassen */

async function recordConsignmentSold(
  consignmentId,
  articleId,
  quantity
) {
  const amount = validateWholeQuantity(quantity);

  const transaction = databaseTransaction(
    ["consignments"],
    "readwrite"
  );

  const store = transaction.objectStore("consignments");
  const request = store.get(Number(consignmentId));

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const consignment = request.result;

      if (!consignment || consignment.status !== "active") {
        transaction.abort();
        reject(new Error("Aktive Kommission nicht gefunden."));
        return;
      }

      const item = consignment.items?.[String(articleId)];

      if (!item || item.issued - item.sold - item.returned < amount) {
        transaction.abort();
        reject(new Error("Die Menge ist größer als der offene Bestand."));
        return;
      }

      item.sold += amount;
      consignment.updatedAt = currentDateTime();

      store.put(consignment);
    };

    request.onerror = () => reject(request.error);

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/* Nicht benötigte Getränke zurücknehmen */

async function returnFromConsignment(
  consignmentId,
  articleId,
  quantity,
  bookingKey
) {
  const amount = validateWholeQuantity(quantity);

  if (!bookingKey || typeof bookingKey !== "string") {
    throw new Error("Der Buchungsschlüssel fehlt.");
  }

  const transaction = databaseTransaction(
    ["consignments", "articles", "movements"],
    "readwrite"
  );

  const consignments = transaction.objectStore("consignments");
  const articles = transaction.objectStore("articles");
  const movements = transaction.objectStore("movements");

  const consignmentRequest = consignments.get(Number(consignmentId));
  const articleRequest = articles.get(Number(articleId));

  return new Promise((resolve, reject) => {
    let consignment;
    let article;
    let consignmentLoaded = false;
    let articleLoaded = false;
    let failure = null;
    let newStock;

    function processReturn() {
      if (!consignmentLoaded || !articleLoaded) return;

      if (!consignment || !article) {
        failure = new Error("Kommission oder Artikel nicht gefunden.");
        transaction.abort();
        return;
      }

      const item = consignment.items?.[String(article.id)];

      if (!item || item.issued - item.sold - item.returned < amount) {
        failure = new Error("Zu viele Getränke zur Rückgabe angegeben.");
        transaction.abort();
        return;
      }

      newStock = article.stock + amount;

      if (!Number.isSafeInteger(newStock)) {
        failure = new Error("Der neue Bestand ist zu groß.");
        transaction.abort();
        return;
      }

      item.returned += amount;
      article.stock = newStock;

      article.updatedAt = currentDateTime();
      consignment.updatedAt = currentDateTime();

      articles.put(article);
      consignments.put(consignment);

      movements.add({
        articleId: article.id,
        type: "consignment_return",
        consignmentId: consignment.id,
        quantity: amount,
        direction: 1,
        oldStock: newStock - amount,
        newStock,
        date: currentDateTime(),
        bookingKey,
        note: "Kommissionsrückgabe: " + consignment.name
      });
    }

    consignmentRequest.onsuccess = () => {
      consignment = consignmentRequest.result;
      consignmentLoaded = true;
      processReturn();
    };

    articleRequest.onsuccess = () => {
      article = articleRequest.result;
      articleLoaded = true;
      processReturn();
    };

    consignmentRequest.onerror = () => {
      failure = consignmentRequest.error;
      transaction.abort();
    };

    articleRequest.onerror = () => {
      failure = articleRequest.error;
      transaction.abort();
    };

    transaction.oncomplete = () => resolve({
      success: true,
      newStock
    });

    transaction.onabort = () => reject(
      failure || transaction.error ||
      new Error("Kommissionsrückgabe fehlgeschlagen.")
    );

    transaction.onerror = () => {
      failure = transaction.error;
    };
  });
}

/* Offene Menge einer Kommission berechnen */

function calculateConsignmentOpen(consignment, articleId) {
  const item = consignment?.items?.[String(articleId)];

  if (!item) return 0;

  return item.issued - item.sold - item.returned;
}

/* Kommission abschließen */

async function closeConsignment(consignmentId) {
  const transaction = databaseTransaction(
    ["consignments"],
    "readwrite"
  );

  const store = transaction.objectStore("consignments");
  const request = store.get(Number(consignmentId));

  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const consignment = request.result;

      if (!consignment) {
        transaction.abort();
        reject(new Error("Kommission nicht gefunden."));
        return;
      }

      const hasOpenItems = Object.values(consignment.items || {})
        .some(item =>
          item.issued - item.sold - item.returned !== 0
        );

      if (hasOpenItems) {
        transaction.abort();
        reject(new Error(
          "Die Kommission hat noch offene Mengen. " +
          "Bitte zuerst alle Mengen klären."
        ));
        return;
      }

      consignment.status = "closed";
      consignment.updatedAt = currentDateTime();

      store.put(consignment);
    };

    request.onerror = () => reject(request.error);

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
// ==========================================
// ANLAGENVERWALTUNG
// ==========================================

async function saveEquipment(equipmentData) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["equipment"], "readwrite");
    const store = transaction.objectStore("equipment");

    const equipment = {
      id: equipmentData.id || undefined,
      name: equipmentData.name.trim(),
      type: equipmentData.type || "",
      location: equipmentData.location || "",
      status: equipmentData.status || "available",
      eventId: equipmentData.eventId || null,
      issueDate: equipmentData.issueDate || null,
      returnDate: equipmentData.returnDate || null,
      notes: equipmentData.notes || "",
      updatedAt: new Date().toISOString()
    };

    const request = equipment.id
      ? store.put(equipment)
      : store.add(equipment);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);

    transaction.onabort = () =>
      reject(transaction.error || new Error("Anlage konnte nicht gespeichert werden."));
  });
}

async function getAllEquipment() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["equipment"], "readonly");
    const request = transaction.objectStore("equipment").getAll();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function deleteEquipment(id) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["equipment"], "readwrite");
    transaction.objectStore("equipment").delete(id);

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error || new Error("Anlage konnte nicht gelöscht werden."));
  });
}

async function updateEquipmentStatus(id, status, eventId = null) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["equipment"], "readwrite");
    const store = transaction.objectStore("equipment");
    const request = store.get(id);

    request.onsuccess = () => {
      const equipment = request.result;

      if (!equipment) {
        transaction.abort();
        reject(new Error("Anlage nicht gefunden."));
        return;
      }

      equipment.status = status;
      equipment.eventId = eventId;
      equipment.issueDate =
        status === "deployed" ? new Date().toISOString() : equipment.issueDate;
      equipment.returnDate =
        status === "available" ? new Date().toISOString() : equipment.returnDate;
      equipment.updatedAt = new Date().toISOString();

      store.put(equipment);
    };

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error || new Error("Status konnte nicht geändert werden."));
  });
}
// ==========================================
// ARTIKELLISTE UND ARTIKELSUCHE
// ==========================================

async function renderArticleList(searchTerm = "") {
  const list = document.getElementById("article-list");
  if (!list) return;

  try {
    const articles = await getAllArticles();
    const search = searchTerm.trim().toLowerCase();

    const filtered = articles.filter(article => {
      const searchableText = [
        article.name,
        article.brand,
        article.articleNumber,
        article.ean
      ].join(" ").toLowerCase();

      return searchableText.includes(search);
    });

    filtered.sort((a, b) =>
      (a.name || "").localeCompare(b.name || "", "de")
    );

    if (filtered.length === 0) {
      list.innerHTML = "<p>Keine passenden Artikel gefunden.</p>";
      return;
    }

    list.innerHTML = "";

    filtered.forEach(article => {
      const item = document.createElement("article");
      item.className = "article-card";

      const heading = document.createElement("h3");
      heading.textContent = article.name || "Unbenannter Artikel";

      const details = document.createElement("p");
      details.textContent =
        `Marke: ${article.brand || "–"} · ` +
        `Artikelnummer: ${article.articleNumber || "–"}`;

      const stock = document.createElement("p");
      stock.textContent = `Bestand: ${article.stock ?? 0} Stück`;

      item.append(heading, details, stock);
      list.appendChild(item);
    });

  } catch (error) {
    console.error("Artikelliste konnte nicht geladen werden:", error);
    list.textContent = "Die Artikel konnten nicht geladen werden.";
  }
}

function setupArticleSearch() {
  const searchInput = document.getElementById("article-search");
  if (!searchInput) return;

  searchInput.addEventListener("input", () => {
    renderArticleList(searchInput.value);
  });
}
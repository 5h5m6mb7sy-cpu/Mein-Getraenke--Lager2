
"use strict";

/* =====================================================
   MEIN GETRÄNKE-LAGER 2.0
   Lokale Datenbank und Geschäftslogik
   Keine Cloud, kein Benutzerkonto, keine laufenden Kosten
   ===================================================== */

const APP_NAME = "Mein Getränke-Lager";
const APP_VERSION = "2.0.1";
const DATABASE_NAME = "MeinGetraenkeLagerV2";
const DATABASE_VERSION = 2;

let database = null;

/* -----------------------------------------------------
   HILFSFUNKTIONEN
   ----------------------------------------------------- */

function makeId() {
  if (crypto && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return Date.now() + "-" + Math.random().toString(16).slice(2);
}

function now() {
  return new Date().toISOString();
}

function asText(value) {
  return String(value ?? "").trim();
}

function asNumber(value, fieldName = "Wert") {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    throw new Error(fieldName + " ist keine gültige Zahl.");
  }

  return number;
}

function asWholeNumber(value, fieldName = "Menge") {
  const number = asNumber(value, fieldName);

  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(fieldName + " muss eine ganze Zahl ab 0 sein.");
  }

  return number;
}

function asPositiveQuantity(value) {
  const number = asWholeNumber(value, "Menge");

  if (number < 1) {
    throw new Error("Die Menge muss mindestens 1 Stück betragen.");
  }

  return number;
}

function bookingKey(value) {
  return asText(value) || makeId();
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(
      request.error || new Error("Datenbankfehler.")
    );
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(
      transaction.error || new Error("Die Buchung wurde abgebrochen.")
    );
    transaction.onerror = () => reject(
      transaction.error || new Error("Datenbankfehler.")
    );
  });
}

function getStore(transaction, name) {
  return transaction.objectStore(name);
}

function getFromStore(store, id) {
  return requestResult(store.get(Number(id)));
}

function getAllFromStore(store) {
  return requestResult(store.getAll());
}

function ensureText(value, label) {
  const text = asText(value);

  if (!text) {
    throw new Error(label + " darf nicht leer sein.");
  }

  return text;
}

function ensureActive(record, label) {
  if (!record || record.status !== "active") {
    throw new Error(label + " ist nicht vorhanden oder nicht aktiv.");
  }
}

/* -----------------------------------------------------
   DATENBANK
   ----------------------------------------------------- */

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error(
        "Dieser Browser unterstützt keine lokale Datenbank."
      ));
      return;
    }

    if (database) {
      resolve(database);
      return;
    }

    const request = indexedDB.open(
      DATABASE_NAME,
      DATABASE_VERSION
    );

    request.onupgradeneeded = event => {
      const db = event.target.result;
      const upgrade = event.target.transaction;

      function createStore(name, options) {
        if (!db.objectStoreNames.contains(name)) {
          return db.createObjectStore(name, options);
        }

        return upgrade.objectStore(name);
      }

      const articles = createStore("articles", {
        keyPath: "id",
        autoIncrement: true
      });

      if (!articles.indexNames.contains("name")) {
        articles.createIndex("name", "name", { unique: false });
      }

      if (!articles.indexNames.contains("ean")) {
        articles.createIndex("ean", "ean", { unique: false });
      }

      if (!articles.indexNames.contains("archived")) {
        articles.createIndex("archived", "archived", { unique: false });
      }

      const suppliers = createStore("suppliers", {
        keyPath: "id",
        autoIncrement: true
      });

      if (!suppliers.indexNames.contains("name")) {
        suppliers.createIndex("name", "name", { unique: false });
      }

      const movements = createStore("movements", {
        keyPath: "id",
        autoIncrement: true
      });

      if (!movements.indexNames.contains("articleId")) {
        movements.createIndex("articleId", "articleId", {
          unique: false
        });
      }

      if (!movements.indexNames.contains("date")) {
        movements.createIndex("date", "date", { unique: false });
      }

      if (!movements.indexNames.contains("bookingKey")) {
        movements.createIndex("bookingKey", "bookingKey", {
          unique: true
        });
      }

      const events = createStore("events", {
        keyPath: "id",
        autoIncrement: true
      });

      if (!events.indexNames.contains("date")) {
        events.createIndex("date", "date", { unique: false });
      }

      const consignments = createStore("consignments", {
        keyPath: "id",
        autoIncrement: true
      });

      const equipment = createStore("equipment", {
        keyPath: "id",
        autoIncrement: true
      });

      const settings = createStore("settings", {
        keyPath: "key"
      });

      // Vorhandene Stores werden bei einem Upgrade beibehalten.
      // Die neue Version ergänzt lediglich fehlende Indizes.
      void suppliers;
      void events;
      void consignments;
      void equipment;
      void settings;
    };

    request.onsuccess = () => {
      database = request.result;

      database.onversionchange = () => {
        database.close();
        database = null;
      };

      resolve(database);
    };

    request.onerror = () => reject(
      request.error || new Error("Datenbank konnte nicht geöffnet werden.")
    );

    request.onblocked = () => {
      console.warn(
        "Datenbank-Upgrade blockiert. Bitte andere App-Tabs schließen."
      );
    };
  });
}

async function runTransaction(storeNames, mode, callback) {
  const db = await openDatabase();
  const transaction = db.transaction(storeNames, mode);
  const done = transactionDone(transaction);

  let result;

  try {
    result = await callback(transaction);
  } catch (error) {
    try {
      transaction.abort();
    } catch (_) {
      // Transaktion wurde möglicherweise bereits beendet.
    }

    throw error;
  }

  await done;
  return result;
}

/* -----------------------------------------------------
   ARTIKEL
   ----------------------------------------------------- */

function validateArticle(data) {
  const name = ensureText(data.name, "Artikelname");

  const stock = asWholeNumber(data.stock ?? 0, "Bestand");
  const minimumStock = asWholeNumber(
    data.minimumStock ?? 0,
    "Mindestbestand"
  );

  const fillVolume = data.fillVolume === "" ||
    data.fillVolume === null ||
    data.fillVolume === undefined
    ? null
    : asNumber(data.fillVolume, "Füllmenge");

  if (fillVolume !== null && fillVolume < 0) {
    throw new Error("Die Füllmenge darf nicht negativ sein.");
  }

  const packSizes = Array.isArray(data.packSizes)
    ? data.packSizes.map(pack => {
        const piecesPerPack = asPositiveQuantity(
          pack.piecesPerPack
        );

        return {
          name: ensureText(pack.name, "Packungsname"),
          piecesPerPack
        };
      })
    : [];

  return {
    ...data,
    name,
    brand: asText(data.brand),
    articleNumber: asText(data.articleNumber),
    ean: asText(data.ean),
    category: asText(data.category),
    fillVolume,
    stock,
    minimumStock,
    location: asText(data.location),
    packSizes,
    supplierIds: Array.isArray(data.supplierIds)
      ? [...new Set(data.supplierIds.map(Number))]
      : [],
    preferredSupplierId: data.preferredSupplierId
      ? Number(data.preferredSupplierId)
      : null,
    archived: Boolean(data.archived),
    updatedAt: now()
  };
}


async function saveArticle(data) {
  const article = validateArticle(data);
  const initialStock = article.stock;

  // Bestehenden Artikel bearbeiten
  if (data.id) {
    return runTransaction(["articles"], "readwrite", async tx => {
      const store = getStore(tx, "articles");
      const old = await getFromStore(store, data.id);

      if (!old) {
        throw new Error("Artikel wurde nicht gefunden.");
      }

      if (old.stock !== article.stock) {
        throw new Error(
          "Bestände dürfen nicht direkt im Artikel geändert werden. " +
          "Bitte eine Lagerkorrektur buchen."
        );
      }

      article.id = old.id;
      article.createdAt = old.createdAt;

      store.put(article);
      return old.id;
    });
  }

  // Neuen Artikel zunächst mit Bestand 0 speichern
delete article.id;
article.stock = 0;
article.createdAt = now();

  const articleId = await runTransaction(
    ["articles"],
    "readwrite",
    async tx => {
      const store = getStore(tx, "articles");
      return requestResult(store.add(article));
    }
  );

  // Anfangsbestand als eigene Lagerbewegung buchen
  if (initialStock > 0) {
    await postStockMovement({
      articleId,
      type: "stock_correction",
      quantity: initialStock,
      direction: 1,
      note: "Anfangsbestand bei Artikelanlage",
      bookingKey: makeId()
    });
  }

  return articleId;
}


async function getArticle(id) {
  return runTransaction(["articles"], "readonly", async tx => {
    return getFromStore(getStore(tx, "articles"), id);
  });
}

async function getAllArticles(includeArchived = false) {
  return runTransaction(["articles"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "articles")
    );

    return records
      .filter(item => includeArchived || !item.archived)
      .sort((a, b) => a.name.localeCompare(b.name, "de"));
  });
}

async function searchArticles(searchText) {
  const query = asText(searchText).toLocaleLowerCase("de");
  const articles = await getAllArticles();

  if (!query) return articles;

  const suppliers = await getAllSuppliers();
  const supplierNames = new Map(
    suppliers.map(supplier => [supplier.id, supplier.name])
  );

  return articles.filter(article => {
    const supplierText = (article.supplierIds || [])
      .map(id => supplierNames.get(id) || "")
      .join(" ");

    const combined = [
      article.name,
      article.brand,
      article.articleNumber,
      article.ean,
      article.category,
      article.location,
      supplierText
    ].join(" ").toLocaleLowerCase("de");

    return combined.includes(query);
  });
}

async function archiveArticle(id) {
  return runTransaction(["articles"], "readwrite", async tx => {
    const store = getStore(tx, "articles");
    const article = await getFromStore(store, id);

    if (!article) {
      throw new Error("Artikel wurde nicht gefunden.");
    }

    if (article.stock !== 0) {
      throw new Error(
        "Artikel können nur bei einem Bestand von 0 archiviert werden."
      );
    }

    article.archived = true;
    article.archivedAt = now();
    article.updatedAt = now();

    store.put(article);
    return true;
  });
}

/* -----------------------------------------------------
   LIEFERANTEN
   ----------------------------------------------------- */

async function saveSupplier(data) {
  const supplier = {
    name: ensureText(data.name, "Lieferantenname"),
    contactPerson: asText(data.contactPerson),
    phone: asText(data.phone),
    email: asText(data.email),
    notes: asText(data.notes),
    updatedAt: now()
  };

  return runTransaction(["suppliers"], "readwrite", async tx => {
    const store = getStore(tx, "suppliers");

    if (data.id) {
      const old = await getFromStore(store, data.id);

      if (!old) throw new Error("Lieferant nicht gefunden.");

      supplier.id = old.id;
      supplier.createdAt = old.createdAt;
      store.put(supplier);

      return old.id;
    }

    supplier.createdAt = now();
    return requestResult(store.add(supplier));
  });
}

async function getSupplier(id) {
  return runTransaction(["suppliers"], "readonly", async tx => {
    return getFromStore(getStore(tx, "suppliers"), id);
  });
}

async function getAllSuppliers() {
  return runTransaction(["suppliers"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "suppliers")
    );

    return records.sort((a, b) =>
      a.name.localeCompare(b.name, "de")
    );
  });
}

async function assignSupplierToArticle(
  articleId,
  supplierId,
  preferred = false
) {
  return runTransaction(
    ["articles", "suppliers"],
    "readwrite",
    async tx => {
      const articles = getStore(tx, "articles");
      const suppliers = getStore(tx, "suppliers");

      const article = await getFromStore(articles, articleId);
      const supplier = await getFromStore(suppliers, supplierId);

      if (!article || article.archived) {
        throw new Error("Artikel nicht gefunden.");
      }

      if (!supplier) {
        throw new Error("Lieferant nicht gefunden.");
      }

      article.supplierIds = article.supplierIds || [];

      if (!article.supplierIds.includes(Number(supplierId))) {
        article.supplierIds.push(Number(supplierId));
      }

      if (preferred) {
        article.preferredSupplierId = Number(supplierId);
      }

      article.updatedAt = now();
      articles.put(article);

      return true;
    }
  );
}

/* -----------------------------------------------------
   LAGERBEWEGUNGEN
   ----------------------------------------------------- */

const MOVEMENT_TYPES = {
  goods_receipt: "Wareneingang",
  shop_sale: "Verkauf",
  internal_removal: "Interne Entnahme",
  breakage: "Bruch",
  return: "Rückgabe",
  stock_correction: "Bestandskorrektur",
  event_issue: "Ausgabe Veranstaltung",
  event_return: "Rückgabe Veranstaltung",
  event_consumption: "Verbrauch Veranstaltung",
  event_damage: "Beschädigung Veranstaltung",
  event_loss: "Verlust Veranstaltung",
  consignment_issue: "Ausgabe Kommission",
  consignment_return: "Rückgabe Kommission",
  consignment_sold: "Verkauf Kommission"
};

async function postStockMovement(data) {
  const articleId = Number(data.articleId);
  const quantity = asPositiveQuantity(data.quantity);
  const type = ensureText(data.type, "Buchungsart");
  const key = bookingKey(data.bookingKey);

  if (!Number.isSafeInteger(articleId) || articleId < 1) {
    throw new Error("Ungültige Artikelnummer.");
  }

  if (!MOVEMENT_TYPES[type]) {
    throw new Error("Unbekannte Buchungsart.");
  }

  let direction;

  if (type === "goods_receipt" || type === "return") {
    direction = 1;
  } else if (type === "stock_correction") {
    direction = Number(data.direction);

    if (![1, -1].includes(direction)) {
      throw new Error("Bitte die Richtung der Korrektur angeben.");
    }
  } else {
    direction = -1;
  }

  return runTransaction(
    ["articles", "movements"],
    "readwrite",
    async tx => {
      const articles = getStore(tx, "articles");
      const movements = getStore(tx, "movements");

      const article = await getFromStore(articles, articleId);

      if (!article || article.archived) {
        throw new Error("Artikel nicht gefunden oder archiviert.");
      }

      const oldStock = article.stock;
      const newStock = oldStock + quantity * direction;

      if (newStock < 0) {
        throw new Error("Der Bestand reicht für diese Buchung nicht aus.");
      }

      article.stock = newStock;
      article.updatedAt = now();

      articles.put(article);

      movements.add({
        articleId,
        type,
        typeLabel: MOVEMENT_TYPES[type],
        quantity,
        direction,
        oldStock,
        newStock,
        date: now(),
        bookingKey: key,
        note: asText(data.note),
        sourceId: data.sourceId ?? null
      });

      return {
        success: true,
        oldStock,
        newStock,
        bookingKey: key
      };
    }
  );
}

async function getAllMovements() {
  return runTransaction(["movements"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "movements")
    );

    return records.sort((a, b) =>
      new Date(b.date) - new Date(a.date)
    );
  });
}

async function getMovementsForArticle(articleId) {
  const records = await getAllMovements();

  return records.filter(item =>
    item.articleId === Number(articleId)
  );
}

/* -----------------------------------------------------
   VERANSTALTUNGEN
   ----------------------------------------------------- */

async function createEvent(data) {
  const event = {
    name: ensureText(data.name, "Veranstaltungsname"),
    date: asText(data.date),
    location: asText(data.location),
    notes: asText(data.notes),
    status: "active",
    items: {},
    createdAt: now(),
    updatedAt: now()
  };

  return runTransaction(["events"], "readwrite", async tx => {
    return requestResult(
      getStore(tx, "events").add(event)
    );
  });
}

async function getEvent(id) {
  return runTransaction(["events"], "readonly", async tx => {
    return getFromStore(getStore(tx, "events"), id);
  });
}

async function getAllEvents() {
  return runTransaction(["events"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "events")
    );

    return records.sort((a, b) =>
      String(b.date).localeCompare(String(a.date))
    );
  });
}

function getEventItem(event, articleId) {
  const key = String(articleId);

  if (!event.items[key]) {
    event.items[key] = {
      articleId: Number(articleId),
      issued: 0,
      returned: 0,
      consumed: 0,
      damaged: 0,
      lost: 0
    };
  }

  return event.items[key];
}

async function updateEventQuantity(
  eventId,
  articleId,
  quantity,
  action,
  key
) {
  const amount = asPositiveQuantity(quantity);
  const id = Number(articleId);
  const validActions = [
    "issue",
    "return",
    "consumed",
    "damaged",
    "lost"
  ];

  if (!validActions.includes(action)) {
    throw new Error("Unbekannte Veranstaltungsbuchung.");
  }

  return runTransaction(
    ["events", "articles", "movements"],
    "readwrite",
    async tx => {
      const events = getStore(tx, "events");
      const articles = getStore(tx, "articles");
      const movements = getStore(tx, "movements");

      const event = await getFromStore(events, eventId);
      const article = await getFromStore(articles, id);

      ensureActive(event, "Veranstaltung");

      if (!article || article.archived) {
        throw new Error("Artikel nicht gefunden.");
      }

      const item = getEventItem(event, id);
      const outstanding = item.issued -
        item.returned -
        item.consumed -
        item.damaged -
        item.lost;

      let direction = 0;
      let type = "";

      if (action === "issue") {
        if (article.stock < amount) {
          throw new Error("Nicht genügend Lagerbestand.");
        }

        article.stock -= amount;
        item.issued += amount;
        direction = -1;
        type = "event_issue";
      } else {
        if (outstanding < amount) {
          throw new Error(
            "Es sind nicht genügend offene Stücke vorhanden."
          );
        }

        if (action === "return") {
          article.stock += amount;
          item.returned += amount;
          direction = 1;
          type = "event_return";
        } else if (action === "consumed") {
          item.consumed += amount;
          type = "event_consumption";
        } else if (action === "damaged") {
          item.damaged += amount;
          type = "event_damage";
        } else {
          item.lost += amount;
          type = "event_loss";
        }
      }

      article.updatedAt = now();
      event.updatedAt = now();

      articles.put(article);
      events.put(event);

      movements.add({
        articleId: id,
        type,
        typeLabel: MOVEMENT_TYPES[type],
        quantity: amount,
        direction,
        oldStock: article.stock - direction * amount,
        newStock: article.stock,
        date: now(),
        bookingKey: bookingKey(key),
        note: "Veranstaltung: " + event.name,
        sourceId: Number(eventId)
      });

      return {
        success: true,
        outstanding: outstanding +
          (action === "issue" ? amount : -amount)
      };
    }
  );
}

async function issueToEvent(eventId, articleId, quantity, key) {
  return updateEventQuantity(
    eventId, articleId, quantity, "issue", key
  );
}

async function returnFromEvent(eventId, articleId, quantity, key) {
  return updateEventQuantity(
    eventId, articleId, quantity, "return", key
  );
}

async function recordEventConsumption(
  eventId, articleId, quantity, key
) {
  return updateEventQuantity(
    eventId, articleId, quantity, "consumed", key
  );
}

async function recordEventDamage(eventId, articleId, quantity, key) {
  return updateEventQuantity(
    eventId, articleId, quantity, "damaged", key
  );
}

async function recordEventLoss(eventId, articleId, quantity, key) {
  return updateEventQuantity(
    eventId, articleId, quantity, "lost", key
  );
}

function calculateEventOpen(item) {
  return item.issued -
    item.returned -
    item.consumed -
    item.damaged -
    item.lost;
}

async function archiveEvent(eventId) {
  return runTransaction(["events"], "readwrite", async tx => {
    const store = getStore(tx, "events");
    const event = await getFromStore(store, eventId);

    if (!event) throw new Error("Veranstaltung nicht gefunden.");

    const open = Object.values(event.items || {})
      .reduce((sum, item) => sum + calculateEventOpen(item), 0);

    if (open !== 0) {
      throw new Error(
        "Die Veranstaltung hat noch offene Mengen. " +
        "Bitte zuerst alle Artikel abrechnen."
      );
    }

    event.status = "archived";
    event.archivedAt = now();
    store.put(event);

    return true;
  });
}

/* -----------------------------------------------------
   KOMMISSION
   ----------------------------------------------------- */

async function createConsignment(data) {
  const record = {
    name: ensureText(data.name, "Bezeichnung"),
    customer: asText(data.customer),
    date: asText(data.date),
    notes: asText(data.notes),
    status: "active",
    items: {},
    createdAt: now(),
    updatedAt: now()
  };

  return runTransaction(["consignments"], "readwrite", async tx => {
    return requestResult(
      getStore(tx, "consignments").add(record)
    );
  });
}

async function getConsignment(id) {
  return runTransaction(["consignments"], "readonly", async tx => {
    return getFromStore(getStore(tx, "consignments"), id);
  });
}

async function getAllConsignments() {
  return runTransaction(["consignments"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "consignments")
    );

    return records.sort((a, b) =>
      new Date(b.createdAt) - new Date(a.createdAt)
    );
  });
}

function getConsignmentItem(record, articleId) {
  const key = String(articleId);

  if (!record.items[key]) {
    record.items[key] = {
      articleId: Number(articleId),
      issued: 0,
      sold: 0,
      returned: 0
    };
  }

  return record.items[key];
}

async function updateConsignment(
  consignmentId,
  articleId,
  quantity,
  action,
  key
) {
  const amount = asPositiveQuantity(quantity);
  const id = Number(articleId);

  return runTransaction(
    ["consignments", "articles", "movements"],
    "readwrite",
    async tx => {
      const consignments = getStore(tx, "consignments");
      const articles = getStore(tx, "articles");
      const movements = getStore(tx, "movements");

      const record = await getFromStore(
        consignments, consignmentId
      );

      const article = await getFromStore(articles, id);

      ensureActive(record, "Kommission");

      if (!article || article.archived) {
        throw new Error("Artikel nicht gefunden.");
      }

      const item = getConsignmentItem(record, id);
      const open = item.issued - item.sold - item.returned;

      let direction = 0;
      let type = "";

      if (action === "issue") {
        if (article.stock < amount) {
          throw new Error("Nicht genügend Lagerbestand.");
        }

        article.stock -= amount;
        item.issued += amount;
        direction = -1;
        type = "consignment_issue";
      } else {
        if (open < amount) {
          throw new Error("Die offene Kommissionsmenge reicht nicht aus.");
        }

        if (action === "sold") {
          item.sold += amount;
          type = "consignment_sold";
        } else if (action === "return") {
          item.returned += amount;
          article.stock += amount;
          direction = 1;
          type = "consignment_return";
        } else {
          throw new Error("Unbekannte Kommissionsbuchung.");
        }
      }

      article.updatedAt = now();
      record.updatedAt = now();

      articles.put(article);
      consignments.put(record);

      movements.add({
        articleId: id,
        type,
        typeLabel: MOVEMENT_TYPES[type],
        quantity: amount,
        direction,
        oldStock: article.stock - direction * amount,
        newStock: article.stock,
        date: now(),
        bookingKey: bookingKey(key),
        note: "Kommission: " + record.name,
        sourceId: Number(consignmentId)
      });

      return {
        success: true,
        open: item.issued - item.sold - item.returned
      };
    }
  );
}

async function issueToConsignment(
  consignmentId, articleId, quantity, key
) {
  return updateConsignment(
    consignmentId, articleId, quantity, "issue", key
  );
}

async function recordConsignmentSold(
  consignmentId, articleId, quantity, key
) {
  return updateConsignment(
    consignmentId, articleId, quantity, "sold", key
  );
}

async function returnFromConsignment(
  consignmentId, articleId, quantity, key
) {
  return updateConsignment(
    consignmentId, articleId, quantity, "return", key
  );
}

function calculateConsignmentOpen(item) {
  return item.issued - item.sold - item.returned;
}

async function closeConsignment(id) {
  return runTransaction(["consignments"], "readwrite", async tx => {
    const store = getStore(tx, "consignments");
    const record = await getFromStore(store, id);

    ensureActive(record, "Kommission");

    const open = Object.values(record.items || {})
      .reduce((sum, item) =>
        sum + calculateConsignmentOpen(item), 0
      );

    if (open !== 0) {
      throw new Error(
        "Die Kommission hat noch offene Mengen."
      );
    }

    record.status = "closed";
    record.closedAt = now();
    store.put(record);

    return true;
  });
}

/* -----------------------------------------------------
   ZAPFANLAGEN UND EQUIPMENT
   ----------------------------------------------------- */

const EQUIPMENT_STATUSES = [
  "available",
  "issued",
  "maintenance",
  "retired"
];

async function saveEquipment(data) {
  const status = asText(data.status) || "available";

  if (!EQUIPMENT_STATUSES.includes(status)) {
    throw new Error("Ungültiger Gerätestatus.");
  }

  const record = {
    name: ensureText(data.name, "Gerätename"),
    type: asText(data.type),
    location: asText(data.location),
    status,
    eventId: data.eventId ? Number(data.eventId) : null,
    issueDate: asText(data.issueDate),
    returnDate: asText(data.returnDate),
    notes: asText(data.notes),
    updatedAt: now()
  };

  return runTransaction(["equipment"], "readwrite", async tx => {
    const store = getStore(tx, "equipment");

    if (data.id) {
      const old = await getFromStore(store, data.id);

      if (!old) throw new Error("Gerät nicht gefunden.");

      record.id = old.id;
      record.createdAt = old.createdAt;
      store.put(record);

      return old.id;
    }

    record.createdAt = now();
    return requestResult(store.add(record));
  });
}

async function getAllEquipment() {
  return runTransaction(["equipment"], "readonly", async tx => {
    const records = await getAllFromStore(
      getStore(tx, "equipment")
    );

    return records.sort((a, b) =>
      a.name.localeCompare(b.name, "de")
    );
  });
}

async function updateEquipmentStatus(id, status) {
  if (!EQUIPMENT_STATUSES.includes(status)) {
    throw new Error("Ungültiger Gerätestatus.");
  }

  return runTransaction(["equipment"], "readwrite", async tx => {
    const store = getStore(tx, "equipment");
    const record = await getFromStore(store, id);

    if (!record) throw new Error("Gerät nicht gefunden.");

    record.status = status;
    record.updatedAt = now();

    if (status === "issued") {
      record.issueDate = now();
    }

    if (status === "available") {
      record.returnDate = now();
    }

    store.put(record);
    return true;
  });
}

/* -----------------------------------------------------
   STATISTIKEN
   ----------------------------------------------------- */

async function getStatistics(startDate, endDate) {
  const movements = await getAllMovements();
  const articles = await getAllArticles(true);

  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;

  const filtered = movements.filter(item => {
    const date = new Date(item.date);

    return (!start || date >= start) &&
      (!end || date <= end);
  });

  const sales = filtered.filter(item =>
    item.type === "shop_sale"
  );

  const soldByArticle = {};

  for (const movement of sales) {
    soldByArticle[movement.articleId] =
      (soldByArticle[movement.articleId] || 0) +
      movement.quantity;
  }

  const articleNames = new Map(
    articles.map(item => [item.id, item.name])
  );

  const topSellers = Object.entries(soldByArticle)
    .map(([id, quantity]) => ({
      articleId: Number(id),
      name: articleNames.get(Number(id)) || "Unbekannter Artikel",
      quantity
    }))
    .sort((a, b) => b.quantity - a.quantity);

  return {
    period: {
      start: startDate || null,
      end: endDate || null
    },
    shopSalesQuantity: sales.reduce(
      (sum, item) => sum + item.quantity, 0
    ),
    shopSalesCount: sales.length,
    topSellers,
    movements: filtered
  };
}

/* -----------------------------------------------------
   DATENSICHERUNG
   ----------------------------------------------------- */

const BACKUP_STORES = [
  "articles",
  "suppliers",
  "movements",
  "events",
  "consignments",
  "equipment",
  "settings"
];

async function createBackup() {
  const db = await openDatabase();
  const transaction = db.transaction(
    BACKUP_STORES,
    "readonly"
  );

  const done = transactionDone(transaction);
  const backup = {
    app: APP_NAME,
    version: APP_VERSION,
    databaseVersion: DATABASE_VERSION,
    createdAt: now(),
    data: {}
  };

  for (const name of BACKUP_STORES) {
    backup.data[name] = await getAllFromStore(
      transaction.objectStore(name)
    );
  }

  await done;
  return backup;
}

function downloadBackup() {
  createBackup().then(backup => {
    const blob = new Blob(
      [JSON.stringify(backup, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
      "mein-getraenke-lager-sicherung-" +
      new Date().toISOString().slice(0, 10) +
      ".json";

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }).catch(showError);
}

async function restoreBackup(file) {
  if (!file) throw new Error("Keine Sicherungsdatei ausgewählt.");

  const text = await file.text();
  let backup;

  try {
    backup = JSON.parse(text);
  } catch (_) {
    throw new Error("Die Datei ist keine gültige JSON-Sicherung.");
  }

  if (
    !backup ||
    backup.app !== APP_NAME ||
    !backup.data ||
    !BACKUP_STORES.every(name =>
      Array.isArray(backup.data[name])
    )
  ) {
    throw new Error(
      "Die Datei ist keine passende Sicherung dieser App."
    );
  }

  const confirmed = window.confirm(
    "Achtung: Die Wiederherstellung ersetzt die aktuell " +
    "gespeicherten Daten. Hast du vorher eine Sicherung erstellt?"
  );

  if (!confirmed) return false;

  await runTransaction(
    BACKUP_STORES,
    "readwrite",
    async tx => {
      for (const name of BACKUP_STORES) {
        const store = getStore(tx, name);
        const existing = await getAllFromStore(store);

        for (const record of existing) {
          store.delete(
            name === "settings" ? record.key : record.id
          );
        }

        for (const record of backup.data[name]) {
          store.put(record);
        }
      }

      return true;
    }
  );

  return true;
}

/* -----------------------------------------------------
   MELDUNGEN
   ----------------------------------------------------- */

function showMessage(message) {
  console.info(APP_NAME + ": " + message);

  const target = document.getElementById("app-message");

  if (target) {
    target.textContent = message;
    target.hidden = false;
  } else {
    window.alert(message);
  }
}

function showError(error) {
  const message = error?.message || String(error);
  console.error(APP_NAME + ": " + message);

  const target = document.getElementById("app-message");

  if (target) {
    target.textContent = message;
    target.hidden = false;
  } else {
    window.alert(message);
  }
}

/* -----------------------------------------------------
   START UND NAVIGATION
   ----------------------------------------------------- */

const PAGE_TITLES = {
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


function showPage(page) {
  const container = document.getElementById("page-container");
  const dashboard = document.querySelector(".dashboard");
  const welcome = document.querySelector(".welcome-section");
  const content = document.getElementById("page-content");

  if (!PAGE_TITLES[page] || !container || !content) return;

  if (dashboard) dashboard.hidden = true;
  if (welcome) welcome.hidden = true;

  container.hidden = false;

  content.querySelectorAll(".app-page").forEach(section => {
    section.hidden = true;
  });

  let section = document.getElementById(page + "-page");

  if (!section) {
    section = document.createElement("section");
    section.id = page + "-page";
    section.className = "app-page";
    section.innerHTML =
      "<h2>" + PAGE_TITLES[page] + "</h2>" +
      "<p>Die Bedienoberfläche wird im nächsten Schritt ergänzt.</p>";
    content.appendChild(section);
  }

  section.hidden = false;

  if (page === "articles") {
    renderArticleList();
  }
}

function showDashboard() {
  const container = document.getElementById("page-container");
  const dashboard = document.querySelector(".dashboard");
  const welcome = document.querySelector(".welcome-section");

  if (container) container.hidden = true;
  if (dashboard) dashboard.hidden = false;
  if (welcome) welcome.hidden = false;
}

async function renderArticleList(searchText = "") {
  const list = document.getElementById("article-list");
  if (!list) return;

  try {
    const articles = await searchArticles(searchText);
    list.replaceChildren();

    if (articles.length === 0) {
      const message = document.createElement("p");
      message.textContent = "Noch keine passenden Artikel vorhanden.";
      list.appendChild(message);
      return;
    }

    for (const article of articles) {
      const card = document.createElement("article");
      card.className = "article-card";

      const title = document.createElement("h3");
      title.textContent = article.name;
      card.appendChild(title);

      const details = document.createElement("p");
      details.textContent = [
        article.brand,
        article.category,
        article.location
      ].filter(Boolean).join(" · ");

      card.appendChild(details);

      const stock = document.createElement("p");
      stock.textContent = "Bestand: " + article.stock + " Stück";
      card.appendChild(stock);

      if (article.stock <= article.minimumStock) {
        const warning = document.createElement("p");
        warning.className = "stock-warning";
        warning.textContent =
          "⚠ Mindestbestand erreicht oder unterschritten";
        card.appendChild(warning);
      }

      list.appendChild(card);
    }
  } catch (error) {
    showError(error);
  }
}


async function startApp() {
  try {
    await openDatabase();

    document.querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        showPage(button.dataset.page);
      });
    });

    const backButton = document.getElementById("back-button");

    if (backButton) {
      backButton.addEventListener("click", showDashboard);
    }

    const addArticleButton = document.getElementById("add-article-button");
    const articleFormSection = document.getElementById("article-form-section");
    const articleForm = document.getElementById("article-form");

    if (addArticleButton && articleFormSection) {
      addArticleButton.addEventListener("click", () => {
        if (articleForm) {
          articleForm.reset();

          const articleId = document.getElementById("article-id");
          if (articleId) articleId.value = "";
        }

        articleFormSection.hidden = false;
        articleFormSection.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      });
    }

if (articleForm) {
  articleForm.addEventListener("submit", async event => {
    event.preventDefault();

    const submitButton = articleForm.querySelector(
      'button[type="submit"]'
    );

    if (submitButton) submitButton.disabled = true;

    try {
      const articleId = document.getElementById("article-id");

      await saveArticle({
        id: articleId.value ? Number(articleId.value) : null,
        name: document.getElementById("article-name").value,
        brand: document.getElementById("article-brand").value,
        articleNumber: document.getElementById("article-number").value,
        ean: document.getElementById("article-ean").value,
        category: document.getElementById("article-category").value,
        fillVolume: document.getElementById("article-fill-volume").value,
        stock: document.getElementById("article-stock").value,
        minimumStock: document.getElementById("article-minimum-stock").value,
        location: document.getElementById("article-location").value
      });

      articleForm.reset();
      if (articleId) articleId.value = "";

      articleFormSection.hidden = true;

      await renderArticleList();

    } catch (error) {
      showError(error);
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

    const searchInput = document.getElementById("article-search");

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        renderArticleList(searchInput.value);
      });
    }

    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("./sw.js").catch(error => {
        console.warn("Offline-Funktion konnte nicht gestartet werden:", error);
      });
    }

    console.info(APP_NAME + " wurde gestartet.");
  } catch (error) {
    showError(error);
  }
}


/* -----------------------------------------------------
   ÖFFENTLICHE APP-FUNKTIONEN
   ----------------------------------------------------- */

window.App = {
  APP_NAME,
  APP_VERSION,

  openDatabase,

  saveArticle,
  getArticle,
  getAllArticles,
  searchArticles,
  archiveArticle,

  saveSupplier,
  getSupplier,
  getAllSuppliers,
  assignSupplierToArticle,

  postStockMovement,
  getAllMovements,
  getMovementsForArticle,

  createEvent,
  getEvent,
  getAllEvents,
  issueToEvent,
  returnFromEvent,
  recordEventConsumption,
  recordEventDamage,
  recordEventLoss,
  calculateEventOpen,
  archiveEvent,

  createConsignment,
  getConsignment,
  getAllConsignments,
  issueToConsignment,
  recordConsignmentSold,
  returnFromConsignment,
  calculateConsignmentOpen,
  closeConsignment,

  saveEquipment,
  getAllEquipment,
  updateEquipmentStatus,

  getStatistics,

  createBackup,
  downloadBackup,
  restoreBackup,

  showPage,
  showDashboard,
  showMessage,
  showError
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startApp);
} else {
  startApp();
}

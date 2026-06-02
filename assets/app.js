const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

const monthFormatter = new Intl.DateTimeFormat("en-IN", {
  month: "short",
  year: "numeric",
});

const state = {
  months: [],
  transactions: [],
  items: [],
  month: "all",
  search: "",
};

const byId = (id) => document.getElementById(id);
const toNumber = (value) => Number.parseFloat(value || "0");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (quoted) {
      if (char === '"' && next === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else if (char !== "\r") {
      value += char;
    }
  }

  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }

  const [headers, ...body] = rows;
  return body
    .filter((line) => line.some((cell) => cell.length))
    .map((line) =>
      Object.fromEntries(headers.map((header, index) => [header, line[index] || ""])),
    );
}

async function loadCsv(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Unable to load ${path}`);
  return parseCsv(await response.text());
}

function monthDate(monthKey) {
  const [year, mon] = monthKey.split("-");
  return new Date(`${mon} 1, ${year}`);
}

function monthLabel(monthKey) {
  return monthFormatter.format(monthDate(monthKey));
}

function filteredTransactions() {
  const query = state.search.trim().toLowerCase();
  const itemMatches = new Set(
    state.items
      .filter((item) => {
        const monthOk = state.month === "all" || item.month === state.month;
        const searchOk =
          !query ||
          item.description.toLowerCase().includes(query) ||
          item.detail.toLowerCase().includes(query);
        return monthOk && searchOk;
      })
      .map((item) => item.transaction_id),
  );

  return state.transactions.filter((tx) => {
    const monthOk = state.month === "all" || tx.month === state.month;
    const searchOk = !query || itemMatches.has(tx.transaction_id);
    return monthOk && searchOk;
  });
}

function filteredItems() {
  const query = state.search.trim().toLowerCase();
  const txIds = new Set(filteredTransactions().map((tx) => tx.transaction_id));
  return state.items.filter((item) => {
    if (!txIds.has(item.transaction_id)) return false;
    if (!query) return true;
    return (
      item.description.toLowerCase().includes(query) ||
      item.detail.toLowerCase().includes(query)
    );
  });
}

function renderSummary() {
  const grandTotal = state.months.reduce((sum, row) => sum + toNumber(row.total), 0);
  byId("grandTotal").textContent = money.format(grandTotal);
  byId("transactionCount").textContent = state.transactions.length.toString();
  byId("itemCount").textContent = state.items.length.toString();
}

function renderControls() {
  const select = byId("monthFilter");
  select.innerHTML = [
    `<option value="all">All months</option>`,
    ...state.months.map(
      (row) => `<option value="${row.month}">${monthLabel(row.month)}</option>`,
    ),
  ].join("");

  select.addEventListener("change", () => {
    state.month = select.value;
    render();
  });

  byId("searchInput").addEventListener("input", (event) => {
    state.search = event.target.value;
    render();
  });

  byId("resetButton").addEventListener("click", () => {
    state.month = "all";
    state.search = "";
    select.value = "all";
    byId("searchInput").value = "";
    render();
  });
}

function renderMonthlyBars() {
  const max = Math.max(...state.months.map((row) => toNumber(row.total)), 1);
  byId("rangeLabel").textContent =
    state.month === "all" ? "May 2025 to Jun 2026" : monthLabel(state.month);
  byId("monthlyBars").innerHTML = state.months
    .map((row) => {
      const active = state.month === "all" || state.month === row.month;
      const width = (toNumber(row.total) / max) * 100;
      return `
        <div class="bar-row" style="opacity:${active ? 1 : 0.32}">
          <span class="bar-label">${monthLabel(row.month)}</span>
          <span class="track"><span class="fill" style="width:${width}%"></span></span>
          <span class="bar-value">${money.format(toNumber(row.total))}</span>
        </div>
      `;
    })
    .join("");
}

function aggregateItems(items) {
  const totals = new Map();
  const counts = new Map();

  items.forEach((item) => {
    const key = item.description.trim() || "Unknown";
    totals.set(key, (totals.get(key) || 0) + toNumber(item.amount));
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  return { totals, counts };
}

function renderRanking(target, rows, valueFormatter) {
  byId(target).innerHTML =
    rows.length === 0
      ? `<p class="empty">No matching items</p>`
      : rows
          .map(
            ([name, value]) => `
              <div class="rank-item">
                <span class="rank-name">${name}</span>
                <span class="rank-meta">${valueFormatter(value)}</span>
              </div>
            `,
          )
          .join("");
}

function renderItemPanels() {
  const items = filteredItems();
  const { totals, counts } = aggregateItems(items);
  const topSpend = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topCount = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  renderRanking("topItems", topSpend, (value) => money.format(value));
  renderRanking("frequentItems", topCount, (value) => `${value} lines`);
}

function renderLedger() {
  const transactions = filteredTransactions();
  const itemsByTx = filteredItems().reduce((map, item) => {
    const list = map.get(item.transaction_id) || [];
    list.push(item);
    map.set(item.transaction_id, list);
    return map;
  }, new Map());

  const total = transactions.reduce((sum, tx) => sum + toNumber(tx.total), 0);
  byId("filteredTotal").textContent = `${transactions.length} transactions · ${money.format(total)}`;

  byId("ledger").innerHTML =
    transactions.length === 0
      ? `<p class="empty">No matching transactions</p>`
      : transactions
          .map((tx, index) => {
            const txItems = itemsByTx.get(tx.transaction_id) || [];
            return `
              <details class="transaction" ${index < 4 ? "open" : ""}>
                <summary>
                  <span class="date">${tx.date}</span>
                  <span class="receipt">${tx.receipt || tx.notes || "No receipt filename"}</span>
                  <span class="amount">${money.format(toNumber(tx.total))}</span>
                </summary>
                <div class="items">
                  ${
                    tx.notes
                      ? `<div class="item-line"><span>Note</span><span class="detail">${tx.notes}</span><span></span></div>`
                      : ""
                  }
                  ${txItems
                    .map(
                      (item) => `
                        <div class="item-line">
                          <span>${item.description}</span>
                          <span class="detail">${item.detail || item.notes || "No extra detail"}</span>
                          <span class="amount">${item.amount ? money.format(toNumber(item.amount)) : ""}</span>
                        </div>
                      `,
                    )
                    .join("")}
                </div>
              </details>
            `;
          })
          .join("");
}

function render() {
  renderMonthlyBars();
  renderItemPanels();
  renderLedger();
}

async function boot() {
  const [months, transactions, items] = await Promise.all([
    loadCsv("data/months.csv"),
    loadCsv("data/transactions.csv"),
    loadCsv("data/items.csv"),
  ]);

  state.months = months;
  state.transactions = transactions;
  state.items = items;

  renderSummary();
  renderControls();
  render();
}

boot().catch((error) => {
  document.body.innerHTML = `<main class="shell"><section class="panel"><h1>Load failed</h1><p>${error.message}</p></section></main>`;
});

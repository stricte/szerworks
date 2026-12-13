// ==========================================
// KONFIGURACJA LOKALNEGO WORKERA PDF.JS
// ==========================================
if (typeof window !== 'undefined' && window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
}

// ==========================================
// STAN APLIKACJI I DANE PRZYKŁADOWE
// ==========================================
const STORAGE_KEY = 'rsu_shareworks_analyzer_v1';
let chartInstance = null;
let currentLotsForChart = [];
let simCurveChartInstance = null;
let currentSimCurvePoints = [];
let chartGroupMode = 'lots';
let openLotsFilter = 'all';
let txTypeFilter = 'all';
let txSearchQuery = '';
let simMode = 'optimal';
let simThresholdPct = 0;
let simManualQty = 0;
let idCounter = 0;

const SAMPLE_TRANSACTIONS = [
    { id: 's1', date: '2025-02-15', type: 'VEST', qty: 20, price: 85.00, desc: 'RSU-GRANT-2024' },
    { id: 's2', date: '2025-05-15', type: 'VEST', qty: 25, price: 110.00, desc: 'RSU-GRANT-2024' },
    { id: 's3', date: '2025-08-15', type: 'VEST', qty: 30, price: 135.00, desc: 'RSU-GRANT-2025' },
    { id: 's4', date: '2025-10-10', type: 'SELL', qty: 30, price: 125.00, desc: 'Sprzedaż częściowa' },
    { id: 's5', date: '2025-11-15', type: 'VEST', qty: 25, price: 95.00, desc: 'RSU-GRANT-2025' },
    { id: 's6', date: '2026-02-15', type: 'VEST', qty: 20, price: 140.00, desc: 'RSU-GRANT-2025' },
    { id: 's7', date: '2026-04-05', type: 'SELL', qty: 10, price: 118.00, desc: 'Sprzedaż na wydatki' }
];

let state = {
    currentPrice: 125.00,
    usdPlnRate: 4.00,
    transactions: []
};

// ==========================================
// POMOCNICZE FUNKCJE FORMATOWANIA I UI
// ==========================================
function normalizeZero(val, eps = 0.005) {
    if (!Number.isFinite(val) || Math.abs(val) < eps) return 0;
    return val;
}

function formatNumberPL(val, maxFrac, minFrac = 0) {
    try {
        return val.toLocaleString('pl-PL', {
            minimumFractionDigits: minFrac,
            maximumFractionDigits: maxFrac,
            useGrouping: 'always'
        });
    } catch (_) {
        return val.toLocaleString('pl-PL', {
            minimumFractionDigits: minFrac,
            maximumFractionDigits: maxFrac,
            useGrouping: true
        });
    }
}

function formatUSD(val) {
    const v = normalizeZero(val);
    const sign = v < 0 ? '-' : '';
    return sign + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatSignedUSD(val) {
    const v = normalizeZero(val);
    return (v > 0 ? '+' : '') + formatUSD(v);
}

function formatPLN(val) {
    const v = normalizeZero(val);
    return formatNumberPL(v, 2, 2) + ' zł';
}

function formatSignedPLN(val) {
    const v = normalizeZero(val);
    return (v > 0 ? '+' : '') + formatPLN(v);
}

function formatQty(val) {
    if (!Number.isFinite(val) || Math.abs(val) < 1e-9) return '0';
    return formatNumberPL(Number(val.toFixed(6)), 6, 0);
}

function formatQtyCompact(val) {
    if (!Number.isFinite(val) || Math.abs(val) < 1e-9) return '0';
    if (Math.abs(val) < 0.01) return formatQty(val);
    return formatNumberPL(Number(val.toFixed(2)), 2, 0);
}

function isQtyRounded(val) {
    return Number.isFinite(val) && Math.abs(val) >= 0.01 && Math.abs(val - Number(val.toFixed(2))) > 1e-7;
}

function renderQtyHtml(val, suffix = '') {
    const compact = formatQtyCompact(val) + suffix;
    if (!isQtyRounded(val)) return escapeHtml(compact);
    return `<span class="qty-approx" title="Dokładnie: ${escapeHtml(formatQty(val) + suffix)}">${escapeHtml(compact)}</span>`;
}

function applyCompactQtyElement(el, val, suffix = '') {
    if (!el) return;
    if (isQtyRounded(val)) {
        el.title = `Dokładnie: ${formatQty(val)}${suffix}`;
        el.innerHTML = `${renderQtyHtml(val)}${escapeHtml(suffix)}`;
    } else {
        el.removeAttribute('title');
        el.textContent = formatQtyCompact(val) + suffix;
    }
}

function formatCompactAxisUSD(val) {
    const v = normalizeZero(val, 1e-6);
    const sign = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    if (abs >= 1_000_000) {
        return `${sign}$${Number((abs / 1_000_000).toFixed(1))}M`;
    }
    if (abs >= 1_000) {
        return `${sign}$${Number((abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1))}k`;
    }
    return `${sign}$${Math.round(abs)}`;
}

function formatPct(val) {
    const v = normalizeZero(val);
    const sign = v > 0 ? '+' : '';
    return sign + v.toFixed(2) + '%';
}

function pluralizePL(n, one, few, many) {
    const abs = Math.abs(Math.trunc(n));
    if (abs === 1) return one;
    const mod10 = abs % 10;
    const mod100 = abs % 100;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
}

function generateId() {
    idCounter += 1;
    return 'tx_' + Date.now() + '_' + idCounter + '_' + Math.random().toString(36).slice(2, 6);
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const bgClass = type === 'error' ? 'bg-rose-600' : (type === 'warning' ? 'bg-amber-600' : 'bg-slate-900');
    toast.className = `${bgClass} text-white text-xs sm:text-sm font-medium px-4 py-3 rounded-xl shadow-lg pointer-events-auto transition-all duration-300 opacity-0 translate-y-2`;
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => {
        toast.classList.remove('opacity-0', 'translate-y-2');
    });

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ==========================================
// ZAPIS / ODCZYT LOCALSTORAGE
// ==========================================
function saveState() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
        console.error('Błąd zapisu do localStorage:', e);
    }
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            state.currentPrice = typeof parsed.currentPrice === 'number' && parsed.currentPrice >= 0 ? parsed.currentPrice : 125.00;
            state.usdPlnRate = typeof parsed.usdPlnRate === 'number' && parsed.usdPlnRate >= 0 ? parsed.usdPlnRate : 4.00;
            state.transactions = Array.isArray(parsed.transactions) ? parsed.transactions : [];
        } else {
            // Pierwsze uruchomienie – ładujemy dane przykładowe
            state.transactions = JSON.parse(JSON.stringify(SAMPLE_TRANSACTIONS));
            saveState();
        }
    } catch (e) {
        console.error('Błąd odczytu localStorage:', e);
        state.transactions = JSON.parse(JSON.stringify(SAMPLE_TRANSACTIONS));
    }

    const priceInput = document.getElementById('current-price');
    const rateInput = document.getElementById('usd-pln-rate');
    if (priceInput) priceInput.value = state.currentPrice;
    if (rateInput) rateInput.value = state.usdPlnRate;
}

// Dodawanie z wykrywaniem duplikatów (uwzględniając opis/grant)
function mergeTransactions(newTxs) {
    const normDesc = (d) => String(d || '').trim().toLowerCase();
    let addedCount = 0;
    let skippedCount = 0;

    for (const tx of newTxs) {
        const exists = state.transactions.some(existing =>
            existing.date === tx.date &&
            existing.type === tx.type &&
            Math.abs(existing.qty - tx.qty) < 1e-9 &&
            Math.abs(existing.price - tx.price) < 1e-6 &&
            normDesc(existing.desc) === normDesc(tx.desc)
        );
        if (exists) {
            skippedCount++;
        } else {
            state.transactions.push(tx);
            addedCount++;
        }
    }
    return { addedCount, skippedCount };
}

// ==========================================
// SILNIK OBLICZENIOWY FIFO
// ==========================================
function calculateFIFO() {
    // Sortowanie chronologiczne; w tym samym dniu VEST przed SELL, z zachowaniem kolejności wpisów
    const sorted = state.transactions
        .map((tx, idx) => ({ ...tx, _idx: idx }))
        .sort((a, b) => {
            if (a.date !== b.date) return a.date.localeCompare(b.date);
            if (a.type !== b.type) return a.type === 'VEST' ? -1 : 1;
            return a._idx - b._idx;
        });

    const lots = [];
    const salesHistory = [];
    const warnings = [];

    for (const tx of sorted) {
        if (tx.type === 'VEST') {
            lots.push({
                id: tx.id,
                date: tx.date,
                desc: tx.desc || 'RSU Release',
                initialQty: tx.qty,
                remainingQty: tx.qty,
                fmv: tx.price
            });
        } else if (tx.type === 'SELL') {
            let qtyToSell = tx.qty;
            let totalFmvCost = 0;
            let matchedQty = 0;
            const consumedLots = [];

            for (const lot of lots) {
                if (qtyToSell <= 1e-9) break;
                if (lot.remainingQty <= 1e-9) continue;

                const take = Math.min(lot.remainingQty, qtyToSell);
                lot.remainingQty -= take;
                qtyToSell -= take;
                matchedQty += take;
                totalFmvCost += take * lot.fmv;
                consumedLots.push({ date: lot.date, qty: take, fmv: lot.fmv });
            }

            if (qtyToSell > 1e-6) {
                warnings.push(`Sprzedaż z dnia ${tx.date} (${formatQty(tx.qty)} szt.) przekracza liczbę dostępnych akcji o ${formatQty(qtyToSell)} szt.`);
            }

            const proceeds = tx.qty * tx.price;
            const avgFmv = matchedQty > 0 ? totalFmvCost / matchedQty : 0;
            const gainVsFmv = proceeds - totalFmvCost;
            const taxUsd = proceeds * 0.19;
            const taxPln = taxUsd * state.usdPlnRate;

            salesHistory.push({
                id: tx.id,
                date: tx.date,
                qty: tx.qty,
                salePrice: tx.price,
                proceeds,
                taxUsd,
                taxPln,
                avgFmv,
                totalFmvCost,
                matchedQty,
                consumedLots,
                gainVsFmv,
                unmatchedQty: qtyToSell > 1e-6 ? qtyToSell : 0
            });
        }
    }

    const openLots = lots.filter(l => l.remainingQty > 1e-6);
    return { openLots, salesHistory, sortedTransactions: sorted, warnings };
}

// ==========================================
// PLANER SPRZEDAŻY W OKIENKU (FIFO)
// ==========================================
function simulateFifoSale(openLots, qtyToSell, currentPrice, usdPlnRate = 0) {
    const lots = Array.isArray(openLots) ? openLots : [];
    const price = Number.isFinite(currentPrice) ? Math.max(0, currentPrice) : 0;
    const rate = Number.isFinite(usdPlnRate) ? Math.max(0, usdPlnRate) : 0;

    let totalSharesHeld = 0;
    for (const lot of lots) {
        totalSharesHeld += Math.max(0, Number(lot.remainingQty) || 0);
    }

    const rawQty = Number.isFinite(qtyToSell) ? Math.max(0, qtyToSell) : 0;
    const soldQty = Math.min(rawQty, totalSharesHeld);
    let remainingToSell = soldQty;

    let proceeds = 0;
    let costBasis = 0;
    let fullLotsCount = 0;
    let partialLot = null;
    let losingLotsCount = 0;
    let losingLotsLossUsd = 0;
    let remainingShares = 0;
    let remainingLotsCount = 0;
    let remainingValueUsd = 0;
    let remainingCostBasis = 0;
    const consumedLots = [];
    const soldByLotId = {};

    for (const lot of lots) {
        const lotQty = Math.max(0, Number(lot.remainingQty) || 0);
        if (lotQty <= 1e-9) continue;
        const fmv = Math.max(0, Number(lot.fmv) || 0);
        const take = remainingToSell > 1e-9 ? Math.min(lotQty, remainingToSell) : 0;
        const left = Math.max(0, lotQty - take);

        if (take > 1e-9) {
            const isPartial = take < lotQty - 1e-7;
            const lotProceeds = take * price;
            const lotCost = take * fmv;
            const lotGainUsd = lotProceeds - lotCost;
            const lotGainPct = lotCost > 0 ? (lotGainUsd / lotCost) * 100 : 0;
            const isProfit = lotGainUsd >= -1e-6;

            proceeds += lotProceeds;
            costBasis += lotCost;
            remainingToSell -= take;

            const entry = {
                id: lot.id,
                date: lot.date,
                desc: lot.desc || 'RSU Release',
                qty: take,
                lotQty,
                fmv,
                isPartial,
                proceeds: lotProceeds,
                costBasis: lotCost,
                gainUsd: lotGainUsd,
                gainPct: lotGainPct,
                isProfit
            };
            consumedLots.push(entry);
            if (lot.id !== undefined && lot.id !== null) {
                soldByLotId[lot.id] = {
                    qty: take,
                    isPartial,
                    gainUsd: lotGainUsd,
                    gainPct: lotGainPct,
                    isProfit
                };
            }
            if (isPartial) {
                partialLot = entry;
            } else {
                fullLotsCount++;
            }
            if (!isProfit) {
                losingLotsCount++;
                losingLotsLossUsd += Math.abs(lotGainUsd);
            }
        }

        if (left > 1e-6) {
            remainingShares += left;
            remainingLotsCount++;
            remainingValueUsd += left * price;
            remainingCostBasis += left * fmv;
        }
    }

    let trailingLossQty = 0;
    let trailingLossUsd = 0;
    for (let i = consumedLots.length - 1; i >= 0; i--) {
        if (!consumedLots[i].isProfit) {
            trailingLossQty += consumedLots[i].qty;
            trailingLossUsd += Math.abs(consumedLots[i].gainUsd);
        } else {
            break;
        }
    }

    const gainUsd = proceeds - costBasis;
    const gainPct = costBasis > 0 ? (gainUsd / costBasis) * 100 : 0;
    const avgFmv = soldQty > 1e-9 ? costBasis / soldQty : 0;
    const taxUsd = proceeds * 0.19;
    const taxPln = taxUsd * rate;
    const netProceedsUsd = proceeds - taxUsd;
    const netProceedsPln = netProceedsUsd * rate;

    return {
        totalSharesHeld,
        soldQty,
        proceeds,
        costBasis,
        gainUsd,
        gainPct,
        avgFmv,
        taxUsd,
        taxPln,
        netProceedsUsd,
        netProceedsPln,
        consumedLots,
        soldByLotId,
        fullLotsCount,
        partialLot,
        losingLotsCount,
        losingLotsLossUsd,
        trailingLossQty,
        trailingLossUsd,
        remainingShares,
        remainingLotsCount,
        remainingValueUsd,
        remainingGainUsd: remainingValueUsd - remainingCostBasis,
        firstDate: consumedLots.length ? consumedLots[0].date : null,
        lastDate: consumedLots.length ? consumedLots[consumedLots.length - 1].date : null
    };
}

function findOptimalFifoSale(openLots, currentPrice, minGainPct = 0, usdPlnRate = 0) {
    const lots = Array.isArray(openLots) ? openLots : [];
    const price = Number.isFinite(currentPrice) ? Math.max(0, currentPrice) : 0;
    const thresholdPct = Math.max(0, Number(minGainPct) || 0);
    const t = thresholdPct / 100;

    let cumQty = 0;
    let cumProceeds = 0;
    let cumCost = 0;
    let bestQty = 0;
    let bestSurplus = 0;

    for (const lot of lots) {
        const lotQty = Math.max(0, Number(lot.remainingQty) || 0);
        if (lotQty <= 1e-9) continue;
        const fmv = Math.max(0, Number(lot.fmv) || 0);
        cumQty += lotQty;
        cumProceeds += lotQty * price;
        cumCost += lotQty * fmv;

        const surplus = cumProceeds - (1 + t) * cumCost;
        if (surplus > bestSurplus + 1e-9 || (Math.abs(surplus - bestSurplus) <= 1e-9 && surplus >= -1e-9 && cumQty > bestQty)) {
            bestSurplus = surplus;
            bestQty = cumQty;
        }
    }

    return {
        thresholdPct,
        ...simulateFifoSale(lots, bestQty, price, usdPlnRate)
    };
}

function calculateProfitSkimSale(openLots, currentPrice, variant = 'gross', usdPlnRate = 0) {
    const lots = Array.isArray(openLots) ? openLots : [];
    const price = Number.isFinite(currentPrice) ? Math.max(0, currentPrice) : 0;
    const mode = variant === 'net' ? 'net' : 'gross';

    let totalSharesHeld = 0;
    let totalCostBasis = 0;
    for (const lot of lots) {
        const lotQty = Math.max(0, Number(lot.remainingQty) || 0);
        if (lotQty <= 1e-9) continue;
        const fmv = Math.max(0, Number(lot.fmv) || 0);
        totalSharesHeld += lotQty;
        totalCostBasis += lotQty * fmv;
    }

    const totalCurrentVal = totalSharesHeld * price;
    const unrealizedGainUsd = totalCurrentVal - totalCostBasis;
    const available = price > 1e-9 && totalSharesHeld > 1e-9 && unrealizedGainUsd > 1e-6;

    let rawTargetQty = 0;
    let targetQty = 0;
    let cappedAtTotal = false;

    if (available) {
        rawTargetQty = mode === 'net'
            ? unrealizedGainUsd / (0.81 * price)
            : unrealizedGainUsd / price;
        cappedAtTotal = rawTargetQty > totalSharesHeld + 1e-6;
        targetQty = Math.min(totalSharesHeld, rawTargetQty);
    }

    return {
        variant: mode,
        available,
        cappedAtTotal,
        unrealizedGainUsd,
        totalCostBasis,
        ...simulateFifoSale(lots, targetQty, price, usdPlnRate)
    };
}

function buildFifoCurvePoints(openLots, currentPrice, usdPlnRate = 0) {
    const lots = Array.isArray(openLots) ? openLots : [];
    const price = Number.isFinite(currentPrice) ? Math.max(0, currentPrice) : 0;
    const rate = Number.isFinite(usdPlnRate) ? Math.max(0, usdPlnRate) : 0;

    const points = [{
        x: 0,
        y: 0,
        lotCount: 0,
        date: null,
        desc: null,
        avgFmv: 0,
        gainPct: 0,
        lastLotGainPct: 0,
        netProceedsUsd: 0,
        netProceedsPln: 0
    }];

    let cumQty = 0;
    let cumProceeds = 0;
    let cumCost = 0;
    let lotCount = 0;

    for (const lot of lots) {
        const lotQty = Math.max(0, Number(lot.remainingQty) || 0);
        if (lotQty <= 1e-9) continue;
        const fmv = Math.max(0, Number(lot.fmv) || 0);
        cumQty += lotQty;
        cumProceeds += lotQty * price;
        cumCost += lotQty * fmv;
        lotCount += 1;

        const gainUsd = cumProceeds - cumCost;
        const avgFmv = cumQty > 0 ? cumCost / cumQty : 0;
        const gainPct = cumCost > 0 ? (gainUsd / cumCost) * 100 : 0;
        const lastLotGainPct = fmv > 0 ? ((price - fmv) / fmv) * 100 : 0;
        const netProceedsUsd = cumProceeds * 0.81;
        const netProceedsPln = netProceedsUsd * rate;

        points.push({
            x: Number(cumQty.toFixed(6)),
            y: Number(gainUsd.toFixed(2)),
            lotCount,
            date: lot.date || null,
            desc: lot.desc || 'RSU Release',
            avgFmv,
            gainPct,
            lastLotGainPct,
            netProceedsUsd,
            netProceedsPln
        });
    }

    return points;
}

// ==========================================
// RENDEROWANIE INTERFEJSU
// ==========================================
function render() {
    const { openLots, salesHistory, sortedTransactions, warnings } = calculateFIFO();
    const currentPrice = state.currentPrice || 0;
    const usdPlnRate = state.usdPlnRate || 0;

    // 1. Ostrzeżenia FIFO
    const warnBox = document.getElementById('fifo-warning');
    if (warnings.length > 0) {
        warnBox.classList.remove('hidden');
        document.getElementById('fifo-warning-text').textContent = warnings.join(' ');
    } else {
        warnBox.classList.add('hidden');
    }

    // 2. Obliczenia KPI
    let totalSharesHeld = 0;
    let totalCurrentVal = 0;
    let totalCostBasis = 0;
    let profitShares = 0, profitVal = 0, profitLotsCount = 0;
    let lossShares = 0, lossVal = 0, lossLotsCount = 0;

    const enrichedOpenLots = openLots.map(lot => {
        const currentVal = lot.remainingQty * currentPrice;
        const costBasis = lot.remainingQty * lot.fmv;
        const gainUsd = currentVal - costBasis;
        const gainPct = costBasis > 0 ? (gainUsd / costBasis) * 100 : 0;
        const isProfit = gainUsd >= -1e-6;

        totalSharesHeld += lot.remainingQty;
        totalCurrentVal += currentVal;
        totalCostBasis += costBasis;

        if (isProfit) {
            profitShares += lot.remainingQty;
            profitVal += currentVal;
            profitLotsCount++;
        } else {
            lossShares += lot.remainingQty;
            lossVal += currentVal;
            lossLotsCount++;
        }

        return { ...lot, currentVal, costBasis, gainUsd, gainPct, isProfit };
    });

    const totalUnrealizedUsd = totalCurrentVal - totalCostBasis;
    const totalUnrealizedPct = totalCostBasis > 0 ? (totalUnrealizedUsd / totalCostBasis) * 100 : 0;

    let totalSoldShares = 0;
    let totalProceeds = 0;
    let totalRealizedVsFmv = 0;
    let totalTaxUsd = 0;
    let totalTaxPln = 0;
    let totalMatchedQty = 0;
    let totalMatchedFmvCost = 0;

    for (const s of salesHistory) {
        totalSoldShares += s.qty;
        totalProceeds += s.proceeds;
        totalRealizedVsFmv += s.gainVsFmv;
        totalTaxUsd += s.taxUsd;
        totalTaxPln += s.taxPln;
        totalMatchedQty += s.matchedQty;
        totalMatchedFmvCost += s.totalFmvCost;
    }

    // Aktualizacja kart KPI
    document.getElementById('kpi-open-lots-count').textContent =
        `${enrichedOpenLots.length} ${pluralizePL(enrichedOpenLots.length, 'lot', 'loty', 'lotów')}`;
    applyCompactQtyElement(document.getElementById('kpi-shares-held'), totalSharesHeld, ' szt.');
    document.getElementById('kpi-current-value').textContent = formatUSD(totalCurrentVal);
    document.getElementById('kpi-current-value-pln').textContent = formatPLN(totalCurrentVal * usdPlnRate);

    const unrealEl = document.getElementById('kpi-unrealized-usd');
    const unrealBadge = document.getElementById('kpi-unrealized-pct-badge');
    const normalizedUnreal = normalizeZero(totalUnrealizedUsd);
    unrealEl.textContent = formatSignedUSD(totalUnrealizedUsd);
    unrealEl.className = `kpi-value ${normalizedUnreal >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;
    unrealBadge.textContent = formatPct(totalUnrealizedPct);
    unrealBadge.className = `kpi-pill ${normalizedUnreal >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`;
    document.getElementById('kpi-unrealized-pln').textContent = formatSignedPLN(totalUnrealizedUsd * usdPlnRate);
    document.getElementById('kpi-cost-basis').textContent = formatUSD(totalCostBasis);

    const profitRatio = totalSharesHeld > 0 ? (profitShares / totalSharesHeld) * 100 : 0;
    const lossRatio = totalSharesHeld > 0 ? (lossShares / totalSharesHeld) * 100 : 0;

    const splitLotsEl = document.getElementById('kpi-split-lots-count');
    if (splitLotsEl) splitLotsEl.textContent = `${profitLotsCount}+ / ${lossLotsCount}−`;
    const profitPctEl = document.getElementById('kpi-profit-pct');
    if (profitPctEl) profitPctEl.textContent = `${totalSharesHeld > 0 ? Math.round(profitRatio) : 0}%`;
    const lossPctEl = document.getElementById('kpi-loss-pct');
    if (lossPctEl) lossPctEl.textContent = `${totalSharesHeld > 0 ? Math.round(lossRatio) : 0}%`;

    applyCompactQtyElement(document.getElementById('kpi-profit-shares'), profitShares, ' szt.');
    document.getElementById('kpi-profit-val').textContent = formatUSD(profitVal);
    applyCompactQtyElement(document.getElementById('kpi-loss-shares'), lossShares, ' szt.');
    document.getElementById('kpi-loss-val').textContent = formatUSD(lossVal);

    document.getElementById('kpi-split-profit-bar').style.width = `${profitRatio.toFixed(2)}%`;
    document.getElementById('kpi-split-loss-bar').style.width = `${lossRatio.toFixed(2)}%`;

    applyCompactQtyElement(document.getElementById('kpi-sold-shares'), totalSoldShares, ' szt.');
    document.getElementById('kpi-realized-proceeds').textContent = formatUSD(totalProceeds);
    const relFmvEl = document.getElementById('kpi-realized-vs-fmv');
    relFmvEl.textContent = formatSignedUSD(totalRealizedVsFmv);
    relFmvEl.className = normalizeZero(totalRealizedVsFmv) >= 0 ? 'text-emerald-600' : 'text-rose-600';
    document.getElementById('kpi-tax-usd').textContent = formatUSD(totalTaxUsd);
    document.getElementById('kpi-tax-pln').textContent = formatPLN(totalTaxPln);

    // 2b. Obliczenia Planera sprzedaży w okienku (FIFO)
    const peakSale = findOptimalFifoSale(enrichedOpenLots, currentPrice, 0, usdPlnRate);
    const skimGross = calculateProfitSkimSale(enrichedOpenLots, currentPrice, 'gross', usdPlnRate);
    const skimNet = calculateProfitSkimSale(enrichedOpenLots, currentPrice, 'net', usdPlnRate);
    let simQty = 0;
    if (enrichedOpenLots.length > 0) {
        if (simMode === 'optimal') {
            simQty = findOptimalFifoSale(enrichedOpenLots, currentPrice, simThresholdPct, usdPlnRate).soldQty;
        } else if (simMode === 'skim-gross') {
            simQty = skimGross.soldQty;
        } else if (simMode === 'skim-net') {
            simQty = skimNet.soldQty;
        } else {
            simQty = Math.max(0, Math.min(simManualQty, totalSharesHeld));
            simManualQty = simQty;
        }
    }
    const simResult = simulateFifoSale(enrichedOpenLots, simQty, currentPrice, usdPlnRate);

    // 3. Tabela 1: Otwarte loty
    const filterAllBtn = document.getElementById('filter-lots-all');
    const filterProfitBtn = document.getElementById('filter-lots-profit');
    const filterLossBtn = document.getElementById('filter-lots-loss');
    if (filterAllBtn) filterAllBtn.textContent = `Wszystkie (${enrichedOpenLots.length})`;
    if (filterProfitBtn) filterProfitBtn.textContent = `Na plusie (${profitLotsCount})`;
    if (filterLossBtn) filterLossBtn.textContent = `Na minusie (${lossLotsCount})`;

    const displayedLots = enrichedOpenLots.filter(lot => {
        if (openLotsFilter === 'profit') return lot.isProfit;
        if (openLotsFilter === 'loss') return !lot.isProfit;
        return true;
    });

    const openLotsBody = document.getElementById('table-open-lots');
    const openLotsFoot = document.getElementById('tfoot-open-lots');
    if (enrichedOpenLots.length === 0) {
        openLotsBody.innerHTML = `<tr><td colspan="9" class="px-5 py-8 text-center text-slate-500">Brak otwartych lotów. Wgraj PDF lub dodaj vesting.</td></tr>`;
        openLotsFoot.innerHTML = '';
    } else if (displayedLots.length === 0) {
        openLotsBody.innerHTML = `<tr><td colspan="9" class="px-5 py-8 text-center text-slate-500">Brak lotów spełniających wybrany filtr.</td></tr>`;
        openLotsFoot.innerHTML = '';
    } else {
        openLotsBody.innerHTML = displayedLots.map(lot => {
            const simInfo = lot.id !== undefined && lot.id !== null ? simResult.soldByLotId[lot.id] : null;
            const simRowClass = simInfo ? (simInfo.isPartial ? 'row-sim-partial' : 'row-sim-full') : '';
            const simTagHtml = simInfo
                ? (simInfo.isPartial
                    ? `<span class="sim-lot-tag sim-lot-tag--partial" title="Planer FIFO zakłada sprzedaż ${escapeHtml(formatQty(simInfo.qty))} szt. z tego lotu">FIFO: ${escapeHtml(formatQtyCompact(simInfo.qty))}</span>`
                    : `<span class="sim-lot-tag" title="Cały lot ujęty w bieżącej symulacji sprzedaży FIFO">FIFO</span>`)
                : '';
            return `
            <tr class="transition ${simRowClass}">
                <td class="font-medium text-slate-900 whitespace-nowrap tabular-nums">${lot.date}${simTagHtml}</td>
                <td class="cell-desc text-slate-600" title="${escapeHtml(lot.desc)}">${escapeHtml(lot.desc)}</td>
                <td class="cell-num text-slate-500">${renderQtyHtml(lot.initialQty)}</td>
                <td class="cell-num font-semibold text-slate-900">${renderQtyHtml(lot.remainingQty)}</td>
                <td class="cell-num text-slate-700">${formatUSD(lot.fmv)}</td>
                <td class="cell-num font-medium text-slate-900">${formatUSD(lot.currentVal)}</td>
                <td class="cell-num font-semibold ${lot.isProfit ? 'text-emerald-600' : 'text-rose-600'}">
                    ${formatSignedUSD(lot.gainUsd)}
                </td>
                <td class="cell-num font-medium ${lot.isProfit ? 'text-emerald-600' : 'text-rose-600'}">
                    ${formatPct(lot.gainPct)}
                </td>
                <td class="text-center whitespace-nowrap">
                    <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${lot.isProfit ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">
                        ${lot.isProfit ? 'Na plusie' : 'Na minusie'}
                    </span>
                </td>
            </tr>
        `;
        }).join('');

        let footInitial = 0, footRemaining = 0, footCurrentVal = 0, footCostBasis = 0;
        for (const lot of displayedLots) {
            footInitial += lot.initialQty;
            footRemaining += lot.remainingQty;
            footCurrentVal += lot.currentVal;
            footCostBasis += lot.costBasis;
        }
        const footGainUsd = footCurrentVal - footCostBasis;
        const footGainPct = footCostBasis > 0 ? (footGainUsd / footCostBasis) * 100 : 0;
        const weightedAvgFmv = footRemaining > 0 ? footCostBasis / footRemaining : 0;
        const totalGainPositive = normalizeZero(footGainUsd) >= 0;
        openLotsFoot.innerHTML = `
            <tr>
                <td colspan="2" class="text-slate-700">Razem (${displayedLots.length} ${pluralizePL(displayedLots.length, 'lot', 'loty', 'lotów')})</td>
                <td class="cell-num text-slate-500">${renderQtyHtml(footInitial)}</td>
                <td class="cell-num text-slate-900">${renderQtyHtml(footRemaining)}</td>
                <td class="cell-num text-slate-600" title="Średnia ważona cena FMV">śr. ${formatUSD(weightedAvgFmv)}</td>
                <td class="cell-num text-slate-900">${formatUSD(footCurrentVal)}</td>
                <td class="cell-num ${totalGainPositive ? 'text-emerald-600' : 'text-rose-600'}">${formatSignedUSD(footGainUsd)}</td>
                <td class="cell-num ${totalGainPositive ? 'text-emerald-600' : 'text-rose-600'}">${formatPct(footGainPct)}</td>
                <td></td>
            </tr>
        `;
    }

    // 4. Tabela 2: Historia sprzedaży
    const salesBody = document.getElementById('table-sales-history');
    const salesFoot = document.getElementById('tfoot-sales-history');
    if (salesHistory.length === 0) {
        salesBody.innerHTML = `<tr><td colspan="7" class="px-5 py-8 text-center text-slate-500">Brak zarejestrowanych sprzedaży.</td></tr>`;
        salesFoot.innerHTML = '';
    } else {
        salesBody.innerHTML = salesHistory.map(s => {
            let lotsSummaryHtml = '';
            if (s.consumedLots.length === 0) {
                lotsSummaryHtml = '<div class="text-[11px] text-slate-500 mt-0.5">brak dopasowanych lotów</div>';
            } else if (s.consumedLots.length <= 2) {
                const text = s.consumedLots.map(c => `${c.date} (${formatQtyCompact(c.qty)})`).join(', ');
                lotsSummaryHtml = `<div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(text)}</div>`;
            } else {
                const firstDate = s.consumedLots[0].date;
                const lastDate = s.consumedLots[s.consumedLots.length - 1].date;
                const detailsItems = s.consumedLots.map(c =>
                    `<div>${escapeHtml(c.date)}: ${renderQtyHtml(c.qty, ' szt.')} @ ${formatUSD(c.fmv)}</div>`
                ).join('');
                lotsSummaryHtml = `<details class="lots-details"><summary>Zdjęto ${s.consumedLots.length} lotów (${firstDate} – ${lastDate}) ▾</summary><div class="lots-details-list tabular-nums">${detailsItems}</div></details>`;
            }
            const unmatchedBadge = s.unmatchedQty > 0
                ? `<span class="mt-1 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200">brak pokrycia: ${renderQtyHtml(s.unmatchedQty, ' szt.')}</span>`
                : '';
            return `
                <tr class="transition">
                    <td class="font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        <div>${s.date}</div>
                        ${unmatchedBadge}
                    </td>
                    <td class="cell-num font-semibold text-slate-900">${renderQtyHtml(s.qty)}</td>
                    <td class="cell-num text-slate-700">${formatUSD(s.salePrice)}</td>
                    <td class="cell-num font-semibold text-slate-900">${formatUSD(s.proceeds)}</td>
                    <td class="cell-num whitespace-nowrap">
                        <span class="font-semibold text-slate-900">${formatUSD(s.taxUsd)}</span>
                        <span class="text-xs text-slate-500 block">${formatPLN(s.taxPln)}</span>
                    </td>
                    <td class="cell-num text-slate-600">
                        <div>${s.matchedQty > 0 ? formatUSD(s.avgFmv) : '—'}</div>
                        ${lotsSummaryHtml}
                    </td>
                    <td class="cell-num font-semibold ${normalizeZero(s.gainVsFmv) >= 0 ? 'text-emerald-600' : 'text-rose-600'}">
                        ${formatSignedUSD(s.gainVsFmv)}
                    </td>
                </tr>
            `;
        }).join('');

        const avgSalePrice = totalSoldShares > 0 ? totalProceeds / totalSoldShares : 0;
        const avgMatchedFmv = totalMatchedQty > 0 ? totalMatchedFmvCost / totalMatchedQty : 0;
        const totalRealizedPositive = normalizeZero(totalRealizedVsFmv) >= 0;
        salesFoot.innerHTML = `
            <tr>
                <td class="text-slate-700">Razem (${salesHistory.length})</td>
                <td class="cell-num text-slate-900">${renderQtyHtml(totalSoldShares)}</td>
                <td class="cell-num text-slate-600">śr. ${formatUSD(avgSalePrice)}</td>
                <td class="cell-num text-slate-900">${formatUSD(totalProceeds)}</td>
                <td class="cell-num whitespace-nowrap">
                    <span class="text-slate-900">${formatUSD(totalTaxUsd)}</span>
                    <span class="text-xs font-medium text-slate-500 block">${formatPLN(totalTaxPln)}</span>
                </td>
                <td class="cell-num text-slate-600">${totalMatchedQty > 0 ? 'śr. ' + formatUSD(avgMatchedFmv) : '—'}</td>
                <td class="cell-num ${totalRealizedPositive ? 'text-emerald-600' : 'text-rose-600'}">${formatSignedUSD(totalRealizedVsFmv)}</td>
            </tr>
        `;
    }

    // 5. Tabela 3: Wszystkie transakcje
    document.getElementById('total-tx-count').textContent =
        `${sortedTransactions.length} ${pluralizePL(sortedTransactions.length, 'wpis', 'wpisy', 'wpisów')}`;

    const needle = txSearchQuery.trim().toLowerCase();
    const filteredTx = sortedTransactions.filter(tx => {
        if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
        if (needle) {
            const hay = `${tx.date} ${tx.type} ${tx.desc || ''}`.toLowerCase();
            if (!hay.includes(needle)) return false;
        }
        return true;
    });

    const allTxBody = document.getElementById('table-all-tx');
    if (sortedTransactions.length === 0) {
        allTxBody.innerHTML = `<tr><td colspan="7" class="px-5 py-8 text-center text-slate-500">Lista transakcji jest pusta.</td></tr>`;
    } else if (filteredTx.length === 0) {
        allTxBody.innerHTML = `<tr><td colspan="7" class="px-5 py-8 text-center text-slate-500">Brak transakcji pasujących do filtra.</td></tr>`;
    } else {
        allTxBody.innerHTML = filteredTx.map(tx => `
            <tr class="transition">
                <td class="font-medium text-slate-900 whitespace-nowrap tabular-nums">${tx.date}</td>
                <td>
                    <span class="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${tx.type === 'VEST' ? 'bg-blue-50 text-blue-700' : 'bg-purple-50 text-purple-700'}">
                        ${tx.type === 'VEST' ? 'Vesting' : 'Sprzedaż'}
                    </span>
                </td>
                <td class="cell-desc text-slate-600" title="${escapeHtml(tx.desc || '-')}">${escapeHtml(tx.desc || '-')}</td>
                <td class="cell-num font-medium text-slate-900">${formatQty(tx.qty)}</td>
                <td class="cell-num text-slate-700">${formatUSD(tx.price)}</td>
                <td class="cell-num font-medium text-slate-900">${formatUSD(tx.qty * tx.price)}</td>
                <td class="text-center whitespace-nowrap">
                    <button type="button" data-delete-id="${escapeHtml(tx.id)}" class="text-xs font-medium text-rose-600 hover:text-rose-800 hover:underline">
                        Usuń
                    </button>
                </td>
            </tr>
        `).join('');
    }

    // 6. Podsumowanie wykresu i Chart.js
    const chartSummaryEl = document.getElementById('chart-summary');
    if (chartSummaryEl) {
        if (enrichedOpenLots.length === 0) {
            chartSummaryEl.textContent = 'Porównanie aktualnej ceny akcji z ceną vestingu (FMV) dla każdej pozostałej partii';
        } else {
            chartSummaryEl.textContent = `${enrichedOpenLots.length} ${pluralizePL(enrichedOpenLots.length, 'otwarty lot', 'otwarte loty', 'otwartych lotów')} · ${profitLotsCount} na plusie · ${lossLotsCount} na minusie`;
        }
    }
    renderChart(enrichedOpenLots, currentPrice);
    renderSalePlanner(enrichedOpenLots, currentPrice, usdPlnRate, peakSale, simResult, skimGross, skimNet);
}

function buildChartSeries(openLots, mode = 'lots') {
    if (!Array.isArray(openLots) || openLots.length === 0) {
        return { labels: ['Brak danych'], data: [0], items: [] };
    }

    let items;
    if (mode === 'quarters' || mode === 'years') {
        const groups = new Map();
        for (const lot of openLots) {
            const year = String(lot.date || '').slice(0, 4);
            const month = parseInt(String(lot.date || '').slice(5, 7), 10) || 1;
            const key = mode === 'quarters' ? `${year} Q${Math.floor((month - 1) / 3) + 1}` : year;
            if (!groups.has(key)) {
                groups.set(key, {
                    label: key,
                    remainingQty: 0,
                    costBasis: 0,
                    currentVal: 0,
                    gainUsd: 0,
                    lotCount: 0
                });
            }
            const g = groups.get(key);
            g.remainingQty += lot.remainingQty;
            g.costBasis += lot.costBasis;
            g.currentVal += lot.currentVal;
            g.gainUsd += lot.gainUsd;
            g.lotCount += 1;
        }
        items = Array.from(groups.values()).map(g => ({
            ...g,
            title: `${g.label} (${g.lotCount} ${pluralizePL(g.lotCount, 'lot', 'loty', 'lotów')})`,
            gainPct: g.costBasis > 0 ? (g.gainUsd / g.costBasis) * 100 : 0,
            isProfit: g.gainUsd >= -1e-6
        }));
    } else {
        items = openLots.map(l => ({
            label: l.date,
            title: `${l.date} • ${l.desc}`,
            remainingQty: l.remainingQty,
            costBasis: l.costBasis,
            currentVal: l.currentVal,
            gainUsd: l.gainUsd,
            gainPct: l.gainPct,
            isProfit: l.isProfit,
            lotCount: 1
        }));
    }

    return {
        labels: items.map(i => i.label),
        data: items.map(i => Number(i.gainUsd.toFixed(2))),
        items
    };
}

function renderChart(openLots, currentPrice) {
    const canvas = document.getElementById('lots-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    const ctx = canvas.getContext('2d');

    const series = buildChartSeries(openLots, chartGroupMode);
    currentLotsForChart = series.items;

    const isDense = series.items.length > 20;
    const bgColors = series.items.length
        ? series.items.map(i => i.isProfit ? 'rgba(16, 185, 129, 0.88)' : 'rgba(244, 63, 94, 0.88)')
        : ['rgba(203, 213, 225, 0.5)'];
    const hoverBgColors = series.items.length
        ? series.items.map(i => i.isProfit ? 'rgba(5, 150, 105, 1)' : 'rgba(225, 29, 72, 1)')
        : ['rgba(203, 213, 225, 0.7)'];
    const borderRadius = isDense ? 3 : 6;
    const maxBarThickness = isDense ? 24 : 48;

    const xTickCallback = function(value) {
        const raw = this.getLabelForValue(value);
        if (chartGroupMode === 'lots' && currentLotsForChart.length > 14 && typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
            return raw.slice(0, 7);
        }
        return raw;
    };

    if (chartInstance) {
        chartInstance.data.labels = series.labels;
        chartInstance.data.datasets[0].data = series.data;
        chartInstance.data.datasets[0].backgroundColor = bgColors;
        chartInstance.data.datasets[0].hoverBackgroundColor = hoverBgColors;
        chartInstance.data.datasets[0].borderRadius = borderRadius;
        chartInstance.data.datasets[0].maxBarThickness = maxBarThickness;
        chartInstance.options.scales.x.ticks.callback = xTickCallback;
        chartInstance.update('none');
        return;
    }

    chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: series.labels,
            datasets: [{
                label: 'Zysk / Strata (USD)',
                data: series.data,
                backgroundColor: bgColors,
                hoverBackgroundColor: hoverBgColors,
                borderWidth: 0,
                borderRadius,
                maxBarThickness
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    padding: 12,
                    cornerRadius: 10,
                    displayColors: false,
                    callbacks: {
                        title: function(items) {
                            if (!items.length) return '';
                            const item = currentLotsForChart[items[0].dataIndex];
                            return item ? item.title : items[0].label;
                        },
                        label: function(context) {
                            const item = currentLotsForChart[context.dataIndex];
                            if (!item) return 'Brak otwartych lotów';
                            const avgFmv = item.remainingQty > 0 ? item.costBasis / item.remainingQty : 0;
                            const rate = state.usdPlnRate || 0;
                            const fmvLabel = item.lotCount > 1 ? 'Śr. FMV' : 'FMV';
                            return [
                                `Ilość: ${formatQty(item.remainingQty)} szt.`,
                                `${fmvLabel} → Teraz: ${formatUSD(avgFmv)} → ${formatUSD(state.currentPrice || 0)}`,
                                `Wynik: ${formatSignedUSD(item.gainUsd)} (${formatPct(item.gainPct)})`,
                                `W PLN: ${formatSignedPLN(item.gainUsd * rate)}`
                            ];
                        }
                    }
                }
            },
            scales: {
                y: {
                    grid: {
                        color: (context) => (context.tick && context.tick.value === 0 ? '#94a3b8' : '#f1f5f9'),
                        lineWidth: (context) => (context.tick && context.tick.value === 0 ? 1.5 : 1)
                    },
                    ticks: {
                        color: '#64748b',
                        font: { family: "'Inter', system-ui, -apple-system, sans-serif", size: 11 },
                        callback: value => formatCompactAxisUSD(value)
                    }
                },
                x: {
                    grid: { display: false },
                    ticks: {
                        color: '#64748b',
                        font: { family: "'Inter', system-ui, -apple-system, sans-serif", size: 11 },
                        autoSkip: true,
                        autoSkipPadding: 14,
                        maxTicksLimit: 10,
                        maxRotation: 0,
                        minRotation: 0,
                        callback: xTickCallback
                    }
                }
            }
        }
    });
}

function renderSalePlanner(openLots, currentPrice, usdPlnRate, peakSale, simResult, skimGross, skimNet) {
    const section = document.getElementById('section-sale-planner');
    if (!section) return;

    const totalSharesHeld = simResult.totalSharesHeld;
    const subtitleEl = document.getElementById('sim-subtitle');
    if (subtitleEl) {
        subtitleEl.textContent = openLots.length === 0
            ? 'Wgraj PDF lub dodaj vesting, aby zasymulować sprzedaż podczas okienka'
            : `Symulacja dla ceny ${formatUSD(currentPrice)} i kursu ${formatNumberPL(usdPlnRate, 2, 2)} zł/USD (bez modyfikacji portfela)`;
    }

    document.querySelectorAll('[data-sim-preset]').forEach(btn => {
        const presetVal = Number(btn.dataset.simPreset);
        const active = simMode === 'optimal' && Math.abs(simThresholdPct - presetVal) < 1e-9;
        btn.classList.toggle('is-active', active);
    });

    document.querySelectorAll('[data-sim-skim]').forEach(btn => {
        const active = simMode === ('skim-' + btn.dataset.simSkim);
        btn.classList.toggle('is-active', active);
        btn.disabled = openLots.length === 0;
    });

    const thresholdInput = document.getElementById('sim-threshold-input');
    if (thresholdInput && document.activeElement !== thresholdInput) {
        thresholdInput.value = Number(simThresholdPct.toFixed(2));
    }

    const slider = document.getElementById('sim-qty-slider');
    const qtyInput = document.getElementById('sim-qty-input');
    if (slider) {
        slider.max = totalSharesHeld > 0 ? String(totalSharesHeld) : '0';
        slider.disabled = totalSharesHeld <= 1e-9;
        slider.value = String(simResult.soldQty);
    }
    if (qtyInput) {
        qtyInput.max = totalSharesHeld > 0 ? String(totalSharesHeld) : '0';
        qtyInput.disabled = totalSharesHeld <= 1e-9;
        if (document.activeElement !== qtyInput) {
            qtyInput.value = totalSharesHeld > 0 ? String(Number(simResult.soldQty.toFixed(6))) : '0';
        }
    }

    const sharePct = totalSharesHeld > 0 ? Math.round((simResult.soldQty / totalSharesHeld) * 100) : 0;
    const lotsBadgeEl = document.getElementById('sim-lots-badge');
    if (lotsBadgeEl) {
        if (simResult.consumedLots.length === 0) {
            lotsBadgeEl.textContent = '0 lotów · 0% portfela';
        } else if (simResult.partialLot) {
            if (simResult.fullLotsCount > 0) {
                lotsBadgeEl.textContent = `${simResult.fullLotsCount} ${pluralizePL(simResult.fullLotsCount, 'pełny', 'pełne', 'pełnych')} + część ${simResult.fullLotsCount + 1}. · ${sharePct}% portfela`;
            } else {
                lotsBadgeEl.textContent = `część 1. lotu · ${sharePct}% portfela`;
            }
        } else {
            lotsBadgeEl.textContent = `${simResult.fullLotsCount} ${pluralizePL(simResult.fullLotsCount, 'pełny lot', 'pełne loty', 'pełnych lotów')} · ${sharePct}% portfela`;
        }
    }

    const calloutEl = document.getElementById('sim-callout');
    if (calloutEl) {
        if (openLots.length === 0) {
            calloutEl.className = 'sim-callout';
            calloutEl.innerHTML = 'Brak otwartych lotów do analizy. Dodaj transakcje powyżej, aby zobaczyć optymalną sprzedaż FIFO.';
        } else if (simMode === 'skim-gross' || simMode === 'skim-net') {
            const activeSkim = simMode === 'skim-net' ? skimNet : skimGross;
            if (!activeSkim || !activeSkim.available) {
                const jumpBtn = peakSale.soldQty > 1e-6
                    ? `<div><button type="button" data-sim-preset-jump="0" class="sim-inline-btn">Pokaż maks. zysk → ${escapeHtml(formatQtyCompact(peakSale.soldQty))} szt.</button></div>`
                    : '';
                calloutEl.className = 'sim-callout';
                calloutEl.innerHTML = `Łączny wynik otwartych akcji (<em>Wynik otwartych</em>) wynosi obecnie <strong>${escapeHtml(formatSignedUSD(activeSkim ? activeSkim.unrealizedGainUsd : 0))}</strong> — brak dodatniego zysku całkowitego do wyjęcia.${jumpBtn}`;
            } else if (simMode === 'skim-net' && activeSkim.cappedAtTotal) {
                calloutEl.className = 'sim-callout sim-callout--info';
                calloutEl.innerHTML = `<strong>Wyjęcie samego zysku (netto po 19%):</strong> po podatku 19% nawet sprzedaż 100% posiadanych akcji (${renderQtyHtml(activeSkim.soldQty, ' szt.')}) daje <strong>${escapeHtml(formatUSD(activeSkim.netProceedsUsd))}</strong> (${escapeHtml(formatPLN(activeSkim.netProceedsPln))}) na rękę przy wypracowanym wyniku <strong>${escapeHtml(formatUSD(activeSkim.unrealizedGainUsd))}</strong>.`;
            } else if (simResult.trailingLossQty > 1e-6) {
                const jumpBtn = Math.abs(peakSale.soldQty - simResult.soldQty) > 1e-6
                    ? `<div><button type="button" data-sim-jump-qty="${peakSale.soldQty}" class="sim-inline-btn">Ustaw maks. zysk → ${escapeHtml(formatQtyCompact(peakSale.soldQty))} szt.</button></div>`
                    : '';
                calloutEl.className = 'sim-callout sim-callout--warn';
                calloutEl.innerHTML = `<strong>Uwaga na końcowe loty pod wodą:</strong> ostatnie ${renderQtyHtml(simResult.trailingLossQty, ' szt.')} w tej symulacji przynosi stratę <strong>-${escapeHtml(formatUSD(simResult.trailingLossUsd))}</strong> względem FMV i obniża łączny zysk.${jumpBtn}`;
            } else if (simMode === 'skim-gross') {
                calloutEl.className = 'sim-callout sim-callout--profit';
                calloutEl.innerHTML = `<strong>Wyjęcie samego zysku (brutto):</strong> sprzedaj <strong>${renderQtyHtml(simResult.soldQty, ' szt.')}</strong> (przychód <strong>${escapeHtml(formatUSD(simResult.proceeds))}</strong> = Wynik otwartych), a w akcjach zostanie dokładnie <strong>${escapeHtml(formatUSD(simResult.remainingValueUsd))}</strong> (równowartość Kosztu FMV). Na rękę po 19% otrzymasz ok. <strong>${escapeHtml(formatPLN(simResult.netProceedsPln))}</strong>.`;
            } else {
                calloutEl.className = 'sim-callout sim-callout--profit';
                calloutEl.innerHTML = `<strong>Wyjęcie samego zysku (netto po 19%):</strong> sprzedaj <strong>${renderQtyHtml(simResult.soldQty, ' szt.')}</strong> — po zapłaceniu 19% podatku (<strong>${escapeHtml(formatUSD(simResult.taxUsd))}</strong>) na rękę zostanie dokładnie <strong>${escapeHtml(formatUSD(simResult.netProceedsUsd))}</strong> (<strong>${escapeHtml(formatPLN(simResult.netProceedsPln))}</strong>), czyli pełny wypracowany zysk otwartego portfela. W akcjach zostanie <strong>${escapeHtml(formatUSD(simResult.remainingValueUsd))}</strong>.`;
            }
        } else if (simResult.trailingLossQty > 1e-6) {
            const jumpBtn = Math.abs(peakSale.soldQty - simResult.soldQty) > 1e-6
                ? `<div><button type="button" data-sim-jump-qty="${peakSale.soldQty}" class="sim-inline-btn">Ustaw maks. zysk → ${escapeHtml(formatQtyCompact(peakSale.soldQty))} szt.</button></div>`
                : '';
            calloutEl.className = 'sim-callout sim-callout--warn';
            calloutEl.innerHTML = `<strong>Uwaga na końcowe loty pod wodą:</strong> ostatnie ${renderQtyHtml(simResult.trailingLossQty, ' szt.')} w tej symulacji przynosi stratę <strong>-${escapeHtml(formatUSD(simResult.trailingLossUsd))}</strong> względem FMV i obniża łączny zysk.${jumpBtn}`;
        } else if (simResult.soldQty <= 1e-9 && peakSale.soldQty > 1e-6) {
            calloutEl.className = 'sim-callout';
            calloutEl.innerHTML = `Żaden prefiks FIFO nie osiąga progu <strong>+${escapeHtml(formatNumberPL(simThresholdPct, 2, 0))}%</strong> przy cenie ${escapeHtml(formatUSD(currentPrice))}. Maksymalny zysk daje sprzedaż ${renderQtyHtml(peakSale.soldQty, ' szt.')} (${escapeHtml(formatPct(peakSale.gainPct))}).<div><button type="button" data-sim-preset-jump="0" class="sim-inline-btn">Pokaż maks. zysk → ${escapeHtml(formatQtyCompact(peakSale.soldQty))} szt.</button></div>`;
        } else if (simResult.soldQty <= 1e-9) {
            calloutEl.className = 'sim-callout';
            calloutEl.innerHTML = `Wszystkie otwarte loty są obecnie poniżej ceny vestingu (FMV) dla ${escapeHtml(formatUSD(currentPrice))}. Sprzedaż w tej chwili zrealizuje stratę względem FMV.`;
        } else if (simResult.losingLotsCount > 0) {
            const thresholdNote = simMode === 'optimal' && simThresholdPct > 0
                ? ` dla progu ≥ +${escapeHtml(formatNumberPL(simThresholdPct, 2, 0))}%`
                : '';
            calloutEl.className = 'sim-callout sim-callout--info';
            calloutEl.innerHTML = `<strong>Przejście przez słabsze partie${thresholdNote}:</strong> sprzedaż ${renderQtyHtml(simResult.soldQty, ' szt.')} przechodzi przez ${simResult.losingLotsCount} ${pluralizePL(simResult.losingLotsCount, 'stratny lot', 'stratne loty', 'stratnych lotów')} (-${escapeHtml(formatUSD(simResult.losingLotsLossUsd))}), aby odblokować wyższy łączny zysk <strong>${escapeHtml(formatSignedUSD(simResult.gainUsd))}</strong> (${escapeHtml(formatPct(simResult.gainPct))}).`;
        } else {
            const stratLabel = simMode === 'optimal'
                ? (simThresholdPct > 0
                    ? `Próg ≥ +${escapeHtml(formatNumberPL(simThresholdPct, 2, 0))}%:`
                    : 'Maksymalny zysk FIFO:')
                : 'Wybrana sprzedaż FIFO:';
            const rangeText = simResult.firstDate === simResult.lastDate
                ? simResult.firstDate
                : `${simResult.firstDate} – ${simResult.lastDate}`;
            calloutEl.className = 'sim-callout sim-callout--profit';
            calloutEl.innerHTML = `<strong>${stratLabel}</strong> sprzedaj <strong>${renderQtyHtml(simResult.soldQty, ' szt.')}</strong> (${escapeHtml(rangeText)}), aby zrealizować <strong>${escapeHtml(formatSignedUSD(simResult.gainUsd))}</strong> (${escapeHtml(formatPct(simResult.gainPct))}) zysku i uzyskać ok. <strong>${escapeHtml(formatPLN(simResult.netProceedsPln))}</strong> na rękę po 19%.`;
        }
    }

    const gainUsdEl = document.getElementById('sim-gain-usd');
    const gainMetaEl = document.getElementById('sim-gain-meta');
    const netUsdEl = document.getElementById('sim-net-usd');
    const netPlnEl = document.getElementById('sim-net-pln');
    const proceedsUsdEl = document.getElementById('sim-proceeds-usd');
    const proceedsMetaEl = document.getElementById('sim-proceeds-meta');
    const taxUsdEl = document.getElementById('sim-tax-usd');
    const taxPlnEl = document.getElementById('sim-tax-pln');
    const remainingEl = document.getElementById('sim-remaining-summary');

    if (gainUsdEl) {
        const gainPos = normalizeZero(simResult.gainUsd) >= 0;
        gainUsdEl.textContent = formatSignedUSD(simResult.gainUsd);
        gainUsdEl.className = `sim-metric-val ${simResult.soldQty > 1e-9 ? (gainPos ? 'text-emerald-600' : 'text-rose-600') : 'text-slate-900'}`;
    }
    if (gainMetaEl) {
        gainMetaEl.textContent = simResult.soldQty > 1e-9
            ? `${formatPct(simResult.gainPct)} · śr. FMV ${formatUSD(simResult.avgFmv)}`
            : '0.00% vs FMV';
    }
    if (netUsdEl) netUsdEl.textContent = formatUSD(simResult.netProceedsUsd);
    if (netPlnEl) netPlnEl.textContent = formatPLN(simResult.netProceedsPln);
    if (proceedsUsdEl) proceedsUsdEl.textContent = formatUSD(simResult.proceeds);
    if (proceedsMetaEl) proceedsMetaEl.textContent = `Koszt FMV: ${formatUSD(simResult.costBasis)}`;
    if (taxUsdEl) taxUsdEl.textContent = formatUSD(simResult.taxUsd);
    if (taxPlnEl) taxPlnEl.textContent = formatPLN(simResult.taxPln);

    if (remainingEl) {
        if (openLots.length === 0) {
            remainingEl.textContent = '';
        } else if (simResult.remainingShares <= 1e-6) {
            remainingEl.textContent = 'Po sprzedaży: 0 akcji w portfelu.';
        } else {
            remainingEl.innerHTML = `Po sprzedaży zostanie w portfelu: <strong>${renderQtyHtml(simResult.remainingShares, ' szt.')}</strong> (${simResult.remainingLotsCount} ${pluralizePL(simResult.remainingLotsCount, 'lot', 'loty', 'lotów')}) o wartości ${escapeHtml(formatUSD(simResult.remainingValueUsd))} (${escapeHtml(formatSignedUSD(simResult.remainingGainUsd))} vs FMV).`;
        }
    }

    const tbody = document.getElementById('table-sim-thresholds');
    if (tbody) {
        const thresholds = [0, 15, 30, 50];
        if (simMode === 'optimal' && !thresholds.some(t => Math.abs(t - simThresholdPct) < 1e-9)) {
            thresholds.push(simThresholdPct);
            thresholds.sort((a, b) => a - b);
        }
        const thresholdRows = thresholds.map(t => {
            const opt = findOptimalFifoSale(openLots, currentPrice, t, usdPlnRate);
            const isSelected = simMode === 'optimal' && Math.abs(simThresholdPct - t) < 1e-9;
            const label = t === 0 ? 'Maks. zysk (> 0%)' : `≥ +${formatNumberPL(t, 2, 0)}%`;
            const gainCls = opt.soldQty > 1e-9 ? (normalizeZero(opt.gainUsd) >= 0 ? 'text-emerald-600' : 'text-rose-600') : 'text-slate-400';
            return `
                <tr data-sim-row-threshold="${t}" class="${isSelected ? 'is-selected' : ''}" title="Kliknij, aby ustawić próg ${escapeHtml(label)}">
                    <td>${escapeHtml(label)}</td>
                    <td class="cell-num font-semibold text-slate-900">${renderQtyHtml(opt.soldQty, ' szt.')}</td>
                    <td class="cell-num text-slate-600">${opt.consumedLots.length}</td>
                    <td class="cell-num font-semibold ${gainCls}">${opt.soldQty > 1e-9 ? formatSignedUSD(opt.gainUsd) : '—'}</td>
                    <td class="cell-num ${gainCls}">${opt.soldQty > 1e-9 ? formatPct(opt.gainPct) : '—'}</td>
                    <td class="cell-num font-medium text-slate-800">${opt.soldQty > 1e-9 ? formatPLN(opt.netProceedsPln) : '—'}</td>
                </tr>
            `;
        });

        const skimSpecs = [
            { key: 'gross', label: 'Tylko zysk (brutto)', res: skimGross, divider: true },
            { key: 'net', label: 'Tylko zysk (netto po 19%)', res: skimNet, divider: false }
        ];
        const skimRows = skimSpecs.map(({ key, label, res, divider }) => {
            const active = simMode === ('skim-' + key);
            const available = res && res.available && res.soldQty > 1e-9;
            const gainCls = available ? (normalizeZero(res.gainUsd) >= 0 ? 'text-emerald-600' : 'text-rose-600') : 'text-slate-400';
            const cls = [active ? 'is-selected' : '', divider ? 'sim-matrix-divider' : ''].filter(Boolean).join(' ');
            return `
                <tr data-sim-row-skim="${key}" class="${cls}" title="Kliknij, aby wyliczyć wariant: ${escapeHtml(label)}">
                    <td>${escapeHtml(label)}</td>
                    <td class="cell-num font-semibold text-slate-900">${available ? renderQtyHtml(res.soldQty, ' szt.') : '0 szt.'}</td>
                    <td class="cell-num text-slate-600">${available ? res.consumedLots.length : 0}</td>
                    <td class="cell-num font-semibold ${gainCls}">${available ? formatSignedUSD(res.gainUsd) : '—'}</td>
                    <td class="cell-num ${gainCls}">${available ? formatPct(res.gainPct) : '—'}</td>
                    <td class="cell-num font-medium text-slate-800">${available ? formatPLN(res.netProceedsPln) : '—'}</td>
                </tr>
            `;
        });

        tbody.innerHTML = thresholdRows.concat(skimRows).join('');
    }

    renderSimCurveChart(openLots, currentPrice, usdPlnRate, peakSale, simResult);
}

function renderSimCurveChart(openLots, currentPrice, usdPlnRate, peakSale, simResult) {
    const canvas = document.getElementById('sim-curve-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    const ctx = canvas.getContext('2d');

    const points = buildFifoCurvePoints(openLots, currentPrice, usdPlnRate);
    currentSimCurvePoints = points;

    const curveData = points.map(pt => ({ x: pt.x, y: pt.y }));
    const peakData = peakSale && peakSale.soldQty > 1e-9
        ? [{ x: Number(peakSale.soldQty.toFixed(6)), y: Number(peakSale.gainUsd.toFixed(2)) }]
        : [];
    const selectedData = points.length > 1
        ? [{ x: Number(simResult.soldQty.toFixed(6)), y: Number(simResult.gainUsd.toFixed(2)) }]
        : [];
    const xMax = points.length > 1 ? points[points.length - 1].x : 1;
    const pointRadius = points.length <= 30 ? 3 : 0;

    if (simCurveChartInstance) {
        simCurveChartInstance.stop();
        simCurveChartInstance.data.datasets[0].data = curveData;
        simCurveChartInstance.data.datasets[0].pointRadius = pointRadius;
        simCurveChartInstance.data.datasets[1].data = peakData;
        simCurveChartInstance.data.datasets[2].data = selectedData;
        simCurveChartInstance.options.scales.x.max = xMax;
        simCurveChartInstance.update('none');
        return;
    }

    simCurveChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            datasets: [
                {
                    label: 'Zysk FIFO (USD)',
                    order: 3,
                    data: curveData,
                    borderWidth: 2.5,
                    tension: 0,
                    pointRadius,
                    pointHoverRadius: 5,
                    pointBackgroundColor: '#0f172a',
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 1.5,
                    fill: {
                        target: 'origin',
                        above: 'rgba(16, 185, 129, 0.12)',
                        below: 'rgba(244, 63, 94, 0.12)'
                    },
                    segment: {
                        borderColor: (segCtx) => {
                            const y0 = segCtx && segCtx.p0 && segCtx.p0.parsed ? segCtx.p0.parsed.y : 0;
                            const y1 = segCtx && segCtx.p1 && segCtx.p1.parsed ? segCtx.p1.parsed.y : 0;
                            return y1 >= y0 - 1e-6 ? '#059669' : '#e11d48';
                        }
                    }
                },
                {
                    label: 'Maks. zysk',
                    order: 2,
                    data: peakData,
                    showLine: false,
                    pointRadius: 8,
                    pointHoverRadius: 9,
                    pointBackgroundColor: 'rgba(255, 255, 255, 0.85)',
                    pointBorderColor: '#059669',
                    pointBorderWidth: 2
                },
                {
                    label: 'Wybrana ilość',
                    order: 1,
                    data: selectedData,
                    showLine: false,
                    pointRadius: 5,
                    pointHoverRadius: 6,
                    pointBackgroundColor: '#0f172a',
                    pointBorderColor: '#ffffff',
                    pointBorderWidth: 1.5
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: {
                mode: 'nearest',
                axis: 'x',
                intersect: false
            },
            onClick: function(event, elements, chart) {
                if (!currentSimCurvePoints.length || !chart || !chart.scales || !chart.scales.x) return;
                const xVal = chart.scales.x.getValueForPixel(event.x);
                if (!Number.isFinite(xVal)) return;
                let nearest = currentSimCurvePoints[0];
                let minDist = Math.abs(nearest.x - xVal);
                for (const pt of currentSimCurvePoints) {
                    const d = Math.abs(pt.x - xVal);
                    if (d < minDist) {
                        minDist = d;
                        nearest = pt;
                    }
                }
                simMode = 'manual';
                simManualQty = nearest.x;
                render();
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    padding: 12,
                    cornerRadius: 10,
                    displayColors: false,
                    filter: (item) => item.datasetIndex === 0,
                    callbacks: {
                        title: function(items) {
                            if (!items.length) return '';
                            const pt = currentSimCurvePoints[items[0].dataIndex];
                            if (!pt || pt.lotCount === 0) return '0 szt. (bez sprzedaży)';
                            return `Do lotu #${pt.lotCount} (${pt.date})`;
                        },
                        label: function(context) {
                            const pt = currentSimCurvePoints[context.dataIndex];
                            if (!pt || pt.lotCount === 0) return 'Kliknij punkt na krzywej, aby zasymulować';
                            return [
                                `Sprzedaż FIFO: ${formatQty(pt.x)} szt.`,
                                `Łączny zysk: ${formatSignedUSD(pt.y)} (${formatPct(pt.gainPct)})`,
                                `Ostatni lot: ${formatPct(pt.lastLotGainPct)} vs FMV`,
                                `Na rękę po 19%: ${formatPLN(pt.netProceedsPln)}`
                            ];
                        }
                    }
                }
            },
            scales: {
                x: {
                    type: 'linear',
                    min: 0,
                    max: xMax,
                    grid: { display: false },
                    ticks: {
                        color: '#64748b',
                        font: { family: "'Inter', system-ui, -apple-system, sans-serif", size: 11 },
                        maxTicksLimit: 7,
                        maxRotation: 0,
                        callback: value => formatQtyCompact(value)
                    }
                },
                y: {
                    grid: {
                        color: (context) => (context.tick && context.tick.value === 0 ? '#94a3b8' : '#f1f5f9'),
                        lineWidth: (context) => (context.tick && context.tick.value === 0 ? 1.5 : 1)
                    },
                    ticks: {
                        color: '#64748b',
                        font: { family: "'Inter', system-ui, -apple-system, sans-serif", size: 11 },
                        callback: value => formatCompactAxisUSD(value)
                    }
                }
            }
        }
    });
}

// ==========================================
// PARSERY (SHAREWORKS & CSV)
// ==========================================
const MONTHS_MAP = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12'
};

function isValidCalendarDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatIsoDate(year, month, day) {
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDateFlexible(raw) {
    if (!raw) return null;
    const s = raw.trim();

    // YYYY-MM-DD
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (mIso) {
        return formatIsoDate(parseInt(mIso[1], 10), parseInt(mIso[2], 10), parseInt(mIso[3], 10));
    }

    // DD-MMM-YYYY / DD MMM YYYY / DD/MMM/YYYY
    const mDmyText = s.match(/^(\d{1,2})[-/\s]+([A-Za-z]+)[-/\s]+(\d{4})$/);
    if (mDmyText) {
        const month = MONTHS_MAP[mDmyText[2].toLowerCase()];
        if (month) {
            return formatIsoDate(parseInt(mDmyText[3], 10), parseInt(month, 10), parseInt(mDmyText[1], 10));
        }
    }

    // MMM DD, YYYY / MMMM DD, YYYY
    const mMdyText = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
    if (mMdyText) {
        const month = MONTHS_MAP[mMdyText[1].toLowerCase()];
        if (month) {
            return formatIsoDate(parseInt(mMdyText[3], 10), parseInt(month, 10), parseInt(mMdyText[2], 10));
        }
    }

    // DD.MM.YYYY
    const mDot = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (mDot) {
        return formatIsoDate(parseInt(mDot[3], 10), parseInt(mDot[2], 10), parseInt(mDot[1], 10));
    }

    // MM/DD/YYYY
    const mSlash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mSlash) {
        return formatIsoDate(parseInt(mSlash[3], 10), parseInt(mSlash[1], 10), parseInt(mSlash[2], 10));
    }

    return null;
}

function splitDelimitedLine(line) {
    let tabCount = 0;
    let semiCount = 0;
    let commaCount = 0;
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (!inQuotes) {
            if (ch === '\t') tabCount++;
            else if (ch === ';') semiCount++;
            else if (ch === ',') commaCount++;
        }
    }

    const delimiter = tabCount > 0 ? '\t' : (semiCount > 0 ? ';' : ',');
    const fields = [];
    let current = '';
    inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === delimiter && !inQuotes) {
            fields.push(current.trim());
            current = '';
        } else {
            current += ch;
        }
    }
    fields.push(current.trim());
    return { fields, delimiter };
}

function parseLocaleNumber(raw, delimiter = ',') {
    if (raw === null || raw === undefined) return NaN;
    let s = String(raw).replace(/[\$\s\u00A0]|USD|PLN/gi, '').trim();
    if (!s) return NaN;

    if (delimiter === ';' || delimiter === '\t') {
        if (s.includes(',') && s.includes('.')) {
            if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
                s = s.replace(/\./g, '').replace(',', '.');
            } else {
                s = s.replace(/,/g, '');
            }
        } else if (s.includes(',')) {
            s = s.replace(',', '.');
        }
    } else {
        if (s.includes(',') && s.includes('.')) {
            s = s.replace(/,/g, '');
        } else if (s.includes(',')) {
            // W CSV z przecinkiem liczby w cudzysłowie typu "1,000" to tysiące, a "123,45" to ułamek
            if (/^\d{1,3}(,\d{3})+$/.test(s)) {
                s = s.replace(/,/g, '');
            } else {
                s = s.replace(',', '.');
            }
        }
    }

    return parseFloat(s);
}

function extractDateCandidate(segment) {
    const match = segment.match(/(\d{4}-\d{2}-\d{2}|[A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}[-/\s]+[A-Za-z]+[-/\s]+\d{4}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/);
    return match ? parseDateFlexible(match[1]) : null;
}

function extractPageTextVisualOrder(content) {
    const rawItems = content && Array.isArray(content.items) ? content.items : [];
    const items = rawItems.filter(item => item && typeof item.str === 'string' && item.str.length > 0);
    if (items.length === 0) return '';

    const hasTransforms = items.every(item => Array.isArray(item.transform) && item.transform.length >= 6);
    if (!hasTransforms) {
        return items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('');
    }

    const positioned = items.map((item, idx) => ({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        w: typeof item.width === 'number' ? item.width : 0,
        h: Math.abs(item.height || item.transform[3] || item.transform[0] || 10),
        idx
    }));

    // Sortujemy od góry do dołu (malejące Y), a w wierszu od lewej do prawej (rosnące X)
    positioned.sort((a, b) => (b.y - a.y) || (a.x - b.x) || (a.idx - b.idx));

    const rows = [];
    for (const item of positioned) {
        const lastRow = rows[rows.length - 1];
        if (lastRow) {
            const tol = Math.max(2.5, Math.min(lastRow.avgH, item.h) * 0.45);
            if (Math.abs(lastRow.y - item.y) <= tol) {
                lastRow.items.push(item);
                const n = lastRow.items.length;
                lastRow.y = ((lastRow.y * (n - 1)) + item.y) / n;
                lastRow.avgH = ((lastRow.avgH * (n - 1)) + item.h) / n;
                continue;
            }
        }
        rows.push({ y: item.y, avgH: item.h, items: [item] });
    }

    const lines = [];
    for (const row of rows) {
        row.items.sort((a, b) => (a.x - b.x) || (a.idx - b.idx));
        let line = '';
        let prev = null;
        for (const item of row.items) {
            if (!prev) {
                line += item.str;
            } else {
                const prevEnd = prev.x + (prev.w > 0 ? prev.w : 0);
                const gap = item.x - prevEnd;
                if (gap > 10) {
                    line += '\t' + item.str;
                } else if (gap > 1.5 && !/\s$/.test(prev.str) && !/^\s/.test(item.str)) {
                    line += ' ' + item.str;
                } else {
                    line += item.str;
                }
            }
            prev = item;
        }
        const trimmed = line.trim();
        if (trimmed) lines.push(trimmed);
    }

    return lines.join('\n');
}

const SHAREWORKS_FIELD_SEP = '(?:[ \\t]*:\\s*|[ \\t]{2,}|\\t)';
const SHAREWORKS_GRANT_REGEX = /Grant Name(?:[ \t]*:\s*|[ \t]{2,}|\t)(?!(?:Release Method|Grant Date|Release Date|Delivery Method|Award Type|Plan Name)\b)([^\t\n]+?)(?:\s+(?:Release Method|Grant Date|Release Date|Delivery Method|Award Type|Plan Name)\s*:|\s{2,}|\t|(?=\n|$))/im;
const SHAREWORKS_REF_REGEX = /Reference Number(?:[ \t]*:\s*|[ \t]{2,}|\t)(?!(?:Withdrawal Type|Transaction Type|Settlement Date|Market Price Per Unit|Shares Sold)\b)([^\t\n]+?)(?:\s+(?:Withdrawal Type|Transaction Type|Settlement Date)\s*:|\s{2,}|\t|(?=\n|$))/im;

function parseReleaseChunk(chunk, fallbackGrant = null) {
    const dateMatch = chunk.match(/Release Date(?:[ \t]*:\s*|[ \t]+)([^\n]+)/i);
    if (!dateMatch) return null;
    const date = extractDateCandidate(dateMatch[1]);
    if (!date) return null;

    const priceMatch = chunk.match(new RegExp(`Release Price${SHAREWORKS_FIELD_SEP}\\$?[ \\t]*([0-9][0-9.,]*)`, 'i'));
    const qtyMatch = chunk.match(new RegExp(`Number of Restricted Awards Disbursed${SHAREWORKS_FIELD_SEP}([0-9][0-9.,]*)`, 'i'))
        || chunk.match(new RegExp(`Quantity Released${SHAREWORKS_FIELD_SEP}([0-9][0-9.,]*)`, 'i'))
        || chunk.match(new RegExp(`Number of Restricted Awards Released${SHAREWORKS_FIELD_SEP}([0-9][0-9.,]*)`, 'i'));

    if (!priceMatch || !qtyMatch) return null;

    const price = parseLocaleNumber(priceMatch[1], ',');
    const qty = parseLocaleNumber(qtyMatch[1], ',');
    if (isNaN(price) || price < 0 || isNaN(qty) || qty <= 0) return null;

    const grantMatch = chunk.match(SHAREWORKS_GRANT_REGEX);
    const desc = grantMatch ? grantMatch[1].trim() : (fallbackGrant || 'Shareworks RSU Release');

    return {
        id: generateId(),
        date,
        type: 'VEST',
        qty,
        price,
        desc
    };
}

function parseSaleChunk(chunk) {
    const dateMatch = chunk.match(/(?:Sale|Trade|Execution) Date(?:[ \t]*:\s*|[ \t]+)([^\n]+)/i)
        || chunk.match(/Withdrawal\s+on[ \t]+([^\n]+)/i);
    if (!dateMatch) return null;
    const date = extractDateCandidate(dateMatch[1]);
    if (!date) return null;

    const priceMatch = chunk.match(new RegExp(`(?:Market Price Per Unit|Average Sale Price|Sale Price|Execution Price|Price per Share)${SHAREWORKS_FIELD_SEP}\\$?[ \\t]*([0-9][0-9.,]*)`, 'i'));
    const qtyMatch = chunk.match(new RegExp(`(?:Quantity Sold|Shares Sold|Number of Shares Sold)${SHAREWORKS_FIELD_SEP}([0-9][0-9.,]*)`, 'i'));
    if (!priceMatch || !qtyMatch) return null;

    const price = parseLocaleNumber(priceMatch[1], ',');
    const qty = parseLocaleNumber(qtyMatch[1], ',');
    if (isNaN(price) || price < 0 || isNaN(qty) || qty <= 0) return null;

    const refMatch = chunk.match(SHAREWORKS_REF_REGEX);
    const desc = refMatch ? `Shareworks Sale (${refMatch[1].trim()})` : 'Shareworks Sale';

    return {
        id: generateId(),
        date,
        type: 'SELL',
        qty,
        price,
        desc
    };
}

function collectEventAnchors(text) {
    const anchors = [];
    for (const m of text.matchAll(/Release Date(?:[ \t]*:\s*|[ \t]+)([^\n]+)/gi)) {
        anchors.push({ kind: 'VEST', index: m.index, endIndex: m.index + m[0].length, dateRaw: m[1] });
    }
    for (const m of text.matchAll(/(?:Sale|Trade|Execution) Date(?:[ \t]*:\s*|[ \t]+)([^\n]+)/gi)) {
        anchors.push({ kind: 'SELL', index: m.index, endIndex: m.index + m[0].length, dateRaw: m[1] });
    }
    for (const m of text.matchAll(/(?:^|\n)[ \t]*Withdrawal\s+on[ \t]+([^\n]+)/gi)) {
        const offset = m[0].startsWith('\n') ? m.index + 1 : m.index;
        anchors.push({ kind: 'SELL', index: offset, endIndex: m.index + m[0].length, dateRaw: m[1] });
    }
    anchors.sort((a, b) => a.index - b.index);
    return anchors;
}

function parseHeaderlessChunk(chunk) {
    const results = [];
    const anchors = collectEventAnchors(chunk);
    if (anchors.length === 0) return results;

    if (anchors.length === 1) {
        const parsed = anchors[0].kind === 'VEST'
            ? parseReleaseChunk(chunk)
            : parseSaleChunk(chunk);
        if (parsed) results.push(parsed);
        return results;
    }

    // Sprawdzamy, czy pola (np. Release Price / Sale Price) występują PRZED kotwicą daty (układ tabel Shareworks)
    const priceBeforeFirst = new RegExp(`(?:Release Price|Market Price Per Unit|Average Sale Price|Sale Price|Execution Price|Price per Share)${SHAREWORKS_FIELD_SEP}`, 'i')
        .test(chunk.slice(0, anchors[0].index));

    if (priceBeforeFirst) {
        for (let i = 0; i < anchors.length; i++) {
            const start = i === 0 ? 0 : anchors[i - 1].endIndex;
            const end = anchors[i].endIndex;
            const subChunk = chunk.slice(start, end);
            const parsed = anchors[i].kind === 'VEST'
                ? parseReleaseChunk(subChunk)
                : parseSaleChunk(subChunk);
            if (parsed) results.push(parsed);
        }
        return results;
    }

    // Układ z polami PO dacie (np. Release Date -> Release Price -> Disbursed)
    const claimedGrantOffsets = new Set();
    for (let i = 0; i < anchors.length; i++) {
        const anchor = anchors[i];
        const prevEnd = i > 0 ? anchors[i - 1].endIndex : 0;
        const nextStart = i + 1 < anchors.length ? anchors[i + 1].index : chunk.length;
        const beforeSlice = chunk.slice(prevEnd, anchor.index);
        const afterSlice = chunk.slice(anchor.index, nextStart);

        if (anchor.kind === 'VEST') {
            const grantsBefore = [...beforeSlice.matchAll(new RegExp(SHAREWORKS_GRANT_REGEX.source, 'gim'))]
                .map(m => ({ absIdx: prevEnd + m.index, text: m[1].trim() }))
                .filter(g => !claimedGrantOffsets.has(g.absIdx));

            let chosenGrant = grantsBefore.length ? grantsBefore[grantsBefore.length - 1] : null;
            if (!chosenGrant) {
                const grantsAfter = [...afterSlice.matchAll(new RegExp(SHAREWORKS_GRANT_REGEX.source, 'gim'))]
                    .map(m => ({ absIdx: anchor.index + m.index, text: m[1].trim() }))
                    .filter(g => !claimedGrantOffsets.has(g.absIdx));
                chosenGrant = grantsAfter.length ? grantsAfter[0] : null;
            }

            const parsed = parseReleaseChunk(afterSlice, chosenGrant ? chosenGrant.text : null);
            if (parsed) {
                if (chosenGrant) claimedGrantOffsets.add(chosenGrant.absIdx);
                results.push(parsed);
            }
        } else {
            const parsed = parseSaleChunk(afterSlice);
            if (parsed) results.push(parsed);
        }
    }

    return results;
}

function parseShareworksBlocks(cleanText) {
    const results = [];
    const normalized = String(cleanText).replace(/\r\n?/g, '\n');

    const sectionHeaderRegex = /^[ \t]*(?:Share Units\s*-\s*Release|Restricted Stock Units\s*-\s*Release|RSU\s*-\s*Release|Sale\s*\([A-Z0-9._-]+\)|Stock Sale\b|Trade Confirmation|Withdrawal\s+on[ \t]+[^\n]+)/gim;
    const hasSectionHeaders = sectionHeaderRegex.test(normalized);

    if (!hasSectionHeaders) {
        return parseHeaderlessChunk(normalized);
    }

    const sectionSplitter = /(?=^[ \t]*(?:Share Units\s*-\s*Release|Restricted Stock Units\s*-\s*Release|RSU\s*-\s*Release|Sale\s*\([A-Z0-9._-]+\)|Stock Sale\b|Trade Confirmation|Withdrawal\s+on[ \t]+[^\n]+))/gim;
    const sections = normalized.split(sectionSplitter).filter(s => s.trim().length > 0);

    for (const section of sections) {
        const anchors = collectEventAnchors(section);
        if (anchors.length === 0) continue;

        if (anchors.length === 1) {
            const isSaleSection = /^[ \t]*(?:Sale\s*\(|Stock Sale\b|Trade Confirmation|Withdrawal\s+on\b)/i.test(section);
            const parsed = isSaleSection
                ? (parseSaleChunk(section) || parseReleaseChunk(section))
                : (parseReleaseChunk(section) || parseSaleChunk(section));
            if (parsed) results.push(parsed);
        } else {
            results.push(...parseHeaderlessChunk(section));
        }
    }

    return results;
}

function parseShareworksText(text) {
    if (!text) return [];
    const cleanText = String(text).replace(/^\uFEFF/, '');

    // 1. Próba parsowania bloków potwierdzeń Shareworks (pojedynczych lub wielokrotnych)
    const shareworksEntries = parseShareworksBlocks(cleanText);
    if (shareworksEntries.length > 0) {
        return shareworksEntries;
    }

    // 2. Próba parsowania wierszy CSV / TSV / tabeli (Data, Typ, Ilosc, Cena, Opis)
    const added = [];
    const lines = cleanText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
        if (/^"?(data|date)"?[,;\t]/i.test(line)) continue;

        const { fields: parts, delimiter } = splitDelimitedLine(line);
        if (parts.length >= 4) {
            const date = parseDateFlexible(parts[0]);
            const rawType = parts[1].toUpperCase();
            const type = (rawType.includes('SELL') || rawType.includes('SALE') || rawType.includes('SPRZ')) ? 'SELL'
                : (rawType.includes('VEST') || rawType.includes('REL')) ? 'VEST' : null;
            const qty = parseLocaleNumber(parts[2], delimiter);
            const price = parseLocaleNumber(parts[3], delimiter);
            const desc = parts.slice(4).join(', ').trim() || (type === 'VEST' ? 'RSU Release' : 'Sprzedaż');

            if (date && type && !isNaN(qty) && qty > 0 && !isNaN(price) && price >= 0) {
                added.push({
                    id: generateId(),
                    date,
                    type,
                    qty,
                    price,
                    desc
                });
            }
        }
    }

    return added;
}

function buildCsvExport(transactions) {
    const header = 'Data,Typ,Ilosc,Cena,Opis\n';
    const rows = transactions
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(t => `${t.date},${t.type},${t.qty},${t.price},"${(t.desc || '').replace(/"/g, '""')}"`)
        .join('\n');
    return '\uFEFF' + header + rows;
}

// ==========================================
// AKCJE UŻYTKOWNIKA I ZDARZENIA
// ==========================================
if (typeof window !== 'undefined') {
    window.deleteTransaction = function(id) {
        state.transactions = state.transactions.filter(t => t.id !== id);
        saveState();
        render();
        showToast('Usunięto transakcję.');
    };
}

function handleCsvFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        const parsed = parseShareworksText(ev.target.result);
        if (parsed.length === 0) {
            showToast('Nie znaleziono poprawnych wierszy w pliku CSV.', 'error');
        } else {
            const { addedCount, skippedCount } = mergeTransactions(parsed);
            saveState();
            render();
            if (addedCount === 0) {
                showToast(`Wszystkie rozpoznane transakcje (${skippedCount}) już istnieją na liście.`, 'warning');
            } else {
                const skipInfo = skippedCount > 0 ? ` (pominięto ${skippedCount} ${pluralizePL(skippedCount, 'duplikat', 'duplikaty', 'duplikatów')})` : '';
                showToast(`Dodano ${addedCount} ${pluralizePL(addedCount, 'transakcję', 'transakcje', 'transakcji')} z CSV${skipInfo}.`);
            }
        }
    };
    reader.readAsText(file);
}

async function handlePdfFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)));
    if (files.length === 0) {
        showToast('Upuść plik w formacie .PDF.', 'warning');
        return;
    }

    const statusBox = document.getElementById('pdf-status');
    statusBox.className = 'text-xs rounded-xl p-3 border bg-slate-50 border-slate-200 text-slate-700';
    statusBox.textContent = files.length === 1
        ? `Odczytywanie pliku "${files[0].name}"...`
        : `Odczytywanie ${files.length} plików PDF...`;
    statusBox.classList.remove('hidden');

    try {
        if (!window.pdfjsLib) {
            throw new Error('Lokalna biblioteka PDF.js nie została załadowana.');
        }

        let totalPages = 0;
        const allParsed = [];

        for (const file of files) {
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({
                data: arrayBuffer,
                isEvalSupported: false,
                disableFontFace: true
            }).promise;
            totalPages += pdf.numPages;
            let fullText = '';

            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const content = await page.getTextContent();
                fullText += extractPageTextVisualOrder(content) + '\n';
            }

            const parsedFromFile = parseShareworksText(fullText);
            allParsed.push(...parsedFromFile);
        }

        if (allParsed.length === 0) {
            statusBox.className = 'text-xs rounded-xl p-3 border bg-amber-50 border-amber-200 text-amber-800';
            statusBox.textContent = `Przeskanowano ${totalPages} str. PDF, ale nie rozpoznano standardowych bloków Shareworks (Release Date / Release Price lub Sale Date / Sale Price).`;
            showToast('Nie znaleziono transakcji w wgranym pliku PDF.', 'warning');
            return;
        }

        const { addedCount, skippedCount } = mergeTransactions(allParsed);
        saveState();
        render();

        const skipInfo = skippedCount > 0 ? ` (pominięto ${skippedCount} ${pluralizePL(skippedCount, 'duplikat', 'duplikaty', 'duplikatów')})` : '';
        if (addedCount === 0) {
            statusBox.className = 'text-xs rounded-xl p-3 border bg-amber-50 border-amber-200 text-amber-800';
            statusBox.textContent = `Przeskanowano ${totalPages} str. PDF. Wszystkie rozpoznane transakcje (${skippedCount}) już istnieją na liście.`;
            showToast(`Wszystkie rozpoznane transakcje (${skippedCount}) już istnieją na liście.`, 'warning');
        } else {
            statusBox.className = 'text-xs rounded-xl p-3 border bg-emerald-50 border-emerald-200 text-emerald-800';
            statusBox.textContent = `Przeskanowano ${totalPages} str. PDF. Dodano ${addedCount} ${pluralizePL(addedCount, 'nową transakcję', 'nowe transakcje', 'nowych transakcji')}${skipInfo}.`;
            showToast(`Zaimportowano ${addedCount} ${pluralizePL(addedCount, 'transakcję', 'transakcje', 'transakcji')} z PDF${skipInfo}.`);
        }
    } catch (err) {
        console.error(err);
        statusBox.className = 'text-xs rounded-xl p-3 border bg-rose-50 border-rose-200 text-rose-800';
        statusBox.textContent = `Błąd odczytu PDF: ${err.message}`;
        showToast('Błąd podczas przetwarzania PDF.', 'error');
    }
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        loadState();
        render();

        // Ustaw domyślną datę w formularzu na dzisiaj
        document.getElementById('manual-date').value = new Date().toISOString().split('T')[0];

        // Zmiana ceny akcji na żywo
        document.getElementById('current-price').addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            state.currentPrice = Number.isFinite(val) ? Math.max(0, val) : 0;
            saveState();
            render();
        });

        // Zmiana kursu USD/PLN na żywo
        document.getElementById('usd-pln-rate').addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            state.usdPlnRate = Number.isFinite(val) ? Math.max(0, val) : 0;
            saveState();
            render();
        });

        // Przełączanie zakładek
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => {
                    b.classList.remove('active', 'border-slate-900', 'text-slate-900', 'bg-white', 'font-semibold');
                    b.classList.add('border-transparent', 'text-slate-500', 'font-medium');
                    b.setAttribute('aria-selected', 'false');
                });
                btn.classList.add('active', 'border-slate-900', 'text-slate-900', 'bg-white', 'font-semibold');
                btn.classList.remove('border-transparent', 'text-slate-500', 'font-medium');
                btn.setAttribute('aria-selected', 'true');

                const target = btn.dataset.tab;
                document.getElementById('tab-pdf').classList.toggle('hidden', target !== 'pdf');
                document.getElementById('form-manual').classList.toggle('hidden', target !== 'manual');
                document.getElementById('tab-paste').classList.toggle('hidden', target !== 'paste');
                document.getElementById('tab-csv').classList.toggle('hidden', target !== 'csv');
            });
        });

        // Grupowanie wykresu (Loty / Kwartały / Lata)
        document.querySelectorAll('[data-chart-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-chart-mode]').forEach(b => b.classList.remove('is-active'));
                btn.classList.add('is-active');
                chartGroupMode = btn.dataset.chartMode || 'lots';
                render();
            });
        });

        // Filtr otwartych lotów
        document.querySelectorAll('[data-lot-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-lot-filter]').forEach(b => b.classList.remove('is-active'));
                btn.classList.add('is-active');
                openLotsFilter = btn.dataset.lotFilter || 'all';
                render();
            });
        });

        // Filtr i wyszukiwarka wszystkich transakcji
        document.querySelectorAll('[data-tx-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-tx-filter]').forEach(b => b.classList.remove('is-active'));
                btn.classList.add('is-active');
                txTypeFilter = btn.dataset.txFilter || 'all';
                render();
            });
        });

        const txSearchInput = document.getElementById('tx-search');
        if (txSearchInput) {
            txSearchInput.addEventListener('input', (e) => {
                txSearchQuery = e.target.value || '';
                render();
            });
        }

        // Planer sprzedaży w okienku (FIFO)
        const simThresholdInput = document.getElementById('sim-threshold-input');
        document.querySelectorAll('[data-sim-preset]').forEach(btn => {
            btn.addEventListener('click', () => {
                simMode = 'optimal';
                simThresholdPct = Math.max(0, Number(btn.dataset.simPreset) || 0);
                if (simThresholdInput) simThresholdInput.value = String(Number(simThresholdPct.toFixed(2)));
                render();
            });
        });

        if (simThresholdInput) {
            simThresholdInput.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                simMode = 'optimal';
                simThresholdPct = Number.isFinite(val) ? Math.max(0, val) : 0;
                render();
            });
        }

        const simQtySlider = document.getElementById('sim-qty-slider');
        if (simQtySlider) {
            simQtySlider.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                simMode = 'manual';
                simManualQty = Number.isFinite(val) ? Math.max(0, val) : 0;
                render();
            });
        }

        const simQtyInput = document.getElementById('sim-qty-input');
        if (simQtyInput) {
            simQtyInput.addEventListener('input', (e) => {
                const val = parseFloat(e.target.value);
                simMode = 'manual';
                simManualQty = Number.isFinite(val) ? Math.max(0, val) : 0;
                render();
            });
        }

        document.querySelectorAll('[data-sim-share-pct]').forEach(btn => {
            btn.addEventListener('click', () => {
                const pct = Math.max(0, Number(btn.dataset.simSharePct) || 0);
                const totalHeld = calculateFIFO().openLots.reduce((acc, l) => acc + l.remainingQty, 0);
                simMode = 'manual';
                simManualQty = totalHeld * (pct / 100);
                render();
            });
        });

        document.querySelectorAll('[data-sim-skim]').forEach(btn => {
            btn.addEventListener('click', () => {
                simMode = 'skim-' + (btn.dataset.simSkim === 'net' ? 'net' : 'gross');
                render();
            });
        });

        const simMatrixBody = document.getElementById('table-sim-thresholds');
        if (simMatrixBody) {
            simMatrixBody.addEventListener('click', (e) => {
                const skimRow = e.target.closest('tr[data-sim-row-skim]');
                if (skimRow) {
                    simMode = 'skim-' + (skimRow.dataset.simRowSkim === 'net' ? 'net' : 'gross');
                    render();
                    return;
                }
                const row = e.target.closest('tr[data-sim-row-threshold]');
                if (!row) return;
                simMode = 'optimal';
                simThresholdPct = Math.max(0, Number(row.dataset.simRowThreshold) || 0);
                if (simThresholdInput) simThresholdInput.value = String(Number(simThresholdPct.toFixed(2)));
                render();
            });
        }

        const simCallout = document.getElementById('sim-callout');
        if (simCallout) {
            simCallout.addEventListener('click', (e) => {
                const jumpBtn = e.target.closest('[data-sim-jump-qty], [data-sim-preset-jump]');
                if (!jumpBtn) return;
                simMode = 'optimal';
                simThresholdPct = jumpBtn.hasAttribute('data-sim-preset-jump')
                    ? Math.max(0, Number(jumpBtn.dataset.simPresetJump) || 0)
                    : 0;
                if (simThresholdInput) simThresholdInput.value = String(Number(simThresholdPct.toFixed(2)));
                render();
            });
        }

        // Import PDF (kliknięcie + drag & drop)
        const pdfInput = document.getElementById('pdf-file-input');
        const pdfDropzone = document.getElementById('pdf-dropzone');

        pdfInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files.length > 0) {
                handlePdfFiles(e.target.files);
                e.target.value = '';
            }
        });

        pdfDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            pdfDropzone.classList.add('border-slate-900', 'bg-slate-100');
        });
        pdfDropzone.addEventListener('dragleave', () => {
            pdfDropzone.classList.remove('border-slate-900', 'bg-slate-100');
        });
        pdfDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            pdfDropzone.classList.remove('border-slate-900', 'bg-slate-100');
            const files = e.dataTransfer && e.dataTransfer.files;
            handlePdfFiles(files);
        });

        // Dodawanie ręczne
        document.getElementById('form-manual').addEventListener('submit', (e) => {
            e.preventDefault();
            const type = document.getElementById('manual-type').value;
            const date = document.getElementById('manual-date').value;
            const qty = parseFloat(document.getElementById('manual-qty').value);
            const price = parseFloat(document.getElementById('manual-price').value);
            const desc = document.getElementById('manual-desc').value.trim();

            if (!date || isNaN(qty) || qty <= 0 || isNaN(price) || price < 0) {
                showToast('Uzupełnij poprawnie wszystkie wymagane pola.', 'error');
                return;
            }

            state.transactions.push({
                id: generateId(),
                date,
                type,
                qty,
                price,
                desc: desc || (type === 'VEST' ? 'RSU Release' : 'Sprzedaż')
            });

            saveState();
            render();
            document.getElementById('manual-qty').value = '';
            document.getElementById('manual-price').value = '';
            document.getElementById('manual-desc').value = '';
            showToast('Dodano transakcję.');
        });

        // Wklejanie z Shareworks / CSV
        document.getElementById('btn-parse-paste').addEventListener('click', () => {
            const input = document.getElementById('paste-input');
            const text = input.value.trim();
            if (!text) {
                showToast('Wklej najpierw tekst z Shareworks lub wiersze CSV.', 'warning');
                return;
            }

            const parsed = parseShareworksText(text);
            if (parsed.length === 0) {
                showToast('Nie udało się rozpoznać danych. Sprawdź format tekstu.', 'error');
                return;
            }

            const { addedCount, skippedCount } = mergeTransactions(parsed);
            saveState();
            render();
            input.value = '';
            if (addedCount === 0) {
                showToast(`Wszystkie rozpoznane transakcje (${skippedCount}) już istnieją na liście.`, 'warning');
            } else {
                const skipInfo = skippedCount > 0 ? ` (pominięto ${skippedCount} ${pluralizePL(skippedCount, 'duplikat', 'duplikaty', 'duplikatów')})` : '';
                showToast(`Dodano ${addedCount} ${pluralizePL(addedCount, 'transakcję', 'transakcje', 'transakcji')}${skipInfo}.`);
            }
        });

        // Import pliku CSV (kliknięcie + drag & drop)
        const csvInput = document.getElementById('csv-file-input');
        csvInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) handleCsvFile(file);
            e.target.value = '';
        });

        const dropzone = document.getElementById('csv-dropzone');
        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropzone.classList.add('border-slate-900', 'bg-slate-100');
        });
        dropzone.addEventListener('dragleave', () => {
            dropzone.classList.remove('border-slate-900', 'bg-slate-100');
        });
        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropzone.classList.remove('border-slate-900', 'bg-slate-100');
            const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (file) handleCsvFile(file);
        });

        // Delegacja usuwania transakcji
        document.getElementById('table-all-tx').addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-delete-id]');
            if (btn) {
                window.deleteTransaction(btn.dataset.deleteId);
            }
        });

        // Załaduj dane przykładowe
        document.getElementById('btn-load-sample').addEventListener('click', () => {
            state.transactions = JSON.parse(JSON.stringify(SAMPLE_TRANSACTIONS));
            state.currentPrice = 125.00;
            state.usdPlnRate = 4.00;
            document.getElementById('current-price').value = state.currentPrice;
            document.getElementById('usd-pln-rate').value = state.usdPlnRate;
            saveState();
            render();
            showToast('Załadowano dane przykładowe.');
        });

        // Eksport CSV
        document.getElementById('btn-export-csv').addEventListener('click', () => {
            if (state.transactions.length === 0) {
                showToast('Brak danych do eksportu.', 'warning');
                return;
            }
            const csvContent = buildCsvExport(state.transactions);
            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `shareworks_rsu_${new Date().toISOString().split('T')[0]}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('Wyeksportowano plik CSV.');
        });

        // Modal czyszczenia danych
        const modal = document.getElementById('confirm-modal');
        function closeModal() {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        document.getElementById('btn-clear-data').addEventListener('click', () => {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        });
        document.getElementById('modal-cancel-btn').addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                closeModal();
            }
        });
        document.getElementById('modal-confirm-btn').addEventListener('click', () => {
            state.transactions = [];
            saveState();
            render();
            closeModal();
            showToast('Wyczyszczono wszystkie dane.');
        });
    });
}

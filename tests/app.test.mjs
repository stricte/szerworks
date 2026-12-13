import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function loadAppContext() {
    const appScript = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
    const sandbox = {
        console,
        Math,
        Number,
        String,
        Array,
        Object,
        Set,
        Date,
        RegExp,
        JSON,
        parseFloat,
        parseInt,
        isNaN,
        window: {},
        localStorage: {
            _data: {},
            getItem(k) { return this._data[k] ?? null; },
            setItem(k, v) { this._data[k] = String(v); }
        }
    };
    vm.createContext(sandbox);
    vm.runInContext(appScript, sandbox);
    return {
        sandbox,
        run: (code) => vm.runInContext(code, sandbox),
        runJson: (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, sandbox))
    };
}

function approx(actual, expected, eps = 1e-9) {
    assert.ok(
        Math.abs(actual - expected) <= eps,
        `Expected ${actual} to be within ${eps} of ${expected}`
    );
}

test('parses binary 4-column Shareworks PDF fixture end-to-end via local PDF.js, deduplicates, and computes FIFO', async () => {
    const pdfjsLib = require(path.join(ROOT_DIR, 'vendor/pdf.min.js'));
    pdfjsLib.GlobalWorkerOptions.workerSrc = path.join(ROOT_DIR, 'vendor/pdf.worker.min.js');

    const pdfPath = path.join(__dirname, 'fixtures/shareworks_release_table.pdf');
    const data = new Uint8Array(fs.readFileSync(pdfPath));
    const pdf = await pdfjsLib.getDocument({
        data,
        isEvalSupported: false,
        disableFontFace: true,
        verbosity: pdfjsLib.VerbosityLevel.ERRORS
    }).promise;

    assert.equal(pdf.numPages, 2);

    const ctx = loadAppContext();
    const pagesText = [];
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        ctx.sandbox.__pageContent = await page.getTextContent();
        pagesText.push(ctx.run('extractPageTextVisualOrder(__pageContent)'));
        delete ctx.sandbox.__pageContent;
    }

    ctx.sandbox.__fullText = pagesText.join('\n');
    const parsed = ctx.runJson('parseShareworksText(__fullText)');
    delete ctx.sandbox.__fullText;

    assert.equal(parsed.length, 4);

    // Block 1: reversed columns in PDF stream + split decimal digits
    assert.equal(parsed[0].type, 'VEST');
    assert.equal(parsed[0].date, '2026-07-31');
    approx(parsed[0].qty, 42.333334);
    approx(parsed[0].price, 142.50);
    assert.equal(parsed[0].desc, 'RSU-DEMO-2026');

    // Block 2: differs by 0.000001 in fractional share quantity
    assert.equal(parsed[1].type, 'VEST');
    assert.equal(parsed[1].date, '2026-08-14');
    approx(parsed[1].qty, 42.333333);
    approx(parsed[1].price, 138.20);
    assert.equal(parsed[1].desc, 'RSU-DEMO-2026');

    // Block 3: Sell-to-Cover must choose Disbursed (38) instead of Released (50)
    assert.equal(parsed[2].type, 'VEST');
    assert.equal(parsed[2].date, '2026-09-15');
    approx(parsed[2].qty, 38);
    approx(parsed[2].price, 120.00);
    assert.equal(parsed[2].desc, 'RSU-STC-2026');

    // Block 4: Sale block on page 2
    assert.equal(parsed[3].type, 'SELL');
    assert.equal(parsed[3].date, '2026-10-15');
    approx(parsed[3].qty, 20);
    approx(parsed[3].price, 150.00);
    assert.equal(parsed[3].desc, 'Shareworks Sale');

    // Merge + duplicate detection + FIFO calculation on extracted transactions
    ctx.sandbox.__parsed = parsed;
    const summary = ctx.runJson(`(() => {
        state.transactions = [];
        state.usdPlnRate = 4.00;
        const m1 = mergeTransactions(__parsed);
        const m2 = mergeTransactions(__parsed);
        const fifo = calculateFIFO();
        return { m1, m2, fifo };
    })()`);
    delete ctx.sandbox.__parsed;

    assert.deepEqual(summary.m1, { addedCount: 4, skippedCount: 0 });
    assert.deepEqual(summary.m2, { addedCount: 0, skippedCount: 4 });
    assert.equal(summary.fifo.warnings.length, 0);
    assert.equal(summary.fifo.openLots.length, 3);
    approx(summary.fifo.openLots[0].remainingQty, 22.333334);
    const totalHeld = summary.fifo.openLots.reduce((acc, l) => acc + l.remainingQty, 0);
    approx(totalHeld, 102.666667);

    assert.equal(summary.fifo.salesHistory.length, 1);
    const sale = summary.fifo.salesHistory[0];
    approx(sale.proceeds, 3000.00);
    approx(sale.taxUsd, 570.00);
    approx(sale.avgFmv, 142.50);
    approx(sale.gainVsFmv, 150.00);
});

test('parses Shareworks Withdrawal sale PDF fixture, ignores cash-only withdrawal, and computes FIFO', async () => {
    const pdfjsLib = require(path.join(ROOT_DIR, 'vendor/pdf.min.js'));
    pdfjsLib.GlobalWorkerOptions.workerSrc = path.join(ROOT_DIR, 'vendor/pdf.worker.min.js');

    const pdfPath = path.join(__dirname, 'fixtures/shareworks_withdrawal_sale.pdf');
    const data = new Uint8Array(fs.readFileSync(pdfPath));
    const pdf = await pdfjsLib.getDocument({
        data,
        isEvalSupported: false,
        disableFontFace: true,
        verbosity: pdfjsLib.VerbosityLevel.ERRORS
    }).promise;

    assert.equal(pdf.numPages, 2);

    const ctx = loadAppContext();
    const pagesText = [];
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        ctx.sandbox.__pageContent = await page.getTextContent();
        pagesText.push(ctx.run('extractPageTextVisualOrder(__pageContent)'));
        delete ctx.sandbox.__pageContent;
    }

    ctx.sandbox.__fullText = pagesText.join('\n');
    const parsed = ctx.runJson('parseShareworksText(__fullText)');
    delete ctx.sandbox.__fullText;

    // 2 sales on page 1; cash-only withdrawal on page 2 must be ignored
    assert.equal(parsed.length, 2);

    assert.equal(parsed[0].type, 'SELL');
    assert.equal(parsed[0].date, '2025-10-18');
    approx(parsed[0].qty, 1250);
    approx(parsed[0].price, 118.4256);
    assert.equal(parsed[0].desc, 'Shareworks Sale (WRC0001001)');

    assert.equal(parsed[1].type, 'SELL');
    assert.equal(parsed[1].date, '2026-01-22');
    approx(parsed[1].qty, 180);
    approx(parsed[1].price, 134.6125);
    assert.equal(parsed[1].desc, 'Shareworks Sale (WRC0001002)');

    ctx.sandbox.__parsed = parsed;
    const summary = ctx.runJson(`(() => {
        state.transactions = [
            { id: 'v0', date: '2025-01-15', type: 'VEST', qty: 2000, price: 100.00, desc: 'RSU-BASE-2025' }
        ];
        state.usdPlnRate = 4.00;
        const m1 = mergeTransactions(__parsed);
        const m2 = mergeTransactions(__parsed);
        const fifo = calculateFIFO();
        return { m1, m2, fifo };
    })()`);
    delete ctx.sandbox.__parsed;

    assert.deepEqual(summary.m1, { addedCount: 2, skippedCount: 0 });
    assert.deepEqual(summary.m2, { addedCount: 0, skippedCount: 2 });
    assert.equal(summary.fifo.warnings.length, 0);
    assert.equal(summary.fifo.openLots.length, 1);
    approx(summary.fifo.openLots[0].remainingQty, 570);

    assert.equal(summary.fifo.salesHistory.length, 2);
    approx(summary.fifo.salesHistory[0].proceeds, 148032.00);
    approx(summary.fifo.salesHistory[0].taxUsd, 28126.08);
    approx(summary.fifo.salesHistory[0].gainVsFmv, 23032.00);
    approx(summary.fifo.salesHistory[1].proceeds, 24230.25);
    approx(summary.fifo.salesHistory[1].taxUsd, 4603.7475);
    approx(summary.fifo.salesHistory[1].gainVsFmv, 6230.25);
});

test('parses mixed Share Units - Release and Withdrawal sale blocks in a single statement', () => {
    const ctx = loadAppContext();
    ctx.sandbox.__mixedText = `Share Units - Release (RBE0009001)
Grant Name:\tRSU-MIXED-2025\tRelease Method:\tSell enough shares
Release Price:\t$98.50 USD\tNumber of Restricted Awards Disbursed:\t100
Release Date:\t10-Jun-2025\tGross Release Value:\t$9,850.00 USD

Withdrawal on October 18, 2025
Reference Number:\tWRC0009001\tWithdrawal Type:\tAd Hoc
Settlement Date:\t20-Oct-2025\tMarket Price Per Unit:\t$118.425600 USD
Delivery Method:\tWire to bank account\tShares Sold:\t40`;

    const parsed = ctx.runJson('parseShareworksText(__mixedText)');
    delete ctx.sandbox.__mixedText;

    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].type, 'VEST');
    assert.equal(parsed[0].date, '2025-06-10');
    approx(parsed[0].qty, 100);
    approx(parsed[0].price, 98.50);
    assert.equal(parsed[0].desc, 'RSU-MIXED-2025');

    assert.equal(parsed[1].type, 'SELL');
    assert.equal(parsed[1].date, '2025-10-18');
    approx(parsed[1].qty, 40);
    approx(parsed[1].price, 118.4256);
    assert.equal(parsed[1].desc, 'Shareworks Sale (WRC0009001)');
});

test('parses cell-per-line pasted tables (with and without headers) and classic confirmations', () => {
    const ctx = loadAppContext();

    ctx.sandbox.__text = `Grant Name:
RSU-CELL-1
Release Price:
$142.50 USD
Number of Restricted Awards Disbursed:
42.333334
Release Date:
31-Jul-2026
Settlement Date:
01-Aug-2026

Grant Name:
RSU-CELL-2
Release Price:
$138.20 USD
Number of Restricted Awards Disbursed:
42.333333
Release Date:
14-Aug-2026`;

    const pCell = ctx.runJson('parseShareworksText(__text)');
    assert.equal(pCell.length, 2);
    assert.equal(pCell[0].date, '2026-07-31');
    assert.equal(pCell[0].desc, 'RSU-CELL-1');
    approx(pCell[0].qty, 42.333334);
    assert.equal(pCell[1].date, '2026-08-14');
    assert.equal(pCell[1].desc, 'RSU-CELL-2');
    approx(pCell[1].qty, 42.333333);

    ctx.sandbox.__text = `
Share Units - Release
Grant Name: ACME-2025-A Grant Date: 01-Jan-2025
Release Date:
15-Nov-2025
Release Price: $100.00 USD
Number of Restricted Awards Disbursed: 25

Restricted Stock Units - Release
Release Date: 15-May-2026
Grant Name: ACME-2025-B
Release Price: $130.00
Quantity Released: 15`;

    const pClassic = ctx.runJson('parseShareworksText(__text)');
    delete ctx.sandbox.__text;

    assert.equal(pClassic.length, 2);
    assert.equal(pClassic[0].desc, 'ACME-2025-A');
    assert.equal(pClassic[0].date, '2025-11-15');
    assert.equal(pClassic[1].desc, 'ACME-2025-B');
    assert.equal(pClassic[1].date, '2026-05-15');
});

test('mergeTransactions preserves 6-decimal differences and distinct grants on same date', () => {
    const ctx = loadAppContext();
    const res = ctx.runJson(`(() => {
        state.transactions = [];
        const a = mergeTransactions([
            { id: 't1', date: '2026-07-31', type: 'VEST', qty: 42.333334, price: 142.50, desc: 'RSU-A' }
        ]);
        const b = mergeTransactions([
            { id: 't2', date: '2026-07-31', type: 'VEST', qty: 42.333333, price: 142.50, desc: 'RSU-A' }
        ]);
        const c = mergeTransactions([
            { id: 't3', date: '2026-07-31', type: 'VEST', qty: 42.333334, price: 142.50, desc: 'RSU-B' }
        ]);
        const d = mergeTransactions([
            { id: 't4', date: '2026-07-31', type: 'VEST', qty: 42.333334, price: 142.50, desc: 'rsu-a' }
        ]);
        return { a, b, c, d, total: state.transactions.length };
    })()`);

    assert.deepEqual(res.a, { addedCount: 1, skippedCount: 0 });
    assert.deepEqual(res.b, { addedCount: 1, skippedCount: 0 });
    assert.deepEqual(res.c, { addedCount: 1, skippedCount: 0 });
    assert.deepEqual(res.d, { addedCount: 0, skippedCount: 1 });
    assert.equal(res.total, 3);
});

test('computes FIFO metrics on SAMPLE_TRANSACTIONS and warns on over-sell', () => {
    const ctx = loadAppContext();
    const sample = ctx.runJson(`(() => {
        state.currentPrice = 125.00;
        state.usdPlnRate = 4.00;
        state.transactions = JSON.parse(JSON.stringify(SAMPLE_TRANSACTIONS));
        return calculateFIFO();
    })()`);

    assert.equal(sample.warnings.length, 0);
    assert.equal(sample.openLots.length, 4);
    assert.equal(sample.salesHistory.length, 2);

    const sharesHeld = sample.openLots.reduce((acc, l) => acc + l.remainingQty, 0);
    const costBasis = sample.openLots.reduce((acc, l) => acc + l.remainingQty * l.fmv, 0);
    approx(sharesHeld, 80);
    approx(costBasis, 9775.00);

    const totalProceeds = sample.salesHistory.reduce((acc, s) => acc + s.proceeds, 0);
    const totalTaxUsd = sample.salesHistory.reduce((acc, s) => acc + s.taxUsd, 0);
    const totalTaxPln = sample.salesHistory.reduce((acc, s) => acc + s.taxPln, 0);
    approx(totalProceeds, 4930.00);
    approx(totalTaxUsd, 936.70);
    approx(totalTaxPln, 3746.80);

    const overSell = ctx.runJson(`(() => {
        state.transactions = [
            { id: 'v1', date: '2025-01-01', type: 'VEST', qty: 40, price: 100, desc: 'G1' },
            { id: 's1', date: '2025-02-01', type: 'SELL', qty: 100, price: 120, desc: 'S1' }
        ];
        return calculateFIFO();
    })()`);
    assert.equal(overSell.warnings.length, 1);
    approx(overSell.salesHistory[0].unmatchedQty, 60);
    assert.equal(overSell.openLots.length, 0);
});

test('supports RFC-4180 CSV round-trip, Polish CSV semicolons, and formatting helpers', () => {
    const ctx = loadAppContext();
    const out = ctx.runJson(`(() => {
        const csv = buildCsvExport([
            { id: 'e1', date: '2026-04-01', type: 'VEST', qty: 12.5, price: 1234.56, desc: 'Grant "Q1", 2026' }
        ]);
        const reimported = parseShareworksText(csv);
        const polish = parseShareworksText('15.11.2025;VEST;25;123,45;Grant PL');
        return {
            hasBom: csv.startsWith('\\uFEFF'),
            reimported,
            polish,
            negZeroUsd: formatUSD(-0.0001),
            negZeroPct: formatPct(-0.0001),
            plOne: pluralizePL(1, 'lot', 'loty', 'lotów'),
            plTwo: pluralizePL(2, 'lot', 'loty', 'lotów'),
            plFive: pluralizePL(5, 'lot', 'loty', 'lotów'),
            plTwelve: pluralizePL(12, 'lot', 'loty', 'lotów')
        };
    })()`);

    assert.equal(out.hasBom, true);
    assert.equal(out.reimported.length, 1);
    assert.equal(out.reimported[0].desc, 'Grant "Q1", 2026');
    approx(out.reimported[0].qty, 12.5);
    approx(out.reimported[0].price, 1234.56);

    assert.equal(out.polish.length, 1);
    assert.equal(out.polish[0].date, '2025-11-15');
    approx(out.polish[0].price, 123.45);

    assert.equal(out.negZeroUsd, '$0.00');
    assert.equal(out.negZeroPct, '0.00%');
    assert.equal(out.plOne, 'lot');
    assert.equal(out.plTwo, 'loty');
    assert.equal(out.plFive, 'lotów');
    assert.equal(out.plTwelve, 'lotów');
});

test('enforces strict CSP, no inline JS/handlers, and zero external URLs', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');

    assert.match(html, /http-equiv="Content-Security-Policy"/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /script-src 'self'/);
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /form-action 'none'/);
    assert.match(html, /object-src 'none'/);

    assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false, 'index.html must not contain inline <script>');
    assert.equal(/\bon(?:click|change|input|submit|load|error|mouseover|focus|blur)\s*=/i.test(html), false, 'index.html must not contain inline on* handlers');

    const urlsInHtml = (html.match(/https?:\/\/[^ )"'>]+/gi) || []).filter(u => u !== 'http://www.w3.org/2000/svg');
    const urlsInAppJs = appJs.match(/https?:\/\/[^ )"']+/gi) || [];
    assert.deepEqual(urlsInHtml, []);
    assert.deepEqual(urlsInAppJs, []);
});

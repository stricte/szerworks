import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, 'fixtures', 'shareworks_release_table.pdf');

function escapePdfText(str) {
    return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');
}

function drawText(x, y, text, { font = 'F1', size = 8.5 } = {}) {
    return `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`;
}

function drawRect(x, y, w, h, { fillGray = null, strokeGray = 0.2 } = {}) {
    const ops = ['q'];
    if (fillGray !== null) {
        ops.push(`${fillGray} g`);
    }
    ops.push(`${strokeGray} G 0.7 w`);
    ops.push(`${x} ${y} ${w} ${h} re ${fillGray !== null ? 'B' : 'S'}`);
    ops.push('Q');
    return ops.join('\n');
}

function drawLine(x1, y1, x2, y2, gray = 0.55) {
    return `q ${gray} G 0.5 w ${x1} ${y1} m ${x2} ${y2} l S Q`;
}

function buildTableFrame(x, topY, width, height, colDividers, title) {
    const bannerH = 18;
    const ops = [
        drawRect(x, topY - bannerH, width, bannerH, { fillGray: 0.85, strokeGray: 0.2 }),
        drawText(x + 5, topY - 12.5, title, { font: 'F2', size: 10 }),
        drawRect(x, topY - height, width, height - bannerH, { strokeGray: 0.2 }),
    ];
    for (const cx of colDividers) {
        ops.push(drawLine(cx, topY - bannerH, cx, topY - height));
    }
    return ops;
}

function buildPdf(outPath, pageStreams) {
    const objects = ['1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'];
    const numPages = pageStreams.length;
    const fontRegularObj = 3 + numPages;
    const fontBoldObj = fontRegularObj + 1;
    const firstStreamObj = fontBoldObj + 1;

    const kidsRefs = Array.from({ length: numPages }, (_, i) => `${3 + i} 0 R`).join(' ');
    objects.push(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${numPages} >>\nendobj\n`);

    for (let i = 0; i < numPages; i++) {
        const pageObj = 3 + i;
        const streamObj = firstStreamObj + i;
        objects.push(
            `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularObj} 0 R /F2 ${fontBoldObj} 0 R >> >> /Contents ${streamObj} 0 R >>\nendobj\n`
        );
    }

    objects.push(`${fontRegularObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
    objects.push(`${fontBoldObj} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`);

    for (let i = 0; i < numPages; i++) {
        const streamObj = firstStreamObj + i;
        const stream = pageStreams[i];
        objects.push(
            `${streamObj} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream\nendobj\n`
        );
    }

    const header = '%PDF-1.4\n';
    const chunks = [header];
    const offsets = [0];
    let currentOffset = Buffer.byteLength(header, 'latin1');

    for (const obj of objects) {
        offsets.push(currentOffset);
        chunks.push(obj);
        currentOffset += Buffer.byteLength(obj, 'latin1');
    }

    const xrefOffset = currentOffset;
    const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
    for (let i = 1; i < offsets.length; i++) {
        xref.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }

    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, chunks.join('') + xref.join('') + trailer, 'latin1');
}

// Strona 1: dwie 4-kolumnowe tabele Share Units - Release (dane fikcyjne, układ identyczny ze zrzutem)
// Uwaga: w tabeli 1 kolumny 3 i 4 celowo zapisane w strumieniu PDF PRZED kolumnami 1 i 2,
// a liczba 42.333334 rozbita na dwa operatory tekstowe, aby przetestować rekonstrukcję wierszy PDF.js.
const p1 = [
    ...buildTableFrame(30, 760, 552, 165, [165, 305, 455], 'Share Units - Release (RBE0001001)'),
    // Kolumny 3 i 4 tabeli 1
    drawText(309, 730, 'Release Method:'),
    drawText(459, 730, 'Sell enough shares to cover taxes and'),
    drawText(459, 719, 'fees, receive balance as shares (Demo'),
    drawText(459, 708, 'statement for automated parser tests)'),
    drawText(309, 691, 'Delivery Method:'),
    drawText(459, 691, 'Share Purchase and Holdings'),
    drawText(309, 677, 'Number of Restricted Awards Released:'),
    drawText(459, 677, '42.333334'),
    drawText(309, 663, 'Number of Restricted Awards Sold:'),
    drawText(459, 663, '0'),
    drawText(309, 649, 'Number of Restricted Awards Disbursed:'),
    drawText(459, 649, '42'),
    drawText(469, 649, '.333334'),
    drawText(309, 635, 'Gross Release Value:'),
    drawText(459, 635, '$6,032.500095 USD'),
    // Kolumny 1 i 2 tabeli 1
    drawText(34, 730, 'Grant Name:'),
    drawText(169, 730, 'RSU-DEMO-2026'),
    drawText(34, 691, 'Grant Date:'),
    drawText(169, 691, '10-May-2026'),
    drawText(34, 677, 'Market Price at Time of Grant:'),
    drawText(169, 677, '$112.40 USD'),
    drawText(34, 663, 'Release Price:'),
    drawText(169, 663, '$142.50 USD'),
    drawText(34, 649, 'Quantity Released:'),
    drawText(169, 649, '42.333334'),
    drawText(34, 635, 'Release Date:'),
    drawText(169, 635, '31-Jul-2026'),
    drawText(34, 621, 'Settlement Date:'),
    drawText(169, 621, '01-Aug-2026'),

    // Tabela 2 na tej samej stronie (różnica 0.000001 w ilości akcji)
    ...buildTableFrame(30, 560, 552, 165, [165, 305, 455], 'Share Units - Release (RBE0001002)'),
    drawText(34, 530, 'Grant Name:'),
    drawText(169, 530, 'RSU-DEMO-2026'),
    drawText(309, 530, 'Release Method:'),
    drawText(459, 530, 'Sell enough shares to cover taxes and'),
    drawText(459, 519, 'fees, receive balance as shares (Demo'),
    drawText(459, 508, 'statement for automated parser tests)'),
    drawText(34, 491, 'Grant Date:'),
    drawText(169, 491, '10-May-2026'),
    drawText(309, 491, 'Delivery Method:'),
    drawText(459, 491, 'Share Purchase and Holdings'),
    drawText(34, 477, 'Market Price at Time of Grant:'),
    drawText(169, 477, '$112.40 USD'),
    drawText(309, 477, 'Number of Restricted Awards Released:'),
    drawText(459, 477, '42.333333'),
    drawText(34, 463, 'Release Price:'),
    drawText(169, 463, '$138.20 USD'),
    drawText(309, 463, 'Number of Restricted Awards Sold:'),
    drawText(459, 463, '0'),
    drawText(34, 449, 'Quantity Released:'),
    drawText(169, 449, '42.333333'),
    drawText(309, 449, 'Number of Restricted Awards Disbursed:'),
    drawText(459, 449, '42.333333'),
    drawText(34, 435, 'Release Date:'),
    drawText(169, 435, '14-Aug-2026'),
    drawText(309, 435, 'Gross Release Value:'),
    drawText(459, 435, '$5,850.466621 USD'),
    drawText(34, 421, 'Settlement Date:'),
    drawText(169, 421, '15-Aug-2026'),
].join('\n') + '\n';

// Strona 2: wariant Sell-to-Cover (Disbursed < Released) oraz sekcja Sale
const p2 = [
    ...buildTableFrame(30, 760, 552, 130, [165, 305, 455], 'Share Units - Release (RBE0001003)'),
    drawText(34, 730, 'Grant Name:'),
    drawText(169, 730, 'RSU-STC-2026'),
    drawText(309, 730, 'Release Method:'),
    drawText(459, 730, 'Sell-to-Cover (Demo)'),
    drawText(34, 716, 'Release Price:'),
    drawText(169, 716, '$120.00 USD'),
    drawText(309, 716, 'Number of Restricted Awards Released:'),
    drawText(459, 716, '50'),
    drawText(34, 702, 'Quantity Released:'),
    drawText(169, 702, '50'),
    drawText(309, 702, 'Number of Restricted Awards Sold:'),
    drawText(459, 702, '12'),
    drawText(34, 688, 'Release Date:'),
    drawText(169, 688, '15-Sep-2026'),
    drawText(309, 688, 'Number of Restricted Awards Disbursed:'),
    drawText(459, 688, '38'),
    drawText(34, 674, 'Settlement Date:'),
    drawText(169, 674, '16-Sep-2026'),

    ...buildTableFrame(30, 595, 552, 85, [165, 305, 455], 'Sale (SBE0002001)'),
    drawText(34, 565, 'Quantity Sold:'),
    drawText(169, 565, '20'),
    drawText(309, 565, 'Sale Price:'),
    drawText(459, 565, '$150.00 USD'),
    drawText(34, 551, 'Sale Date:'),
    drawText(169, 551, '15-Oct-2026'),
    drawText(34, 537, 'Settlement Date:'),
    drawText(169, 537, '16-Oct-2026'),
].join('\n') + '\n';

buildPdf(OUT_PATH, [p1, p2]);
console.log(`Generated fixture PDF: ${OUT_PATH} (${fs.statSync(OUT_PATH).size} bytes)`);

// Drugi plik testowy: struktura sekcji "Withdrawal on <Date>" + "Sale Breakdown" (wyłącznie fikcyjne dane)
const WITHDRAWAL_OUT_PATH = path.join(__dirname, 'fixtures', 'shareworks_withdrawal_sale.pdf');

function buildWithdrawalFrame(x, topY, width, title) {
    const bannerH = 18;
    const upperH = 74;
    const subBannerH = 16;
    const subHeaderH = 16;
    const rowsH = 58;
    const totalH = bannerH + upperH + subBannerH + subHeaderH + rowsH;
    const ops = [
        drawRect(x, topY - bannerH, width, bannerH, { fillGray: 0.85, strokeGray: 0.2 }),
        drawText(x + 5, topY - 12.5, title, { font: 'F2', size: 10 }),
        drawRect(x, topY - bannerH - upperH, width, upperH, { strokeGray: 0.2 }),
        drawLine(x + 135, topY - bannerH, x + 135, topY - bannerH - upperH),
        drawLine(x + 275, topY - bannerH, x + 275, topY - bannerH - upperH),
        drawLine(x + 415, topY - bannerH, x + 415, topY - bannerH - upperH),
        drawRect(x, topY - bannerH - upperH - subBannerH, width, subBannerH, { strokeGray: 0.2 }),
        drawText(x + 5, topY - bannerH - upperH - 11.5, 'Sale Breakdown', { font: 'F2', size: 9.5 }),
        drawRect(x, topY - bannerH - upperH - subBannerH - subHeaderH, width, subHeaderH, { strokeGray: 0.2 }),
        drawText(x + 120, topY - bannerH - upperH - subBannerH - 11.5, 'Description', { font: 'F2', size: 8.5 }),
        drawText(x + 410, topY - bannerH - upperH - subBannerH - 11.5, 'Value', { font: 'F2', size: 8.5 }),
        drawRect(x, topY - totalH, width, rowsH, { strokeGray: 0.2 }),
        drawLine(x + 275, topY - bannerH - upperH - subBannerH, x + 275, topY - totalH),
    ];
    return ops;
}

const wP1 = [
    // Blok 1: kolumny 3 i 4 zapisane PRZED kolumnami 1 i 2 oraz rozbity tysiąc "1" + ",250"
    ...buildWithdrawalFrame(30, 760, 552, 'Withdrawal on October 18, 2025'),
    drawText(309, 730, 'Withdrawal Type:'),
    drawText(450, 730, 'Ad Hoc'),
    drawText(309, 717, 'Transaction Type:'),
    drawText(450, 717, 'Real Time Withdrawal'),
    drawText(309, 704, 'Settlement Date:'),
    drawText(450, 704, '20-Oct-2025'),
    drawText(309, 691, 'Market Price Per Unit:'),
    drawText(450, 691, '$118.425600 USD'),
    drawText(309, 678, 'Shares Sold:'),
    drawText(450, 678, '1'),
    drawText(455, 678, ',250'),

    drawText(34, 730, 'Reference Number:'),
    drawText(169, 730, 'WRC0001001'),
    drawText(34, 717, 'Savings Plan:'),
    drawText(169, 717, 'Demo Corp Share Holdings USD'),
    drawText(34, 704, 'Fund'),
    drawText(169, 704, 'Demo Corp, Inc - Class A NASDAQ'),
    drawText(34, 691, 'Source of Money:'),
    drawText(169, 691, 'Employee'),
    drawText(34, 678, 'Delivery Method:'),
    drawText(169, 678, 'Wire to bank account'),

    drawText(34, 623, 'Gross Proceeds'),
    drawText(485, 623, '$148,032.00 USD'),
    drawText(34, 611, 'Wire Fee'),
    drawText(495, 611, '$-15.00 USD'),
    drawText(34, 599, 'Brokerage Commission'),
    drawText(498, 599, '$-5.40 USD'),
    drawText(34, 587, 'Supplemental Transaction Fee'),
    drawText(498, 587, '$-3.85 USD'),
    drawText(425, 566, 'Net Proceeds: $148,007.75 USD', { font: 'F2', size: 8.5 }),

    // Blok 2 na tej samej stronie
    ...buildWithdrawalFrame(30, 520, 552, 'Withdrawal on January 22, 2026'),
    drawText(34, 490, 'Reference Number:'),
    drawText(169, 490, 'WRC0001002'),
    drawText(309, 490, 'Withdrawal Type:'),
    drawText(450, 490, 'Ad Hoc'),
    drawText(34, 477, 'Savings Plan:'),
    drawText(169, 477, 'Demo Corp Share Holdings USD'),
    drawText(309, 477, 'Transaction Type:'),
    drawText(450, 477, 'Real Time Withdrawal'),
    drawText(34, 464, 'Fund'),
    drawText(169, 464, 'Demo Corp, Inc - Class A NASDAQ'),
    drawText(309, 464, 'Settlement Date:'),
    drawText(450, 464, '23-Jan-2026'),
    drawText(34, 451, 'Source of Money:'),
    drawText(169, 451, 'Employee'),
    drawText(309, 451, 'Market Price Per Unit:'),
    drawText(450, 451, '$134.612500 USD'),
    drawText(34, 438, 'Delivery Method:'),
    drawText(169, 438, 'Wire to bank account'),
    drawText(309, 438, 'Shares Sold:'),
    drawText(450, 438, '180'),

    drawText(34, 383, 'Gross Proceeds'),
    drawText(488, 383, '$24,230.25 USD'),
    drawText(34, 371, 'Wire Fee'),
    drawText(495, 371, '$-15.00 USD'),
    drawText(34, 359, 'Brokerage Commission'),
    drawText(498, 359, '$-4.25 USD'),
    drawText(428, 326, 'Net Proceeds: $24,211.00 USD', { font: 'F2', size: 8.5 }),
].join('\n') + '\n';

// Strona 2: wypłata gotówki bez sprzedaży akcji (test negatywny - musi zostać pominięta)
const wP2 = [
    ...buildTableFrame(30, 760, 552, 85, [165, 305, 455], 'Withdrawal on March 5, 2026'),
    drawText(34, 730, 'Reference Number:'),
    drawText(169, 730, 'WRC0001003'),
    drawText(309, 730, 'Withdrawal Type:'),
    drawText(459, 730, 'Cash'),
    drawText(34, 716, 'Delivery Method:'),
    drawText(169, 716, 'Wire to bank account'),
    drawText(309, 716, 'Net Proceeds:'),
    drawText(459, 716, '$500.00 USD'),
].join('\n') + '\n';

buildPdf(WITHDRAWAL_OUT_PATH, [wP1, wP2]);
console.log(`Generated fixture PDF: ${WITHDRAWAL_OUT_PATH} (${fs.statSync(WITHDRAWAL_OUT_PATH).size} bytes)`);


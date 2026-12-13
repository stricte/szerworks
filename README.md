# Analizator RSU Shareworks (FIFO)

Aplikacja webowa działająca w **100% lokalnie (offline-first)** do analizy portfela akcji **RSU** (np. z platformy Morgan Stanley Shareworks), rozliczania sprzedaży metodą **FIFO** oraz szacowania polskiego **podatku Belki (19%)**.

- **Wersja na żywo (GitHub Pages)**: https://stricte.github.io/szerworks/

## Zabezpieczenia i prywatność (tryb offline + CSP)

- **Zero zewnętrznych połączeń i CDN-ów**: wszystkie biblioteki i style znajdują się lokalnie w repozytorium ([`styles.css`](styles.css), [`app.js`](app.js), [`vendor/chart.umd.min.js`](vendor/chart.umd.min.js), [`vendor/pdf.min.js`](vendor/pdf.min.js), [`vendor/pdf.worker.min.js`](vendor/pdf.worker.min.js)). Aplikacja nie ładuje żadnych skryptów, czcionek ani workerów z zewnętrznych serwerów.
- **Ścisła polityka Content-Security-Policy (CSP)** w [`index.html`](index.html):
  - `connect-src 'none'` — przeglądarka blokuje na poziomie silnika wszelkie próby wysyłania danych przez `fetch`, `XHR`, `WebSocket` czy `sendBeacon`.
  - `form-action 'none'`, `object-src 'none'`, `base-uri 'none'`.
  - `script-src 'self'` (brak inline `<script>`) oraz `worker-src 'self' blob:`.
  - `meta name="referrer" content="no-referrer"`.
- **Utwardzony odczyt PDF (`PDF.js 3.11.174`)**: parser działa lokalnie w przeglądarce z opcjami `isEvalSupported: false` i `disableFontFace: true`. Surowy plik PDF oraz dane osobowe nie są nigdzie zapisywane — w `localStorage` trafiają wyłącznie wyekstrahowane wpisy transakcji (`date`, `type`, `qty`, `price`, `desc`).
- **Jak zweryfikować samodzielnie**: otwórz w przeglądarce **DevTools → Network** przed wgraniem pliku PDF — zobaczysz wyłącznie lokalne zasoby i zero żądań wychodzących na zewnątrz.

## Najważniejsze funkcje

- **Lokalny import całych raportów PDF (PDF.js)**: Wgraj pojedyncze potwierdzenie lub wielostronicowy raport *Statement of Account* PDF z Shareworks (kliknięciem albo metodą *drag & drop*, także wiele plików naraz). Wszystkie strony są parsowane lokalnie w przeglądarce z automatycznym wyłapaniem sekcji *Release* (vesting) oraz *Sale* / *Withdrawal on* (sprzedaż).
- **Wykrywanie duplikatów**: Ponowne wgranie tego samego raportu PDF, tekstu lub pliku CSV automatycznie pomija już zapisane transakcje (`mergeTransactions`).
- **Wycena na żywo (USD i PLN)**: Zmiana aktualnej ceny akcji oraz kursu `USD/PLN` w górnym pasku natychmiast przelicza cały dashboard bez przeładowania strony.
- **4 karty KPI**:
  - Posiadane akcje, liczba otwartych lotów oraz bieżąca wartość portfela (USD i PLN).
  - Niezrealizowany wynik otwartych partii względem ceny z dnia vestingu (FMV) w USD, PLN i procentowo.
  - Podział obecnie posiadanych akcji na partie „Na plusie” i „Na minusie” (liczba akcji, wartość oraz pasek proporcji).
  - Podsumowanie zrealizowanych sprzedaży oraz szacunkowy podatek 19% liczony od pełnego przychodu (przy koszcie nabycia RSU = 0 zł).
- **4 sposoby wprowadzania transakcji**:
  1. **Import PDF** *(domyślna zakładka)* — obsługa całych raportów PDF z Shareworks (kliknięcie lub *drag & drop*).
  2. **Dodaj ręcznie** — formularz (`VEST` / `SELL`, data, ilość, cena USD, opis/grant).
  3. **Wklej tekst** — parser tekstu skopiowanego z PDF/Shareworks (`Ctrl+A` → `Ctrl+C`, wiele bloków naraz) oraz prostych wierszy CSV/TSV.
  4. **CSV** — import pliku `.csv` (kliknięcie lub *drag & drop*, separatory `,`, `;`, `\t`).
- **Silnik FIFO i ostrzeżenia spójności**: Chronologiczne parowanie sprzedaży z najstarszymi otwartymi partiami (w tym samym dniu `VEST` przed `SELL`) z powiadomieniem, jeśli sprzedaż przekracza dostępne akcje.
- **Wykres Chart.js (`4.4.8`)**: Wykres słupkowy zysku/straty (USD) dla każdego otwartego lotu (zielony = na plusie, czerwony = na minusie) z interaktywnymi tooltipami.
- **3 tabele analityczne z podsumowaniami**: Otwarte loty (po FIFO), Historia sprzedaży (z rozpiską zdjętych lotów i podatkiem 19%) oraz Wszystkie wprowadzone transakcje (z opcją usunięcia).
- **Trwałość danych i eksport**: Automatyczny zapis w `localStorage` przeglądarki, przywracanie danych przykładowych, eksport do pliku `.csv` (UTF-8 z BOM dla Excela) oraz czyszczenie danych z oknem potwierdzenia.

## Jak uruchomić

### 1. Online (GitHub Pages)
Otwórz aplikację bezpośrednio pod adresem: **https://stricte.github.io/szerworks/** (najlepiej w oknie prywatnym/Incognito, które dodatkowo izoluje pamięć `localStorage` i wyłącza rozszerzenia).

### 2. Lokalnie z własnego komputera (zalecane dla 100% trybu offline)
Sklonuj lub pobierz repozytorium i uruchom prosty lokalny serwer HTTP w katalogu projektu:
```bash
python3 -m http.server 8000 --bind 127.0.0.1
```
Następnie otwórz w przeglądarce adres `http://127.0.0.1:8000` (działa nawet przy całkowicie wyłączonym internecie).

## Obsługiwane formaty danych

### Plik lub wiersze CSV
Obsługiwane są separatory `,`, `;` oraz tabulator (`\t`), a także polskie i angielskie formaty dat (`YYYY-MM-DD`, `DD.MM.YYYY`, `DD-MMM-YYYY`, `MMM DD, YYYY`, `MM/DD/YYYY`).

```csv
Data,Typ,Ilosc,Cena,Opis
2025-11-15,VEST,25,100.00,RSU-GRANT-2025
2026-02-20,SELL,10,125.00,Sprzedaż
```

Obsługiwane typy operacji: `VEST` / `RELEASE` oraz `SELL` / `SALE`.

### Tekst lub raport PDF z Shareworks
```text
Grant Name: RSU-GRANT-2025
Release Date: 15-Nov-2025
Release Price: $100.00 USD
Number of Restricted Awards Disbursed: 25
```

## Testy

Repozytorium zawiera zestaw testów automatycznych opartych o wbudowany runner Node.js (`node:test`) oraz zanonimizowane, 4-kolumnowe pliki testowe PDF odzwierciedlające strukturę raportów *Share Units - Release* i *Withdrawal / Sale* z Shareworks:

```bash
node --test
```

- [`tests/app.test.mjs`](tests/app.test.mjs) — testy parserów binarnych PDF (przez lokalną bibliotekę `PDF.js`), rekonstrukcji wierszy tabel 4-kolumnowych, deduplikacji do 6 miejsc po przecinku, silnika FIFO, eksportu/importu CSV oraz polityki CSP/offline.
- [`tests/fixtures/shareworks_release_table.pdf`](tests/fixtures/shareworks_release_table.pdf) oraz [`tests/fixtures/shareworks_withdrawal_sale.pdf`](tests/fixtures/shareworks_withdrawal_sale.pdf) — fikcyjne pliki testowe PDF (można je wgrać bezpośrednio w przeglądarce w zakładce **Import PDF**), generowane skryptem [`tests/generate-fixture-pdf.mjs`](tests/generate-fixture-pdf.mjs).

## Zastrzeżenie

Narzędzie ma charakter wyłącznie pomocniczy/informacyjny i nie stanowi porady podatkowej ani finansowej.

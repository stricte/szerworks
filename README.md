# Analizator RSU Shareworks (FIFO)

Jednoplikowa aplikacja webowa do analizy portfela akcji **RSU** (np. z platformy Morgan Stanley Shareworks), rozliczania sprzedaży metodą **FIFO** oraz szacowania polskiego **podatku Belki (19%)**.

- **Wersja na żywo (GitHub Pages)**: https://stricte.github.io/szerworks/

## Najważniejsze funkcje

- **Lokalny import całych raportów PDF (PDF.js)**: Wgraj pojedyncze potwierdzenie lub wielostronicowy raport *Statement of Account* PDF z Shareworks (kliknięciem albo metodą *drag & drop*, także wiele plików naraz). Wszystkie strony są parsowane lokalnie w przeglądarce z automatycznym wyłapaniem sekcji *Release* (vesting) i *Sale* (sprzedaż).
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
- **Wykres Chart.js**: Wykres słupkowy zysku/straty (USD) dla każdego otwartego lotu (zielony = na plusie, czerwony = na minusie) z interaktywnymi tooltipami.
- **3 tabele analityczne z podsumowaniami**: Otwarte loty (po FIFO), Historia sprzedaży (z rozpiską zdjętych lotów i podatkiem 19%) oraz Wszystkie wprowadzone transakcje (z opcją usunięcia).
- **Trwałość danych i eksport**: Automatyczny zapis w `localStorage` przeglądarki, przywracanie danych przykładowych, eksport do pliku `.csv` (UTF-8 z BOM dla Excela) oraz czyszczenie danych z oknem potwierdzenia.

## Jak uruchomić

Aplikacja nie wymaga instalacji zależności ani procesu budowania — całość znajduje się w jednym pliku [`index.html`](index.html) (korzystającym z Tailwind CSS, Chart.js oraz PDF.js przez CDN).

### 1. Online (GitHub Pages)
Otwórz aplikację bezpośrednio pod adresem: **https://stricte.github.io/szerworks/**

### 2. Bezpośrednio z dysku w przeglądarce
Otwórz plik `index.html` dwuklikiem w dowolnej nowoczesnej przeglądarce (Chrome, Firefox, Safari, Edge).

### 3. Przez lokalny serwer HTTP
```bash
python3 -m http.server 8000
```
Następnie otwórz w przeglądarce adres `http://localhost:8000`.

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

## Prywatność i zastrzeżenie

Wszystkie dane i pliki PDF są przetwarzane oraz zapisywane wyłącznie lokalnie w Twojej przeglądarce (`localStorage` + `PDF.js`) — nic nie jest wysyłane na zewnętrzne serwery. Narzędzie ma charakter wyłącznie pomocniczy/informacyjny i nie stanowi porady podatkowej ani finansowej.

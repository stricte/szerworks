# Analizator RSU Shareworks (FIFO)

Jednoplikowa aplikacja webowa do analizy portfela akcji **RSU** (np. z platformy Morgan Stanley Shareworks), rozliczania sprzedaży metodą **FIFO** oraz szacowania polskiego **podatku Belki (19%)**.

## Najważniejsze funkcje

- **Wycena na żywo (USD i PLN)**: Zmiana aktualnej ceny akcji oraz kursu `USD/PLN` w górnym pasku natychmiast przelicza cały dashboard bez przeładowania strony.
- **4 karty KPI**:
  - Posiadane akcje, liczba otwartych lotów oraz bieżąca wartość portfela (USD i PLN).
  - Niezrealizowany wynik otwartych partii względem ceny z dnia vestingu (FMV) w USD, PLN i procentowo.
  - Podział obecnie posiadanych akcji na partie „Na plusie” i „Na minusie” (liczba akcji, wartość oraz pasek proporcji).
  - Podsumowanie zrealizowanych sprzedaży oraz szacunkowy podatek 19% liczony od pełnego przychodu (przy koszcie nabycia RSU = 0 zł).
- **3 sposoby wprowadzania transakcji**:
  1. **Dodaj ręcznie** (`VEST` / `SELL`, data, ilość, cena USD, opis/grant).
  2. **Wklej z Shareworks** — wbudowany parser surowego tekstu z potwierdzeń *RSU Release* (obsługuje również wklejenie wielu potwierdzeń naraz) oraz wierszy CSV/TSV.
  3. **Import pliku `.csv`** — poprzez wybór pliku lub przeciągnięcie i upuszczenie (*drag & drop*).
- **Silnik FIFO i ostrzeżenia spójności**: Chronologiczne parowanie sprzedaży z najstarszymi otwartymi partiami (w tym samym dniu `VEST` przed `SELL`) z powiadomieniem, jeśli sprzedaż przekracza dostępne akcje.
- **Wykres Chart.js**: Wykres słupkowy zysku/straty (USD) dla każdego otwartego lotu (zielony = na plusie, czerwony = na minusie) z interaktywnymi tooltipami.
- **3 tabele analityczne z podsumowaniami**: Otwarte loty (po FIFO), Historia sprzedaży (z rozpiską zdjętych lotów i podatkiem 19%) oraz Wszystkie wprowadzone transakcje (z opcją usunięcia).
- **Trwałość danych i eksport**: Automatyczny zapis w `localStorage` przeglądarki, przycisk przywracania danych przykładowych, eksport do pliku `.csv` (UTF-8 z BOM dla Excela) oraz czyszczenie danych z oknem potwierdzenia.

## Jak uruchomić

Aplikacja nie wymaga instalacji zależności ani procesu budowania — całość znajduje się w jednym pliku [`index.html`](index.html) (korzystającym z Tailwind CSS i Chart.js przez CDN).

### 1. Bezpośrednio w przeglądarce
Otwórz plik `index.html` dwuklikiem w dowolnej nowoczesnej przeglądarce (Chrome, Firefox, Safari, Edge).

### 2. Przez lokalny serwer HTTP
```bash
python3 -m http.server 8000
```
Następnie otwórz w przeglądarce adres `http://localhost:8000`.

### 3. GitHub Pages (opcjonalnie)
Jeśli repozytorium ma status publiczny, w ustawieniach repozytorium na GitHubie (**Settings → Pages**) możesz wybrać źródło **Deploy from a branch**, gałąź `main` oraz katalog `/ (root)`.

## Obsługiwane formaty danych

### Plik lub wiersze CSV
Obsługiwane są separatory `,`, `;` oraz tabulator (`\t`), a także polskie i angielskie formaty dat (`YYYY-MM-DD`, `DD.MM.YYYY`, `DD-MMM-YYYY`, `MMM DD, YYYY`, `MM/DD/YYYY`).

```csv
Data,Typ,Ilosc,Cena,Opis
2025-11-15,VEST,25,100.00,RSU-GRANT-2025
2026-02-20,SELL,10,125.00,Sprzedaż
```

Obsługiwane typy operacji: `VEST` / `RELEASE` oraz `SELL` / `SALE`.

### Tekst skopiowany z Shareworks
```text
Grant Name: RSU-GRANT-2025
Release Date: 15-Nov-2025
Release Price: $100.00 USD
Number of Restricted Awards Disbursed: 25
```

## Prywatność i zastrzeżenie

Wszystkie dane są przetwarzane i zapisywane wyłącznie lokalnie w pamięci `localStorage` Twojej przeglądarki — nic nie jest wysyłane na zewnętrzne serwery. Narzędzie ma charakter wyłącznie pomocniczy/informacyjny i nie stanowi porady podatkowej ani finansowej.

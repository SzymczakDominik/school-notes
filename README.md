# Uczelnia Domi — notatki z trychologii (PWA)

Aplikacja do prywatnego użytku: zamienia zdjęcia odręcznych notatek, slajdów i PDF-ów w **transkrypcję** i **opracowaną notatkę do nauki**
(Vertex AI / Gemini), z edycją, ilustracjami ze źródła i eksportem do PDF. Główne urządzenie: iPhone (Safari → „Dodaj do ekranu początkowego”).

Przebieg: otwórz przedmiot → zrób zdjęcia / wybierz pliki / zaimportuj PDF → sprawdź miniatury (obróć, zmień kolejność, usuń) → *Generuj notatkę* → popraw → *Eksportuj PDF*.

```
frontend/   PWA (czysty JS, bez budowania) → GitHub Pages
backend/    FastAPI na Cloud Run → Vertex AI (Gemini); weryfikacja tokenu Google, tylko Twoje konto
PROJECT_CONTEXT.md   stały kontekst projektu, dołączany do instrukcji dla Gemini
e2e/        test przebiegu w przeglądarce (Playwright, emulacja iPhone'a)
```

## Jak to działa (bezpieczeństwo)
- Frontend **nie zawiera żadnych kluczy** Vertex AI. Wywołuje wyłącznie API backendu, wysyłając token logowania Google (ID token).
- Backend sprawdza token (`aud` = Twój Client ID, `email_verified`) i **odrzuca każde konto inne niż `ALLOWED_EMAIL`** (HTTP 403). Dodatkowo CORS tylko dla Twojej strony, limit żądań i `--max-instances 2`.
- Do Vertex AI backend używa konta usługi z jedną rolą: `roles/aiplatform.user`. Dane uwierzytelniające żyją w Cloud Run (tożsamość usługi) — nie w repozytorium.
- Notatki i zdjęcia są w IndexedDB na telefonie. Do chmury trafiają tylko zdjęcia wysyłane do opracowania. **Nie wysyłaj zdjęć z danymi identyfikującymi pacjentów** (aplikacja przypomina o tym i prosi model o pomijanie takich danych).

## 1. Google Cloud (jednorazowo)
1. Utwórz projekt w [Google Cloud Console](https://console.cloud.google.com) z włączonymi płatnościami; zainstaluj `gcloud` i zaloguj się: `gcloud auth login`.
2. **Logowanie Google (OAuth):** *APIs & Services → Credentials → Create credentials → OAuth client ID → Web application*.
   - *Authorized JavaScript origins*: `https://TWOJ-LOGIN.github.io` (bez ścieżki repozytorium) oraz opcjonalnie `http://localhost:8099` do testów.
   - Skonfiguruj ekran zgody (typ *External*, status *Testing*, dodaj siebie jako *Test user*). Skopiuj **Client ID** (to wartość publiczna).
3. **Wdróż backend** (z katalogu głównego repozytorium):
   ```bash
   PROJECT_ID=twoj-projekt \
   GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com \
   ALLOWED_EMAIL=twoj.adres@gmail.com \
   ALLOWED_ORIGINS=https://TWOJ-LOGIN.github.io \
   ./backend/deploy.sh
   ```
   Skrypt włącza API, tworzy konto usługi `trycho-api-sa` z rolą `roles/aiplatform.user`, kopiuje `PROJECT_CONTEXT.md` do obrazu i wdraża usługę. Na końcu wypisuje adres (`https://trycho-api-….run.app`).
   - Opcje: `REGION`, `VERTEX_LOCATION` (domyślnie `global`; opcja `eu` = multiregion UE, ale u części kont zwraca błąd rozliczeń), `GEMINI_MODEL` (lista po przecinku, domyślnie `gemini-3.5-flash,gemini-3.8-flash`; przy błędzie 404 backend próbuje kolejny model). Modele Gemini są wycofywane — `gemini-2.5-pro` zwraca 404 po dacie wycofania; aktualną listę sprawdź w dokumentacji Vertex AI („Model versions and lifecycle”).
   - `--allow-unauthenticated` jest celowe: przeglądarka nie może użyć IAM Cloud Run; dostęp chroni weryfikacja tokenu w aplikacji.
4. Test: `curl https://ADRES/health` → `{"ok":true,"mock":false}`.

## 2. GitHub Pages
1. Wypchnij repozytorium na GitHub (np. `trycho-notes`). *Settings → Pages → Source: GitHub Actions*.
2. *Settings → Secrets and variables → Actions → Variables* (zakładka **Variables**, to nie sekrety): `API_URL` = adres Cloud Run, `GOOGLE_CLIENT_ID`.
3. Push na `main` uruchamia workflow „Publikacja na GitHub Pages”. Adres: `https://TWOJ-LOGIN.github.io/NAZWA-REPO/`. Wszystkie ścieżki są względne, więc działa pod nazwą repozytorium.
4. Zmiana `PROJECT_CONTEXT.md` wymaga ponownego `./backend/deploy.sh`.

## 3. Instalacja na iPhonie
Safari → otwórz adres strony → **Udostępnij** → **Dodaj do ekranu początkowego** → **Dodaj**. Aplikacja działa w trybie pełnoekranowym; zapisane notatki otwierają się bez internetu. Generowanie wymaga połączenia (offline pojawia się baner, a przycisk jest wyłączony). Przy pierwszym generowaniu zaloguj się kontem Google; token ważny ok. godziny, potem logowanie powtarza się automatycznie jednym stuknięciem.

## Lokalnie (test bez Google Cloud)
```bash
cd backend && cp ../PROJECT_CONTEXT.md . && pip install -r requirements-dev.txt && python -m pytest -q tests
MOCK_AI=1 DEV_AUTH=1 ALLOWED_ORIGINS=http://localhost:8099 uvicorn main:app --port 8080   # atrapa AI, bez logowania
node e2e/serve.js                                                                        # frontend pod /trycho-notes/
```
`MOCK_AI` i `DEV_AUTH` są ignorowane na Cloud Run (gdy ustawione `K_SERVICE`). Test przeglądarkowy: `NODE_PATH=$(npm root -g) node e2e/flow.js` (wymaga Playwright; w `config.js` wstaw `API_URL` lokalnego backendu i `DEV_AUTH:true`, test robi to sam).

## Przenoszenie notatek iPhone ⇄ iPad i kopia zapasowa
- Notatka: *⋯ → Eksportuj notatkę do pliku*; cały przedmiot: *⋯ → Eksportuj przedmiot do pliku*. Powstaje plik `.trycho.json` (ze zdjęciami i ilustracjami). Wyślij go AirDropem, zapisz w Plikach lub na iCloud Drive.
- Na drugim urządzeniu: ekran główny → *Importuj z pliku* i wskaż plik. Ponowny import tej samej notatki dodaje kopię („(kopia)”), niczego nie nadpisuje.
- Plik służy też jako kopia zapasowa. Gotowe PDF-y możesz otwierać na iPadzie bez importu.
- Test: `NODE_PATH=$(npm root -g) node e2e/transfer.js`.

## Data zajęć i czcionka
- Każda notatka ma pole **Data zajęć** (domyślnie dzisiaj). Widać ją w liście notatek i w nagłówku PDF, a lista jest sortowana od najnowszych zajęć.
- Przycisk **Aa Układ** w widoku notatki przełącza podgląd i PDF między trzema układami: Times (domyślnie, zwykły), **Zeszyt** (Kalam, etykiety akapitów w lewym marginesie, bordowe nagłówki, pogrubienia jako zakreślacz, data „Wykład z dnia…”; układ opcjonalny, można w każdej chwili wrócić do Times) oraz pismem odręcznym (Kalam, licencja OFL w `frontend/fonts/LICENSE-Kalam.txt`; tytuły, nagłówki i tabele zostają w Times). Systemowych czcionek iOS (np. Noteworthy, Bradley Hand) nie da się osadzić w PDF, dlatego użyłem czcionki dołączonej do aplikacji.

## Uwagi
- Duże materiały są wysyłane w częściach (po 4 strony). Ukończone części są zapamiętane — „Ponów próbę” wznawia od błędnej, bez utraty zdjęć.
- Zdjęcia są zmniejszane do 2000 px (JPEG). Obrót zmienia zapisany obraz.
- W notatce: `{{fig:ID}}` = ilustracja (wykadrowany fragment lub całe zdjęcie), `> **Uzupełnienie AI:**` = treść spoza zajęć, `[do weryfikacji]` / `[nieczytelne]` są podświetlane.
- Czcionka PDF: Liberation Serif — wolny, metrycznie zgodny zamiennik Times New Roman z polskimi znakami (licencja w `frontend/fonts/LICENSE-Liberation.txt`). Znaki ⁺ i ⁻ są w PDF zastępowane przez + i −.
- iOS może usunąć dane stron, z których długo nie korzystasz; zainstalowana aplikacja jest na to odporniejsza, a aplikacja prosi o trwały zapis. Ważne PDF-y warto zachować w Plikach.

## Edytor notatki

Przycisk **✎ Edytuj** otwiera edytor blokowy: każdy akapit, nagłówek, lista, tabela, ilustracja i schemat to osobny blok, który można poprawiać w miejscu.
- Pasek u góry: **B** (pogrubienie, w układzie Zeszyt jako zakreślacz), *I*, cofnij, dodaj blok, wstaw ilustrację.
- Aktywny blok ma przyciski: przenieś w górę/w dół, dodaj poniżej, menu (zmiana typu: akapit, akapit z etykietą, sekcja, podsekcja, punkty, numeracja, cytat, komentarz; duplikuj; usuń; dla nagłówka także przeniesienie całej sekcji).
- Listy: Enter dodaje punkt, pusty punkt kończy listę, Tab wcina. Tabele: dodawanie i usuwanie wierszy i kolumn. Ilustracje: suwak szerokości.
- **Schematy SVG** (przepływ, cykl, pojęcie z elementami) tworzy się z listy etykiet, skalują się proporcjonalnie i trafiają do PDF.
- Przycisk **</> Tekst** daje dostęp do surowego Markdown (zaawansowane).

## Kafel „Wyeksportowane PDF-y”
Każdy eksport PDF zapisuje się lokalnie (IndexedDB, magazyn `exports`, ostatnia wersja każdej notatki). Na ekranie przedmiotu pod listą zajęć pojawia się kafel z tymi plikami: dotknięcie otwiera okno z udostępnieniem, podglądem, pobraniem i usunięciem z listy. Usunięcie notatki lub przedmiotu usuwa też powiązane PDF-y; kopie nie są częścią pliku przenoszenia iPhone ⇄ iPad.

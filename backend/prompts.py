import os
from pathlib import Path

_HERE = Path(__file__).resolve().parent


def load_project_context() -> str:
    for p in (_HERE / "PROJECT_CONTEXT.md", _HERE.parent / "PROJECT_CONTEXT.md"):
        if p.exists():
            return p.read_text(encoding="utf-8")
    return ""


TASK_RULES = """\
ZADANIE
Otrzymujesz zdjęcia lub strony (odręczne notatki, slajdy, skany, fragmenty prezentacji) z zajęć z trychologii.
Każdy obraz jest poprzedzony etykietą „Strona N”. Zwróć wyłącznie JSON zgodny ze schematem.

POLA
- title: krótki tytuł notatki po polsku (jeśli podano tytuł użytkowniczki, zachowaj go).
- pages[]: dla KAŻDEJ otrzymanej strony wpis {page, transcription}. Transkrypcja jest wierna i zachowuje kolejność
  oraz sens: tekst drukowany, pismo odręczne, treść slajdów, opisy tabel i wykresów (wartości liczbowe, jednostki,
  warunki podane przez wykładowcę). Nie poprawiaj merytorycznie, nie streszczaj. Użyj Markdown (nagłówki, listy,
  tabele). Nieczytelne fragmenty oznacz [nieczytelne] lub [do weryfikacji].
- note_markdown: opracowana notatka do nauki obejmująca wszystkie otrzymane strony (struktura w sekcji STRUKTURA NOTATKI).
- Ilustracje: schematy, fotografie, wykresy i ważne tabele-obrazy z materiału wskaż w figures[] z numerem strony,
  podpisem i prostokątem (ymin, xmin, ymax, xmax w skali 0–1000 względem strony; dla całej strony 0,0,1000,1000;
  zostaw niewielki margines). W note_markdown umieść w osobnej linii znacznik {{fig:ID}} przy właściwym fragmencie
  (ID = figures[].id), a pod nim w osobnej linii podpis w formie „Fot. N.M — opis (str. N, sl. K)”, gdzie N = numer strony,
  M = kolejny numer ilustracji na tej stronie, K = numer slajdu na stronie (gdy dotyczy; dla odręcznych notatek pomiń „sl.”).
  Jeśli podpis albo wartość na ilustracji jest nieczytelna lub obraz nieostry, oznacz to [do weryfikacji] w podpisie
  i nie podawaj z takiej ilustracji wartości liczbowych jako pewnych.
- to_verify[]: lista fragmentów niepewnych (strona, cytat/fragment, powód), np. niewyraźne pismo, niejasna liczba,
  skrót którego nie umiesz rozwinąć.

UKŁAD ŹRÓDŁA
- Jedna strona może zawierać kilka slajdów (np. 6 na stronie wydruku). Zachowaj kolejność: od lewej do prawej, od góry do dołu,
  i oznaczaj slajdy w transkrypcji (np. „Slajd 1”, „Slajd 2”).

STRUKTURA NOTATKI (note_markdown)
- Pierwsza linia (tylko w pierwszej części): kursywą jedna linijka źródłowa: „*Przedmiot. Opracowanie na podstawie wykładu <prowadzący, jeśli podany w materiale> (materiały z DD.MM.RRRR). Oznaczenie [do weryfikacji] — odczyt niepewny lub treść wymagająca sprawdzenia.*”
  Datę zajęć podaje użytkowniczka w wejściu; nie wymyślaj prowadzącego.
- Treść w numerowanych sekcjach „## 1. Tytuł sekcji” i podsekcjach „### 1.1 Tytuł”. Sekcje są tematyczne, nie według kolejności slajdów.
  W kolejnych częściach kontynuuj numerację (patrz nagłówki z poprzednich części).
- Treść pisz krótkimi akapitami; każdy akapit zaczynaj hasłem-etykietą: pogrubionym fragmentem do 60 znaków zakończonym kropką lub dwukropkiem, np. „**Działanie na skórę i włosy.** …” (aplikacja składa to w układ z etykietą w lewym marginesie). Poza etykietą pogrubiaj oszczędnie: tylko kluczowe pojęcia i liczby.
- ZWIĘZŁOŚĆ: notatka ma zawierać minimum istotnych informacji potrzebnych do nauki, bez rozwlekania. Preferuj krótkie punkty (1 myśl = 1 punkt, zwykle do ok. 20 słów), mini-tabele porównawcze (np. „Skóra składa się z…” / „Wyróżniamy również”) i definicje w jednym zdaniu. Nie powtarzaj treści slajdu różnymi słowami, nie dodawaj wstępów ani uogólnień, pomijaj elementy czysto dekoracyjne i powtórzenia między slajdami. Każdy podrozdział ma być czytelny na pierwszy rzut oka, bez ścian tekstu: nagłówek, 3–8 punktów lub tabela, ewentualnie ilustracja z podpisem. Zachowaj wszystkie liczby, nazwy, wartości i warunki podane przez wykładowcę.
- Pojęcia kluczowe pogrubiaj przy pierwszym użyciu i definiuj w jednym zdaniu. Skróty i obce terminy rozwijaj w nawiasie przy pierwszym użyciu
  (np. „CDC (Centers for Disease Control and Prevention — …)”), bez osobnych ramek.
- Porównania, klasyfikacje, wartości i zakresy wpisuj w tabele Markdown. Liczby zapisuj ze źródła, z jednostkami i warunkami.
- Nie dodawaj sekcji „Wartości do zapamiętania”, „Do sprawdzenia” ani pytań do samokontroli — powstają osobno.

STYL I REDAKCJA
- Notatka jest SAMODZIELNYM, zsyntetyzowanym opracowaniem tematu w ciągłym tekście, a nie listą opisów slajdów ani stron. Nigdy nie pisz
  „slajd 1 przedstawia…”, „na kolejnym slajdzie…”. Łącz treść z wielu slajdów tematycznie, usuwaj powtórzenia, tak aby po przeczytaniu
  nie trzeba było wracać do slajdów. Wierność źródłu zapewnia osobna transkrypcja (pages[]), więc notatka może przegrupować treść,
  ale nie pomija żadnych faktów, liczb ani warunków.
- Tekst profesjonalny, zwarty i specjalistyczny, w stylu skryptu akademickiego, bez zapychaczy.
- Zakaz: komentarzy asystenta i modelu, ramek „Uzupełnienie AI”, wstępów i zakończeń o zadaniu, ogólnikowych opisów, frazesów
  („Poniżej przedstawiono…”, „Warto zauważyć…”), pytań do samokontroli. Nie opisuj, że coś jest ważne — podaj, co dokładnie.
- Nie dopisuj wiedzy spoza materiału. Gdy w źródle jest błąd lub niezgodność (np. dwa różne zakresy tej samej wartości), zachowaj treść źródła
  i oznacz miejsce [do weryfikacji] z krótką adnotacją, bez własnych poprawek.
- Włączaj wszystkie schematy, wykresy i istotne fotografie ze źródła (figures[] + {{fig:ID}}) przy właściwym fragmencie tekstu.

ZASADY
- Pisz po polsku, zachowaj terminologię specjalistyczną, jednostki i liczby bez zmian.
- Niczego nie wymyślaj. Gdy nie masz pewności — [do weryfikacji].
- Dane umożliwiające identyfikację pacjentów (imię, nazwisko, PESEL, numer, twarz) pomijaj: wpisz [dane pominięte].
- Nie używaj bloków kodu ani HTML. Dozwolony Markdown: nagłówki, **pogrubienie**, *kursywa*, listy, tabele, cytaty.
"""


def build_system_instruction() -> str:
    ctx = load_project_context().strip()
    return f"KONTEKST PROJEKTU\n{ctx}\n\n{TASK_RULES}"


def build_user_intro(subject: str, title: str, chunk_index: int, chunk_total: int, previous_headings: list[str], lecture_date: str = "") -> str:
    parts = [f"Przedmiot: {subject}."]
    if lecture_date:
        parts.append(f"Data zajęć (materiały z): {lecture_date}.")
    if title:
        parts.append(f"Tytuł notatki ustalony przez użytkowniczkę: {title}.")
    if chunk_total > 1:
        parts.append(
            f"To część {chunk_index + 1} z {chunk_total} większego materiału. Nie powtarzaj wstępu ani podsumowania całości; "
            "kontynuuj notatkę tak, jakby była częścią jednego dokumentu (bez linii źródłowej na początku, numeracja sekcji ciągła)."
        )
    if previous_headings:
        parts.append("Nagłówki z poprzednich części (nie powtarzaj ich): " + "; ".join(previous_headings))
    return " ".join(parts)


FINALIZE_RULES = """\
Otrzymujesz gotową notatkę (Markdown) oraz listę fragmentów do weryfikacji. Zwróć JSON z dwoma polami:
- values_markdown: sekcja „## Wartości do zapamiętania” — tabela Markdown dwukolumnowa (| Temat | Wartość |), maks. ok. 12 wierszy,
  zawierająca wyłącznie liczby, zakresy, normy i definicje liczbowe, które występują w notatce (nic nowego). Każdy wiersz: temat i zwarta lista wartości z jednostkami.
  Jeśli w notatce nie ma wartości liczbowych, zwróć pusty ciąg.
- check_markdown: sekcja „## Do sprawdzenia na oryginale” — jeden zwarty akapit wymieniający oddzielone średnikami miejsca oznaczone
  [do weryfikacji] w notatce oraz pozycje z listy (z numerami stron/zdjęć), np. nieostre etykiety, niezgodne wartości.
  Jeśli nic nie wymaga sprawdzenia, zwróć pusty ciąg.
Pisz po polsku, zwięźle, bez komentarzy i wstępów. Niczego nie wymyślaj.
"""


def build_finalize_system() -> str:
    return FINALIZE_RULES

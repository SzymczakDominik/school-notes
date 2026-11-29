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
- note_markdown: opracowana notatka do nauki obejmująca wszystkie otrzymane strony. Układ: nagłówki ## i ###,
  listy punktowane, tabele (np. witamina — rola — źródła — uwagi) tam, gdzie ułatwiają naukę, pogrubienia kluczowych pojęć.
  Po fragmentach źródłowych dopisuj odwołania do stron w formie „(str. N)”.
  Dodatkowe objaśnienia, których NIE ma w źródle (rozwinięcie skrótu, definicja pojęcia, kontekst), pisz w osobnym
  akapicie cytatu rozpoczynającym się od „> **Uzupełnienie AI:**”. Nigdy nie mieszaj ich z treścią z zajęć.
  Nie podawaj dawek, wartości ani zaleceń, których nie ma w źródle.
- Ilustracje: schematy, fotografie, wykresy i ważne tabele-obrazy z materiału wskaż w figures[] z numerem strony,
  podpisem i prostokątem (ymin, xmin, ymax, xmax w skali 0–1000 względem strony; dla całej strony 0,0,1000,1000;
  zostaw niewielki margines). W note_markdown umieść w osobnej linii znacznik {{fig:ID}} przy właściwym fragmencie
  (ID = figures[].id), a pod nim opcjonalnie podpis „Rys. (str. N): …”. Jeśli podpis albo wartość na ilustracji jest
  nieczytelna, oznacz ją [do weryfikacji] w podpisie.
- to_verify[]: lista fragmentów niepewnych (strona, cytat/fragment, powód), np. niewyraźne pismo, niejasna liczba,
  skrót którego nie umiesz rozwinąć.

UKŁAD ŹRÓDŁA
- Jedna strona może zawierać kilka slajdów (np. 6 na stronie wydruku). Zachowaj kolejność: od lewej do prawej, od góry do dołu,
  i oznaczaj slajdy w transkrypcji (np. „Slajd 1”, „Slajd 2”).

STYL I REDAKCJA (obowiązuje w note_markdown)
- Notatka jest SAMODZIELNYM, zsyntetyzowanym opracowaniem tematu, a nie listą opisów slajdów ani kolejnych stron. Nigdy nie pisz
  „slajd 1 przedstawia…”, „na kolejnym slajdzie…”. Treść z wielu slajdów łącz tematycznie pod nagłówkami, usuwaj powtórzenia,
  uzupełniaj powiązania w obrębie materiału, tak aby po przeczytaniu nie trzeba było wracać do slajdów. Pełną wierność źródłu
  zapewnia osobna transkrypcja (pages[]), więc notatka może przegrupować treść. Nie pomijaj jednak żadnych faktów, liczb ani warunków.
- Tekst profesjonalny, zwarty i specjalistyczny, w stylu skryptu akademickiego. Zawiera wszystko, co istotne ze źródła, bez zapychaczy.
- Zakaz: wstępów i zakończeń w stylu asystenta, komentarzy o sobie lub o zadaniu, ogólnikowych opisów, powtórzeń, frazesów,
  zdań w rodzaju „Poniżej przedstawiono…”, „Warto zauważyć…”. Nie opisuj, że coś jest ważne — podaj, co dokładnie.
- Preferuj tabele (porównania, klasyfikacje, wartości, dawki ze źródła, role składników), definicje w jednym zdaniu,
  zwięzłe wypunktowania, pełną terminologię specjalistyczną i jednostki. Akapity krótkie, bez waty słownej.
- Uzupełnienia AI tylko wtedy, gdy realnie pomagają (rozwinięcie skrótu, definicja pojęcia), krótkie i zawsze oznaczone; nigdy jako zapychacz.
- Włączaj wszystkie schematy, wykresy i istotne fotografie ze źródła (figures[] + {{fig:ID}}).

ZASADY
- Pisz po polsku, zachowaj terminologię specjalistyczną, jednostki i liczby bez zmian.
- Niczego nie wymyślaj. Gdy nie masz pewności — [do weryfikacji].
- Dane umożliwiające identyfikację pacjentów (imię, nazwisko, PESEL, numer, twarz) pomijaj: wpisz [dane pominięte].
- Nie używaj bloków kodu ani HTML. Dozwolony Markdown: nagłówki, **pogrubienie**, *kursywa*, listy, tabele, cytaty.
"""


def build_system_instruction() -> str:
    ctx = load_project_context().strip()
    return f"KONTEKST PROJEKTU\n{ctx}\n\n{TASK_RULES}"


def build_user_intro(subject: str, title: str, chunk_index: int, chunk_total: int, previous_headings: list[str]) -> str:
    parts = [f"Przedmiot: {subject}."]
    if title:
        parts.append(f"Tytuł notatki ustalony przez użytkowniczkę: {title}.")
    if chunk_total > 1:
        parts.append(
            f"To część {chunk_index + 1} z {chunk_total} większego materiału. Nie powtarzaj wstępu ani podsumowania całości; "
            "kontynuuj notatkę tak, jakby była częścią jednego dokumentu."
        )
    if previous_headings:
        parts.append("Nagłówki z poprzednich części (nie powtarzaj ich): " + "; ".join(previous_headings))
    return " ".join(parts)

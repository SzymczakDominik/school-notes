"""Struktura odpowiedzi — używana zarówno jako schemat wyjścia Gemini, jak i odpowiedź API."""
from pydantic import BaseModel, Field


class PageIn(BaseModel):
    n: int = Field(ge=1, description="Numer strony/zdjęcia w całym materiale (od 1)")
    mime: str
    data: str = Field(description="Dane obrazu zakodowane w base64 (bez prefiksu data:)")


class ProcessIn(BaseModel):
    subject: str = Field(max_length=200)
    title: str = Field(default="", max_length=300)
    pages: list[PageIn]
    previous_headings: list[str] = Field(default_factory=list, max_length=60)
    chunk_index: int = 0
    chunk_total: int = 1
    lecture_date: str = Field(default="", max_length=20)


class PageTranscription(BaseModel):
    page: int = Field(description="Numer strony/zdjęcia zgodny z numerem z wejścia")
    transcription: str = Field(description="Wierna transkrypcja w Markdown, w kolejności źródła")


class Figure(BaseModel):
    id: str = Field(description="Krótki identyfikator, np. f1, f2")
    page: int
    caption: str = Field(description="Podpis ilustracji; [do weryfikacji] gdy nieczytelny")
    ymin: int = Field(ge=0, le=1000)
    xmin: int = Field(ge=0, le=1000)
    ymax: int = Field(ge=0, le=1000)
    xmax: int = Field(ge=0, le=1000)


class Verify(BaseModel):
    page: int
    fragment: str
    reason: str


class ProcessOut(BaseModel):
    title: str = Field(description="Proponowany tytuł notatki")
    pages: list[PageTranscription]
    note_markdown: str = Field(description="Opracowana notatka do nauki w Markdown")
    figures: list[Figure]
    to_verify: list[Verify]


class FinalizeIn(BaseModel):
    note_markdown: str = Field(max_length=400000)
    to_verify: list[Verify] = Field(default_factory=list, max_length=200)


class FinalizeOut(BaseModel):
    values_markdown: str
    check_markdown: str

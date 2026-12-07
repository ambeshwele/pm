from typing import Literal

from pydantic import BaseModel, Field, model_validator


class Card(BaseModel):
    id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    details: str


class Column(BaseModel):
    id: str = Field(min_length=1)
    title: str
    cardIds: list[str]


class Board(BaseModel):
    columns: list[Column]
    cards: dict[str, Card]

    @model_validator(mode="after")
    def check_references(self):
        column_ids = [column.id for column in self.columns]
        if len(column_ids) != len(set(column_ids)):
            raise ValueError("column ids must be unique")
        for key, card in self.cards.items():
            if card.id != key:
                raise ValueError(f"card key {key} does not match its id {card.id}")
        placed = [card_id for column in self.columns for card_id in column.cardIds]
        if sorted(placed) != sorted(self.cards):
            raise ValueError("every card must appear in exactly one column")
        return self


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    history: list[ChatMessage] = []


class ChatResponse(BaseModel):
    reply: str
    board: Board | None


# Structured output models for the AI. Structured outputs do not allow dict-shaped objects,
# so cards are a list here and converted to the stored Board shape afterwards.
class AICard(BaseModel):
    id: str
    title: str
    details: str


class AIColumn(BaseModel):
    id: str
    title: str
    cardIds: list[str]


class AIBoard(BaseModel):
    columns: list[AIColumn]
    cards: list[AICard]

    def to_board(self) -> Board:
        return Board(
            columns=[column.model_dump() for column in self.columns],
            cards={card.id: card.model_dump() for card in self.cards},
        )


class ChatResult(BaseModel):
    reply: str
    board: AIBoard | None

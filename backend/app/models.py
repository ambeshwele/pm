from typing import Literal

from pydantic import BaseModel, Field, model_validator

# Size limits. Every chat sends the board and history to a paid model, and the guest login
# is public, so requests are capped well above normal use.
MAX_TITLE = 200
MAX_DETAILS = 1000
MAX_COLUMNS = 10
MAX_CARDS = 100
MAX_MESSAGE = 4000
MAX_HISTORY = 20


class Card(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=MAX_TITLE)
    details: str = Field(max_length=MAX_DETAILS)


class Column(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=MAX_TITLE)
    cardIds: list[str]


class Board(BaseModel):
    columns: list[Column] = Field(max_length=MAX_COLUMNS)
    cards: dict[str, Card] = Field(max_length=MAX_CARDS)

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
    content: str = Field(max_length=MAX_MESSAGE)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE)
    # The frontend sends only the latest turns.
    history: list[ChatMessage] = Field(default=[], max_length=MAX_HISTORY)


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

from functools import cache

import anthropic

from app.models import Board, ChatMessage, ChatResult

MODEL = "claude-opus-5-5"
REFUSAL_REPLY = "Sorry, I can't help with that request."
TOO_LONG_REPLY = "Sorry, that answer got too long to finish. Please try a smaller request."

SYSTEM_PROMPT = """You are the assistant in a Kanban project management app. Each user message starts with the user's current board as JSON, followed by their request.

Board format:
- "columns": the columns in display order. Each has "id", "title" and "cardIds" (its cards, top to bottom).
- "cards": every card, each with "id", "title" and "details".
- Every card is in exactly one column's "cardIds".

You can answer questions about the board and change it: create, edit, move, reorder and delete cards, and rename columns. Do not add, remove or reorder columns.

Respond with:
- "reply": a short, friendly answer for the user. When you changed the board, say what you changed.
- "board": the complete updated board when you change anything, otherwise null.

When returning a board:
- Return the whole board, including everything you did not change.
- Keep existing ids. Give new cards a new unique id such as "card-<short random string>".
- Keep every card in exactly one column, and list in "cards" every card that appears in a column."""


@cache
def get_client() -> anthropic.Anthropic:
    # Reads ANTHROPIC_API_KEY from the environment. Created on first use so the app starts without a key.
    return anthropic.Anthropic()


def chat(board: Board, message: str, history: list[ChatMessage]) -> ChatResult:
    response = get_client().messages.parse(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": "medium"},
        system=SYSTEM_PROMPT,
        messages=[
            *(turn.model_dump() for turn in history),
            {"role": "user", "content": f"Current board:\n{board.model_dump_json()}\n\n{message}"},
        ],
        output_format=ChatResult,
    )
    if response.stop_reason == "max_tokens":
        return ChatResult(reply=TOO_LONG_REPLY, board=None)
    if response.stop_reason == "refusal" or response.parsed_output is None:
        return ChatResult(reply=REFUSAL_REPLY, board=None)
    return response.parsed_output

import anthropic
from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError

from app import ai, db
from app.auth import current_user
from app.models import ChatRequest, ChatResponse

INVALID_BOARD_NOTE = " (The board change was not valid, so it was not applied.)"
AI_UNAVAILABLE = "The AI is not available right now. Please try again in a moment."
# The AI costs money per message, so guests get a few each, with a cap across all guests.
GUEST_CHAT_LIMIT = 10
GUEST_DAILY_CHAT_LIMIT = 200

router = APIRouter(prefix="/api/chat")


def reserve_guest_chat(user_id: int) -> int:
    """Count this chat against the guest limits; returns its row id, or raises 429 when over."""
    row_id, mine, today = db.reserve_guest_chat(user_id)
    if mine > GUEST_CHAT_LIMIT:
        db.delete_guest_chat(row_id)
        raise HTTPException(
            status_code=429,
            detail=f"Guest accounts can send {GUEST_CHAT_LIMIT} AI messages. Thanks for trying it!",
        )
    if today > GUEST_DAILY_CHAT_LIMIT:
        db.delete_guest_chat(row_id)
        raise HTTPException(
            status_code=429, detail="The guest AI limit for today is used up. Please try again tomorrow."
        )
    return row_id


@router.post("")
def chat(body: ChatRequest, username: str = Depends(current_user)) -> ChatResponse:
    user_id = db.get_user_id(username)
    guest_chat = reserve_guest_chat(user_id) if username.startswith(db.GUEST_PREFIX) else None
    current = db.get_board(user_id)
    try:
        result = ai.chat(current, body.message, body.history)
    except anthropic.APIError:
        # A failed call does not use up one of the guest's messages.
        if guest_chat is not None:
            db.delete_guest_chat(guest_chat)
        raise HTTPException(status_code=503, detail=AI_UNAVAILABLE)
    if result.board is None:
        return ChatResponse(reply=result.reply, board=None)
    try:
        board = result.board.to_board()
    except ValidationError:
        return ChatResponse(reply=result.reply + INVALID_BOARD_NOTE, board=None)
    # Columns are fixed: the AI may rename them but not add, remove or reorder them.
    if [column.id for column in board.columns] != [column.id for column in current.columns]:
        return ChatResponse(reply=result.reply + INVALID_BOARD_NOTE, board=None)
    db.save_board(user_id, board)
    return ChatResponse(reply=result.reply, board=board)

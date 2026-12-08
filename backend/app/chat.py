from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError

from app import ai, db
from app.auth import current_user
from app.models import ChatRequest, ChatResponse

INVALID_BOARD_NOTE = " (The board change was not valid, so it was not applied.)"
# The AI costs money per message, so guests get a few each, with a cap across all guests.
GUEST_CHAT_LIMIT = 10
GUEST_DAILY_CHAT_LIMIT = 200

router = APIRouter(prefix="/api/chat")


def check_guest_limits(user_id: int) -> None:
    mine, today = db.guest_chat_counts(user_id)
    if mine >= GUEST_CHAT_LIMIT:
        raise HTTPException(
            status_code=429,
            detail=f"Guest accounts can send {GUEST_CHAT_LIMIT} AI messages. Thanks for trying it!",
        )
    if today >= GUEST_DAILY_CHAT_LIMIT:
        raise HTTPException(
            status_code=429, detail="The guest AI limit for today is used up. Please try again tomorrow."
        )


@router.post("")
def chat(body: ChatRequest, username: str = Depends(current_user)) -> ChatResponse:
    user_id = db.get_user_id(username)
    if username.startswith(db.GUEST_PREFIX):
        check_guest_limits(user_id)
        db.record_guest_chat(user_id)
    result = ai.chat(db.get_board(user_id), body.message, body.history)
    if result.board is None:
        return ChatResponse(reply=result.reply, board=None)
    try:
        board = result.board.to_board()
    except ValidationError:
        return ChatResponse(reply=result.reply + INVALID_BOARD_NOTE, board=None)
    db.save_board(user_id, board)
    return ChatResponse(reply=result.reply, board=board)

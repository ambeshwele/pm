from fastapi import APIRouter, Depends
from pydantic import ValidationError

from app import ai, db
from app.auth import current_user
from app.models import ChatRequest, ChatResponse

INVALID_BOARD_NOTE = " (The board change was not valid, so it was not applied.)"

router = APIRouter(prefix="/api/chat")


@router.post("")
def chat(body: ChatRequest, username: str = Depends(current_user)) -> ChatResponse:
    user_id = db.get_user_id(username)
    result = ai.chat(db.get_board(user_id), body.message, body.history)
    if result.board is None:
        return ChatResponse(reply=result.reply, board=None)
    try:
        board = result.board.to_board()
    except ValidationError:
        return ChatResponse(reply=result.reply + INVALID_BOARD_NOTE, board=None)
    db.save_board(user_id, board)
    return ChatResponse(reply=result.reply, board=board)

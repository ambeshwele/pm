from fastapi import APIRouter, Depends

from app import db
from app.auth import current_user
from app.models import Board

router = APIRouter(prefix="/api/board")


@router.get("")
def read_board(username: str = Depends(current_user)) -> Board:
    return db.get_board(db.get_user_id(username))


@router.put("")
def write_board(board: Board, username: str = Depends(current_user)) -> Board:
    db.save_board(db.get_user_id(username), board)
    return board

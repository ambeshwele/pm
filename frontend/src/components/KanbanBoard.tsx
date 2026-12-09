"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCorners,
  pointerWithin,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { ChatSidebar } from "@/components/ChatSidebar";
import { KanbanColumn } from "@/components/KanbanColumn";
import { KanbanCardPreview } from "@/components/KanbanCardPreview";
import { getBoard, saveBoard, SignedOutError } from "@/lib/api";
import { columnColor, createId, moveCard, type BoardData } from "@/lib/kanban";

// Drop on whatever is under the pointer (a card or a column, also an empty one). Only when
// the pointer is over nothing, fall back to the nearest corners. closestCorners alone lets a
// card in the next column win over the middle of a tall empty column.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCorners(args);
};

type KanbanBoardProps = {
  onLogout: () => void;
};

export const KanbanBoard = ({ onLogout }: KanbanBoardProps) => {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // While the AI is answering, the board is read-only: its reply replaces the whole board,
  // which would otherwise drop edits made in the meantime.
  const [chatPending, setChatPending] = useState(false);
  const saves = useRef(Promise.resolve());

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  // A 401 means the session ended: go back to the login form.
  const showError = (message: string) => (err: unknown) => {
    if (err instanceof SignedOutError) {
      onLogout();
    } else {
      setError(message);
    }
  };

  useEffect(() => {
    getBoard()
      .then(setBoard)
      .catch(showError("Could not load the board. Please reload the page."));
    // Load once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!board) {
    return (
      <p className="p-12 text-sm font-semibold text-[var(--gray-text)]">
        {error ?? "Loading board..."}
      </p>
    );
  }

  const update = (next: BoardData) => {
    setBoard(next);
    setError(null);
    // One save at a time, in order, so an older board never overwrites a newer one.
    // On failure, show the stored board again so the screen matches what is saved.
    saves.current = saves.current
      .then(() => saveBoard(next))
      .catch((err) => {
        showError("Your last change could not be saved, so the board was reloaded.")(err);
        if (!(err instanceof SignedOutError)) {
          return getBoard().then(setBoard).catch(showError("Could not reload the board. Please reload the page."));
        }
      });
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveCardId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveCardId(null);

    if (!over || active.id === over.id) {
      return;
    }

    update({
      ...board,
      columns: moveCard(board.columns, active.id as string, over.id as string),
    });
  };

  const handleRenameColumn = (columnId: string, title: string) => {
    update({
      ...board,
      columns: board.columns.map((column) =>
        column.id === columnId ? { ...column, title } : column
      ),
    });
  };

  const handleAddCard = (columnId: string, title: string, details: string) => {
    const id = createId("card");
    update({
      cards: {
        ...board.cards,
        [id]: { id, title, details: details || "No details yet." },
      },
      columns: board.columns.map((column) =>
        column.id === columnId
          ? { ...column, cardIds: [...column.cardIds, id] }
          : column
      ),
    });
  };

  const handleEditCard = (cardId: string, title: string, details: string) => {
    update({
      ...board,
      cards: { ...board.cards, [cardId]: { id: cardId, title, details } },
    });
  };

  const handleDeleteCard = (columnId: string, cardId: string) => {
    update({
      cards: Object.fromEntries(
        Object.entries(board.cards).filter(([id]) => id !== cardId)
      ),
      columns: board.columns.map((column) =>
        column.id === columnId
          ? { ...column, cardIds: column.cardIds.filter((id) => id !== cardId) }
          : column
      ),
    });
  };

  const activeCard = activeCardId ? board.cards[activeCardId] : null;
  const activeColumnIndex = board.columns.findIndex((column) =>
    column.cardIds.includes(activeCardId ?? "")
  );

  return (
    <div className="flex">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/3 -translate-y-1/3 rounded-full bg-[radial-gradient(circle,_rgba(32,157,215,0.25)_0%,_rgba(32,157,215,0.05)_55%,_transparent_70%)]" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-[520px] w-[520px] translate-x-1/4 translate-y-1/4 rounded-full bg-[radial-gradient(circle,_rgba(117,57,145,0.18)_0%,_rgba(117,57,145,0.05)_55%,_transparent_75%)]" />

        {/* On large screens the page is one screen tall and the columns fill the rest of it,
            so each column scrolls its own cards and "Add a card" stays in view. */}
        <main className="relative mx-auto flex min-h-screen max-w-[1500px] flex-col gap-10 px-6 pb-16 pt-12 lg:h-screen lg:min-h-[720px] lg:pb-6">
          <header className="flex shrink-0 flex-col gap-6 rounded-[32px] border border-[var(--stroke)] bg-white/80 p-8 shadow-[var(--shadow)] backdrop-blur">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.35em] text-[var(--gray-text)]">
                  Single Board Kanban
                </p>
                <h1 className="mt-3 font-display text-4xl font-semibold text-[var(--navy-dark)]">
                  Kanban Studio
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--gray-text)]">
                  Keep momentum visible. Rename columns, drag cards between stages,
                  and capture quick notes without getting buried in settings.
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--surface)] px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--gray-text)]">
                  Focus
                </p>
                <p className="mt-2 text-lg font-semibold text-[var(--primary-blue)]">
                  One board. Five columns. Zero clutter.
                </p>
                <div className="mt-3 flex gap-4">
                  <button
                    type="button"
                    onClick={() => setChatOpen((current) => !current)}
                    aria-expanded={chatOpen}
                    className="text-xs font-semibold uppercase tracking-wide text-[var(--primary-blue)] hover:text-[var(--navy-dark)]"
                  >
                    AI chat
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="text-xs font-semibold uppercase tracking-wide text-[var(--primary-blue)] hover:text-[var(--navy-dark)]"
                  >
                    Log out
                  </button>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              {board.columns.map((column, index) => (
                <div
                  key={column.id}
                  className="flex items-center gap-2 rounded-full border border-[var(--stroke)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--navy-dark)]"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: columnColor(index) }} />
                  {column.title}
                </div>
              ))}
            </div>
            {error ? (
              <p role="alert" className="text-sm font-semibold text-red-600">
                {error}
              </p>
            ) : null}
          </header>

          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            {chatPending ? (
              <p role="status" className="-mb-6 text-sm font-semibold text-[var(--gray-text)]">
                The board is locked while the AI is answering.
              </p>
            ) : null}
            <section
              inert={chatPending}
              aria-busy={chatPending}
              data-testid="board-columns"
              className={`grid gap-6 transition lg:min-h-0 lg:flex-1 lg:grid-cols-5 ${chatPending ? "opacity-60" : ""}`}
            >
              {board.columns.map((column, index) => (
                <KanbanColumn
                  key={column.id}
                  column={column}
                  accent={columnColor(index)}
                  cards={column.cardIds.map((cardId) => board.cards[cardId])}
                  onRename={handleRenameColumn}
                  onAddCard={handleAddCard}
                  onEditCard={handleEditCard}
                  onDeleteCard={handleDeleteCard}
                />
              ))}
            </section>
            <DragOverlay>
              {activeCard ? (
                <div
                  className="w-[260px]"
                  style={{ "--column-accent": columnColor(activeColumnIndex) } as CSSProperties}
                >
                  <KanbanCardPreview card={activeCard} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </main>
      </div>
      <ChatSidebar
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        onBoardChange={setBoard}
        onPendingChange={setChatPending}
        waitForSaves={() => saves.current}
      />
    </div>
  );
};

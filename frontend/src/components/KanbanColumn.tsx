import { useState, type CSSProperties } from "react";
import clsx from "clsx";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { MAX_CARDS, MAX_TITLE, type Card, type Column } from "@/lib/kanban";
import { KanbanCard } from "@/components/KanbanCard";
import { NewCardForm } from "@/components/NewCardForm";

type KanbanColumnProps = {
  column: Column;
  cards: Card[];
  accent: string;
  onRename: (columnId: string, title: string) => void;
  onAddCard: (columnId: string, title: string, details: string) => void;
  boardFull: boolean;
  onEditCard: (cardId: string, title: string, details: string) => void;
  onDeleteCard: (columnId: string, cardId: string) => void;
};

export const KanbanColumn = ({
  column,
  cards,
  accent,
  onRename,
  onAddCard,
  boardFull,
  onEditCard,
  onDeleteCard,
}: KanbanColumnProps) => {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });

  return (
    <section
      ref={setNodeRef}
      style={{ "--column-accent": accent } as CSSProperties}
      // Cards scroll inside the column, so "Add a card" stays in view: on large screens the
      // column fills the board's height, on small ones it is capped to the screen.
      className={clsx(
        "flex max-h-[calc(100vh-2rem)] min-h-[320px] flex-col lg:max-h-none lg:min-h-0 rounded-3xl border border-t-4 border-[var(--stroke)] border-t-[var(--column-accent)] bg-[var(--surface-strong)] p-4 shadow-[var(--shadow)] transition",
        isOver && "ring-2 ring-[var(--column-accent)]"
      )}
      data-testid={`column-${column.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="w-full">
          <div className="flex items-center gap-3">
            <div className="h-2 w-10 rounded-full bg-[var(--column-accent)]" />
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--gray-text)]">
              {cards.length} {cards.length === 1 ? "card" : "cards"}
            </span>
          </div>
          <ColumnTitle
            key={column.title}
            title={column.title}
            onRename={(title) => onRename(column.id, title)}
          />
        </div>
      </div>
      <div
        className={clsx(
          "-mx-3 mt-3 flex min-h-0 flex-col gap-3 overflow-y-auto px-3 pb-4 pt-1",
          cards.length === 0 && "flex-1"
        )}
      >
        <SortableContext items={column.cardIds} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <KanbanCard
              key={card.id}
              card={card}
              onEdit={onEditCard}
              onDelete={(cardId) => onDeleteCard(column.id, cardId)}
            />
          ))}
        </SortableContext>
        {cards.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[var(--stroke)] px-3 py-6 text-center text-xs font-semibold uppercase tracking-[0.2em] text-[var(--gray-text)]">
            Drop a card here
          </div>
        )}
      </div>
      {boardFull ? (
        <p className="mt-1 shrink-0 rounded-2xl bg-[var(--surface)] px-3 py-2 text-center text-xs font-semibold text-[var(--gray-text)]">
          The board is full ({MAX_CARDS} cards). Remove a card to add another.
        </p>
      ) : (
        <NewCardForm onAdd={(title, details) => onAddCard(column.id, title, details)} />
      )}
    </section>
  );
};

type ColumnTitleProps = {
  title: string;
  onRename: (title: string) => void;
};

// Keyed by title in the parent, so it resets when the title changes elsewhere.
const ColumnTitle = ({ title, onRename }: ColumnTitleProps) => {
  const [value, setValue] = useState(title);

  return (
    <input
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        const next = value.trim();
        // A blank title is not allowed: put the old one back.
        if (!next) {
          setValue(title);
        } else if (next !== title) {
          onRename(next);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
      className="mt-3 w-full bg-transparent font-display text-lg font-semibold text-[var(--navy-dark)] outline-none"
      aria-label="Column title"
      maxLength={MAX_TITLE}
    />
  );
};

import clsx from "clsx";
import { previewDetails, type Card } from "@/lib/kanban";
import { cardSurface } from "@/components/KanbanCard";

type KanbanCardPreviewProps = {
  card: Card;
};

export const KanbanCardPreview = ({ card }: KanbanCardPreviewProps) => (
  <article className={clsx(cardSurface, "cursor-grabbing")}>
    <div className="[overflow-wrap:anywhere]">
      <h4 className="font-display text-base font-semibold text-[var(--navy-dark)]">{card.title}</h4>
      {card.details && <p className="mt-2 text-sm leading-6 text-[var(--gray-text)]">{previewDetails(card.details)}</p>}
    </div>
  </article>
);

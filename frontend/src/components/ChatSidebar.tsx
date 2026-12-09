import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChatLimitError, MAX_MESSAGE, sendChat, type ChatMessage } from "@/lib/api";
import type { BoardData } from "@/lib/kanban";

type ChatSidebarProps = {
  open: boolean;
  onClose: () => void;
  onBoardChange: (board: BoardData) => void;
  // Called with true while a message is waiting for the AI, then false.
  onPendingChange: (pending: boolean) => void;
  // Resolves once board changes made before sending are saved, so the AI sees them.
  waitForSaves: () => Promise<void>;
};

export const ChatSidebar = ({
  open,
  onClose,
  onBoardChange,
  onPendingChange,
  waitForSaves,
}: ChatSidebarProps) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, pending]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = input.trim();
    if (!content || pending) {
      return;
    }
    const history = messages;
    setMessages([...history, { role: "user", content }]);
    setInput("");
    setError(null);
    setPending(true);
    onPendingChange(true);
    try {
      await waitForSaves();
      const result = await sendChat(content, history);
      setMessages((current) => [...current, { role: "assistant", content: result.reply }]);
      if (result.board) {
        onBoardChange(result.board);
      }
    } catch (err) {
      // Drop the unanswered message so history stays user/assistant pairs; restore it for retry.
      setMessages(history);
      setInput(content);
      setError(err instanceof ChatLimitError ? err.message : "Could not reach the AI. Please try again.");
    } finally {
      setPending(false);
      onPendingChange(false);
    }
  };

  return (
    <aside
      aria-label="AI chat"
      hidden={!open}
      className="flex fixed inset-y-0 right-0 z-20 w-full flex-col border-l border-[var(--stroke)] bg-white shadow-[var(--shadow)] sm:w-96 xl:sticky xl:top-0 xl:h-screen xl:self-start xl:shrink-0 xl:shadow-none"
    >
      <div className="flex items-center justify-between border-b border-[var(--stroke)] px-5 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--gray-text)]">
            Assistant
          </p>
          <h2 className="font-display text-lg font-semibold text-[var(--navy-dark)]">AI chat</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-semibold uppercase tracking-wide text-[var(--primary-blue)] hover:text-[var(--navy-dark)]"
        >
          Close
        </button>
      </div>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {messages.length === 0 ? (
          <p className="text-sm text-[var(--gray-text)]">
            Ask about the board, or ask me to add, edit or move cards.
          </p>
        ) : null}
        {messages.map((message, index) => (
          <div
            key={index}
            data-testid={`chat-${message.role}`}
            className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm leading-6 ${
              message.role === "user"
                ? "ml-auto bg-[var(--navy-dark)] text-white"
                : "border border-[var(--stroke)] bg-[var(--surface)] text-[var(--navy-dark)]"
            }`}
          >
            {message.content}
          </div>
        ))}
        {pending ? (
          <p role="status" className="text-sm font-semibold text-[var(--gray-text)]">
            Thinking...
          </p>
        ) : null}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[var(--stroke)] px-5 py-4">
        {error ? <p className="mb-2 text-sm font-semibold text-red-600">{error}</p> : null}
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            aria-label="Message"
            maxLength={MAX_MESSAGE}
            placeholder="Message the AI"
            className="min-w-0 flex-1 rounded-full border border-[var(--stroke)] px-4 py-2 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]"
          />
          <button
            type="submit"
            disabled={pending}
            className="rounded-full bg-[var(--secondary-purple)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:brightness-110 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
};

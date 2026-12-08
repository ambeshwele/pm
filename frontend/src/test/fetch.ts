import type { BoardData } from "@/lib/kanban";
import { initialData } from "@/test/initialData";

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export const mockFetch = (
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>
) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

type ChatHandler = (body: { message: string; history: unknown[] }) => Response | Promise<Response>;

// Signed-in backend: GET /api/board returns the default board, PUT echoes the body,
// POST /api/chat answers with `chat` (an echo reply by default).
export const mockBackend = (
  chat: ChatHandler = ({ message }) => json(200, { reply: `Echo: ${message}`, board: null })
) => {
  const board: BoardData = structuredClone(initialData);
  const fetchMock = mockFetch((url, init) => {
    if (url === "/api/auth/me" || url === "/api/auth/login") {
      return json(200, { username: "user" });
    }
    if (url === "/api/auth/config") {
      return json(200, { guestUsername: "guest", guestPassword: "guest", turnstileSiteKey: "" });
    }
    if (url === "/api/board") {
      return init?.method === "PUT" ? json(200, JSON.parse(init.body as string)) : json(200, board);
    }
    if (url === "/api/chat") {
      return chat(JSON.parse(init!.body as string));
    }
    return json(200, { status: "ok" });
  });
  const savedBoards = () =>
    fetchMock.mock.calls
      .filter(([url, init]) => url === "/api/board" && init?.method === "PUT")
      .map(([, init]) => JSON.parse(init!.body as string) as BoardData);
  return { fetchMock, savedBoards };
};

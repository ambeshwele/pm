import type { BoardData } from "@/lib/kanban";

export type ChatMessage = { role: "user" | "assistant"; content: string };

// Same limits as the backend (backend/app/models.py).
export const MAX_MESSAGE = 4000;
const MAX_HISTORY = 20;

const postJson = (url: string, body?: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const getCurrentUser = async (): Promise<string | null> => {
  const response = await fetch("/api/auth/me");
  if (!response.ok) {
    return null;
  }
  return (await response.json()).username;
};

export type AuthConfig = {
  guestUsername: string;
  guestPassword: string;
  turnstileSiteKey: string;
};

export const getAuthConfig = async (): Promise<AuthConfig | null> => {
  const response = await fetch("/api/auth/config");
  return response.ok ? response.json() : null;
};

// Returns the signed-in username, or throws with a message to show on the form.
export const login = async (
  username: string,
  password: string,
  turnstileToken?: string
): Promise<string> => {
  const body = turnstileToken ? { username, password, turnstileToken } : { username, password };
  const response = await postJson("/api/auth/login", body);
  if (response.ok) {
    return (await response.json()).username;
  }
  const messages: Record<number, string> = {
    400: "Captcha check failed. Please try again.",
    // nginx limits sign-in attempts per client on the server.
    429: "Too many sign-in attempts. Wait a minute and try again.",
  };
  throw new Error(messages[response.status] ?? "Invalid username or password.");
};

export const logout = async () => {
  await postJson("/api/auth/logout");
};

// The session ended (expired, or its account was removed): the user must sign in again.
export class SignedOutError extends Error {}

const checkBoardResponse = (response: Response, action: string) => {
  if (response.status === 401) {
    throw new SignedOutError();
  }
  if (!response.ok) {
    throw new Error(`${action} failed with status ${response.status}`);
  }
};

export const getBoard = async (): Promise<BoardData> => {
  const response = await fetch("/api/board");
  checkBoardResponse(response, "Loading the board");
  return response.json();
};

export const saveBoard = async (board: BoardData) => {
  const response = await fetch("/api/board", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(board),
  });
  checkBoardResponse(response, "Saving the board");
};

// Guest accounts have a limited number of AI messages.
export class ChatLimitError extends Error {}

export const sendChat = async (
  message: string,
  history: ChatMessage[]
): Promise<{ reply: string; board: BoardData | null }> => {
  // Only the latest turns (history is user/assistant pairs, so an even count keeps it starting
  // with a user turn), each cut to the backend limit: AI replies can be longer than it.
  const recent = history
    .slice(-MAX_HISTORY)
    .map((turn) => ({ ...turn, content: turn.content.slice(0, MAX_MESSAGE) }));
  const response = await postJson("/api/chat", { message, history: recent });
  if (response.status === 429) {
    throw new ChatLimitError((await response.json()).detail);
  }
  if (!response.ok) {
    throw new Error(`Chat failed with status ${response.status}`);
  }
  return response.json();
};

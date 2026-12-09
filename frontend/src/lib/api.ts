import type { BoardData } from "@/lib/kanban";

export type ChatMessage = { role: "user" | "assistant"; content: string };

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
  throw new Error(
    response.status === 400 ? "Captcha check failed. Please try again." : "Invalid username or password."
  );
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
  const response = await postJson("/api/chat", { message, history });
  if (response.status === 429) {
    throw new ChatLimitError((await response.json()).detail);
  }
  if (!response.ok) {
    throw new Error(`Chat failed with status ${response.status}`);
  }
  return response.json();
};

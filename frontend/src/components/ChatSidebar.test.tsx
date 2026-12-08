import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";
import { json, mockBackend } from "@/test/fetch";
import { initialData } from "@/test/initialData";

afterEach(() => {
  vi.unstubAllGlobals();
});

const openChat = async () => {
  render(<KanbanBoard onLogout={() => {}} />);
  await screen.findAllByTestId(/^column-/);
  await userEvent.click(screen.getByRole("button", { name: "AI chat" }));
  return screen.getByRole("complementary", { name: "AI chat" });
};

const send = async (chat: HTMLElement, text: string) => {
  await userEvent.type(within(chat).getByLabelText("Message"), text);
  await userEvent.click(within(chat).getByRole("button", { name: "Send" }));
};

const chatBodies = (fetchMock: ReturnType<typeof mockBackend>["fetchMock"]) =>
  fetchMock.mock.calls
    .filter(([url]) => url === "/api/chat")
    .map(([, init]) => JSON.parse(init!.body as string));

describe("ChatSidebar", () => {
  it("is hidden until opened and closes again", async () => {
    mockBackend();
    render(<KanbanBoard onLogout={() => {}} />);
    await screen.findAllByTestId(/^column-/);
    expect(screen.queryByRole("complementary", { name: "AI chat" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "AI chat" }));
    const chat = screen.getByRole("complementary", { name: "AI chat" });
    await userEvent.click(within(chat).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "AI chat" })).not.toBeInTheDocument();
  });

  it("sends messages with history and renders replies", async () => {
    const { fetchMock } = mockBackend();
    const chat = await openChat();

    await send(chat, "Hello");
    expect(await within(chat).findByText("Echo: Hello")).toBeInTheDocument();
    await send(chat, "Again");
    expect(await within(chat).findByText("Echo: Again")).toBeInTheDocument();

    expect(chatBodies(fetchMock)).toEqual([
      { message: "Hello", history: [] },
      {
        message: "Again",
        history: [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "Echo: Hello" },
        ],
      },
    ]);
    expect(within(chat).getAllByTestId("chat-user").map((el) => el.textContent)).toEqual([
      "Hello",
      "Again",
    ]);
    expect(within(chat).getByLabelText("Message")).toHaveValue("");
  });

  it("replaces the board when the reply includes one, without saving it again", async () => {
    const board = structuredClone(initialData);
    board.cards["card-ai"] = { id: "card-ai", title: "From the AI", details: "Added by chat." };
    board.columns[0].cardIds.push("card-ai");
    const { savedBoards } = mockBackend(() => json(200, { reply: "Added it.", board }));
    const chat = await openChat();

    await send(chat, "Add a card");
    expect(await within(chat).findByText("Added it.")).toBeInTheDocument();
    expect(within(screen.getByTestId("column-col-backlog")).getByText("From the AI")).toBeInTheDocument();
    expect(savedBoards()).toHaveLength(0);
  });

  it("shows an error and keeps the message when the request fails", async () => {
    const { fetchMock } = mockBackend(() => json(500, { detail: "boom" }));
    const chat = await openChat();

    await send(chat, "Hello");
    expect(await within(chat).findByText(/could not reach the ai/i)).toBeInTheDocument();
    expect(within(chat).queryByTestId("chat-user")).not.toBeInTheDocument();
    expect(within(chat).getByLabelText("Message")).toHaveValue("Hello");
    expect(chatBodies(fetchMock)).toHaveLength(1);
  });

  it("shows the guest limit message from the server", async () => {
    mockBackend(() => json(429, { detail: "Guest accounts can send 10 AI messages." }));
    const chat = await openChat();

    await send(chat, "Hello");
    expect(await within(chat).findByText("Guest accounts can send 10 AI messages.")).toBeInTheDocument();
  });

  it("disables Send and shows a loading indicator while waiting", async () => {
    let respond: (response: Response) => void = () => {};
    mockBackend(() => new Promise<Response>((resolve) => (respond = resolve)));
    const chat = await openChat();

    await send(chat, "Hello");
    expect(within(chat).getByRole("button", { name: "Send" })).toBeDisabled();
    expect(within(chat).getByRole("status")).toHaveTextContent("Thinking...");

    respond(json(200, { reply: "Done.", board: null }));
    expect(await within(chat).findByText("Done.")).toBeInTheDocument();
    expect(within(chat).getByRole("button", { name: "Send" })).toBeEnabled();
    expect(within(chat).queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not send an empty message", async () => {
    const { fetchMock } = mockBackend();
    const chat = await openChat();
    await userEvent.type(within(chat).getByLabelText("Message"), "   ");
    await userEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(chatBodies(fetchMock)).toHaveLength(0);
  });
});

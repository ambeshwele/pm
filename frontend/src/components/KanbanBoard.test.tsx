import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";
import { json, mockBackend, mockFetch } from "@/test/fetch";
import { initialData } from "@/test/initialData";

let savedBoards: ReturnType<typeof mockBackend>["savedBoards"];

beforeEach(() => {
  savedBoards = mockBackend().savedBoards;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const renderBoard = async () => {
  render(<KanbanBoard username="user" onLogout={() => {}} />);
  return (await screen.findAllByTestId(/^column-/))[0];
};

const lastSaved = () => savedBoards().at(-1)!;

describe("KanbanBoard", () => {
  it("renders the board from the API", async () => {
    await renderBoard();
    expect(screen.getAllByTestId(/^column-/)).toHaveLength(5);
    expect(screen.getByText("Align roadmap themes")).toBeInTheDocument();
    expect(savedBoards()).toHaveLength(0);
  });

  it("shows card counts with the right singular and plural", async () => {
    await renderBoard();
    expect(within(screen.getByTestId("column-col-review")).getByText("1 card")).toBeInTheDocument();
    expect(within(screen.getByTestId("column-col-backlog")).getByText("2 cards")).toBeInTheDocument();
  });

  it("shows a loading state before the board arrives", () => {
    render(<KanbanBoard username="user" onLogout={() => {}} />);
    expect(screen.getByText(/loading board/i)).toBeInTheDocument();
  });

  it("renames a column on blur and saves", async () => {
    const column = await renderBoard();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(savedBoards()).toHaveLength(0);
    await userEvent.tab();
    expect(input).toHaveValue("New Name");
    expect(lastSaved().columns[0].title).toBe("New Name");
  });

  it("renames a column on Enter", async () => {
    const column = await renderBoard();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "Ideas{Enter}");
    expect(lastSaved().columns[0].title).toBe("Ideas");
  });

  it("keeps the old column title when the new one is blank", async () => {
    const column = await renderBoard();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "   {Enter}");
    expect(input).toHaveValue(initialData.columns[0].title);
    expect(savedBoards()).toHaveLength(0);
  });

  it("trims a renamed column title", async () => {
    const column = await renderBoard();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "  Ideas  {Enter}");
    expect(lastSaved().columns[0].title).toBe("Ideas");
  });

  it("does not save when a column title is unchanged", async () => {
    const column = await renderBoard();
    await userEvent.click(within(column).getByLabelText("Column title"));
    await userEvent.tab();
    expect(savedBoards()).toHaveLength(0);
  });

  it("does not add a card without a title", async () => {
    const column = await renderBoard();
    const before = within(column).getAllByTestId(/^card-/).length;
    await userEvent.click(within(column).getByRole("button", { name: /add a card/i }));
    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));
    expect(within(column).getAllByTestId(/^card-/)).toHaveLength(before);
    expect(savedBoards()).toHaveLength(0);
  });

  it("cancels adding a card", async () => {
    const column = await renderBoard();
    await userEvent.click(within(column).getByRole("button", { name: /add a card/i }));
    await userEvent.type(within(column).getByPlaceholderText(/card title/i), "Draft");
    await userEvent.click(within(column).getByRole("button", { name: /cancel/i }));
    expect(within(column).queryByPlaceholderText(/card title/i)).not.toBeInTheDocument();
    expect(within(column).queryByText("Draft")).not.toBeInTheDocument();
  });

  it("adds and removes a card and saves each change", async () => {
    const column = await renderBoard();
    await userEvent.click(within(column).getByRole("button", { name: /add a card/i }));
    await userEvent.type(within(column).getByPlaceholderText(/card title/i), "New card");
    await userEvent.type(within(column).getByPlaceholderText(/details/i), "Notes");
    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));

    expect(within(column).getByText("New card")).toBeInTheDocument();
    const added = lastSaved();
    const newId = added.columns[0].cardIds.at(-1)!;
    expect(added.cards[newId]).toEqual({ id: newId, title: "New card", details: "Notes" });

    await userEvent.click(within(column).getByRole("button", { name: "Delete New card" }));
    expect(within(column).queryByText("New card")).not.toBeInTheDocument();
    expect(lastSaved().cards[newId]).toBeUndefined();
    expect(lastSaved().columns[0].cardIds).not.toContain(newId);
  });

  it("edits a card and saves", async () => {
    await renderBoard();
    const card = screen.getByTestId("card-card-1");
    await userEvent.click(within(card).getByRole("button", { name: "Edit Align roadmap themes" }));
    const title = within(card).getByLabelText("Card title");
    const details = within(card).getByLabelText("Card details");
    expect(card).not.toHaveAttribute("aria-disabled");
    await userEvent.clear(title);
    await userEvent.type(title, "Updated title");
    await userEvent.clear(details);
    await userEvent.type(details, "Updated details");
    await userEvent.click(within(card).getByRole("button", { name: /save/i }));

    expect(within(card).getByText("Updated title")).toBeInTheDocument();
    expect(within(card).getByText("Updated details")).toBeInTheDocument();
    expect(lastSaved().cards["card-1"]).toEqual({
      id: "card-1",
      title: "Updated title",
      details: "Updated details",
    });
  });

  it("cancels editing a card without saving", async () => {
    await renderBoard();
    const card = screen.getByTestId("card-card-1");
    await userEvent.click(within(card).getByRole("button", { name: "Edit Align roadmap themes" }));
    await userEvent.type(within(card).getByLabelText("Card title"), " changed");
    await userEvent.click(within(card).getByRole("button", { name: /cancel/i }));
    expect(within(card).getByText("Align roadmap themes")).toBeInTheDocument();
    expect(savedBoards()).toHaveLength(0);
  });

  it("does not save an edit with an empty title", async () => {
    await renderBoard();
    const card = screen.getByTestId("card-card-1");
    await userEvent.click(within(card).getByRole("button", { name: "Edit Align roadmap themes" }));
    await userEvent.clear(within(card).getByLabelText("Card title"));
    await userEvent.click(within(card).getByRole("button", { name: /save/i }));
    expect(savedBoards()).toHaveLength(0);
  });
});

describe("KanbanBoard errors", () => {
  const renameFirstColumn = async (name: string) => {
    const input = within((await screen.findAllByTestId(/^column-/))[0]).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, `${name}{Enter}`);
  };

  it("returns to the login form when the board load is not signed in", async () => {
    mockFetch(() => json(401, { detail: "Not signed in" }));
    const onLogout = vi.fn();
    render(<KanbanBoard username="user" onLogout={onLogout} />);
    await vi.waitFor(() => expect(onLogout).toHaveBeenCalled());
  });

  it("shows an error when the board cannot be loaded", async () => {
    mockFetch(() => new Response("Internal Server Error", { status: 500 }));
    render(<KanbanBoard username="user" onLogout={() => {}} />);
    expect(await screen.findByText(/could not load the board/i)).toBeInTheDocument();
  });

  it("shows an error and reloads the stored board when a save fails", async () => {
    mockFetch((url, init) =>
      init?.method === "PUT" ? json(422, { detail: "invalid" }) : json(200, initialData)
    );
    render(<KanbanBoard username="user" onLogout={() => {}} />);
    await renameFirstColumn("Lost");
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be saved/i);
    expect(within(screen.getAllByTestId(/^column-/)[0]).getByLabelText("Column title")).toHaveValue(
      initialData.columns[0].title
    );
  });

  it("returns to the login form when a save is not signed in", async () => {
    mockFetch((url, init) =>
      init?.method === "PUT" ? json(401, { detail: "Not signed in" }) : json(200, initialData)
    );
    const onLogout = vi.fn();
    render(<KanbanBoard username="user" onLogout={onLogout} />);
    await renameFirstColumn("Lost");
    await vi.waitFor(() => expect(onLogout).toHaveBeenCalled());
  });

  it("sends saves one at a time, in order", async () => {
    const releases: (() => void)[] = [];
    const sent: string[] = [];
    mockFetch((url, init) => {
      if (init?.method !== "PUT") {
        return json(200, initialData);
      }
      sent.push(JSON.parse(init.body as string).columns[0].title);
      return new Promise((resolve) => releases.push(() => resolve(json(200, {}))));
    });
    render(<KanbanBoard username="user" onLogout={() => {}} />);
    await renameFirstColumn("First");
    await renameFirstColumn("Second");
    await vi.waitFor(() => expect(sent).toEqual(["First"]));
    releases[0]();
    await vi.waitFor(() => expect(sent).toEqual(["First", "Second"]));
  });

  it("gives each column its own color and shows cards as draggable", async () => {
    await renderBoard();
    const columns = screen.getAllByTestId(/^column-/);
    const accents = columns.map((column) => column.style.getPropertyValue("--column-accent"));
    expect(new Set(accents).size).toBe(columns.length);
    const card = within(columns[0]).getAllByTestId(/^card-/)[0];
    expect(card).toHaveClass("cursor-grab");
    await userEvent.click(within(card).getByRole("button", { name: /^edit/i }));
    expect(card).not.toHaveClass("cursor-grab");
  });

  it("shows the start of long details on the card and all of it when editing", async () => {
    const long = "A long description that goes on well past the fifty character preview.";
    const column = await renderBoard();
    const card = within(column).getAllByTestId(/^card-/)[0];
    await userEvent.click(within(card).getByRole("button", { name: /^edit/i }));
    await userEvent.clear(within(card).getByLabelText("Card details"));
    await userEvent.type(within(card).getByLabelText("Card details"), long);
    await userEvent.click(within(card).getByRole("button", { name: /save/i }));
    expect(within(card).getByText(`${long.slice(0, 50).trimEnd()}…`)).toBeInTheDocument();
    expect(within(card).queryByText(long)).not.toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: /^edit/i }));
    expect(within(card).getByLabelText("Card details")).toHaveValue(long);
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Home from "@/app/page";
import { json, mockBackend, mockFetch } from "@/test/fetch";

afterEach(() => {
  vi.unstubAllGlobals();
});

const signIn = async (username: string, password: string) => {
  await userEvent.type(await screen.findByLabelText("Username"), username);
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
};

describe("Home", () => {
  it("shows the login form when signed out", async () => {
    mockFetch(() => json(401, { detail: "Not signed in" }));
    render(<Home />);
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(screen.queryByText("Kanban Studio", { selector: "h1" })).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^column-/)).toHaveLength(0);
  });

  it("shows the board when already signed in", async () => {
    mockBackend();
    render(<Home />);
    expect(await screen.findAllByTestId(/^column-/)).toHaveLength(5);
  });

  it("signs in with valid credentials", async () => {
    const { fetchMock } = mockBackend();
    fetchMock.mockImplementationOnce(async () => json(401, {}));
    render(<Home />);
    await signIn("user", "password");
    expect(await screen.findAllByTestId(/^column-/)).toHaveLength(5);
    const loginCall = fetchMock.mock.calls.find(([url]) => url === "/api/auth/login");
    expect(JSON.parse(loginCall![1]!.body as string)).toEqual({
      username: "user",
      password: "password",
    });
  });

  it("shows an error for invalid credentials", async () => {
    mockFetch(() => json(401, {}));
    render(<Home />);
    await signIn("user", "wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid username or password/i);
    expect(screen.queryAllByTestId(/^column-/)).toHaveLength(0);
  });

  it("logs out back to the login form", async () => {
    const { fetchMock } = mockBackend();
    render(<Home />);
    await userEvent.click(await screen.findByRole("button", { name: /log out/i }));
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST" }));
  });
});

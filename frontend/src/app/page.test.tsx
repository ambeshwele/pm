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
    expect(screen.getByText("user", { selector: "span" })).toBeInTheDocument();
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

  it("fills in the guest login from the hint", async () => {
    const { fetchMock } = mockBackend();
    fetchMock.mockImplementationOnce(async () => json(401, {}));
    render(<Home />);
    await userEvent.click(await screen.findByRole("button", { name: /use guest login/i }));
    expect(screen.getByLabelText("Username")).toHaveValue("guest");
    expect(screen.getByLabelText("Password")).toHaveValue("guest");
  });

  it("sends the captcha token and resets the captcha after a failed sign-in", async () => {
    const reset = vi.fn();
    vi.stubGlobal("turnstile", {
      render: (_el: HTMLElement, options: { callback: (token: string) => void }) => {
        options.callback("captcha-token");
        return "widget-1";
      },
      reset,
    });
    const fetchMock = mockFetch((url) =>
      url === "/api/auth/config"
        ? json(200, { guestUsername: "guest", guestPassword: "guest", turnstileSiteKey: "site-key" })
        : json(401, {})
    );
    render(<Home />);
    await screen.findByRole("button", { name: /use guest login/i });
    await signIn("user", "wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid username or password/i);
    const loginCall = fetchMock.mock.calls.find(([url]) => url === "/api/auth/login");
    expect(JSON.parse(loginCall![1]!.body as string).turnstileToken).toBe("captcha-token");
    expect(reset).toHaveBeenCalledWith("widget-1");
  });

  it("explains when sign-in attempts are rate limited", async () => {
    mockFetch((url) => (url === "/api/auth/login" ? json(429, {}) : json(401, {})));
    render(<Home />);
    await signIn("user", "password");
    expect(await screen.findByRole("alert")).toHaveTextContent(/too many sign-in attempts/i);
  });

  it("logs out back to the login form", async () => {
    const { fetchMock } = mockBackend();
    render(<Home />);
    await userEvent.click(await screen.findByRole("button", { name: /log out/i }));
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST" }));
  });

  it("shows the login form when the server cannot be reached", async () => {
    mockFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<Home />);
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("explains when the captcha script cannot load", async () => {
    mockFetch((url) =>
      url === "/api/auth/config"
        ? json(200, { guestUsername: "guest", guestPassword: "guest", turnstileSiteKey: "site-key" })
        : json(401, { detail: "Not signed in" })
    );
    render(<Home />);
    await screen.findByRole("button", { name: /sign in/i });
    const script = await vi.waitFor(() => {
      const found = document.head.querySelector<HTMLScriptElement>('script[src*="turnstile"]');
      expect(found).not.toBeNull();
      return found!;
    });
    script.dispatchEvent(new Event("error"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/captcha could not load/i);
  });
});

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Logo } from "@/components/Logo";
import { getAuthConfig, login, type AuthConfig } from "@/lib/api";

type LoginFormProps = {
  onLogin: (username: string) => void;
};

type Turnstile = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme: "light";
      callback: (token: string) => void;
      "expired-callback": () => void;
    }
  ) => string;
  reset: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const loadTurnstile = () =>
  new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) {
      resolve(window.turnstile);
      return;
    }
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.turnstile!);
    script.onerror = () => {
      script.remove();
      reject(new Error("Turnstile script failed to load"));
    };
    document.head.appendChild(script);
  });

export const LoginForm = ({ onLogin }: LoginFormProps) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [token, setToken] = useState("");
  const captchaRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<{ turnstile: Turnstile; id: string } | null>(null);

  useEffect(() => {
    // Without the config the form still works, just without the guest hint and captcha.
    getAuthConfig().then(setConfig, () => setConfig(null));
  }, []);

  const siteKey = config?.turnstileSiteKey;
  useEffect(() => {
    if (!siteKey) {
      return;
    }
    loadTurnstile()
      .then((turnstile) => {
        if (captchaRef.current && !widgetRef.current) {
          const id = turnstile.render(captchaRef.current, {
            sitekey: siteKey,
            action: "login",
            theme: "light",
            callback: setToken,
            "expired-callback": () => setToken(""),
          });
          widgetRef.current = { turnstile, id };
        }
      })
      .catch(() =>
        setError("The captcha could not load. Check your connection or ad blocker, then reload the page.")
      );
  }, [siteKey]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (siteKey && !token) {
      setError("Please complete the captcha.");
      return;
    }
    try {
      onLogin(await login(username, password, token));
    } catch (err) {
      setError((err as Error).message);
      // A captcha token works once: get a new one for the next try.
      if (widgetRef.current) {
        setToken("");
        widgetRef.current.turnstile.reset(widgetRef.current.id);
      }
    }
  };

  const fillGuestLogin = () => {
    if (config) {
      setUsername(config.guestUsername);
      setPassword(config.guestPassword);
    }
  };

  const inputClass =
    "w-full rounded-xl border border-[var(--stroke)] bg-white px-3 py-2 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]";

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-5 rounded-[32px] border border-[var(--stroke)] bg-white p-8 shadow-[var(--shadow)]"
      >
        <div>
          <Logo className="h-11 w-11" />
          <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--navy-dark)]">
            Kanban Studio
          </h1>
          <p className="mt-2 text-sm text-[var(--gray-text)]">Sign in to see your board.</p>
        </div>
        {config?.guestUsername && (
          <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--gray-text)]">
            <p>
              Just trying it out? Sign in as{" "}
              <strong className="text-[var(--navy-dark)]">{config.guestUsername}</strong> with password{" "}
              <strong className="text-[var(--navy-dark)]">{config.guestPassword}</strong>. You get your
              own sample board.
            </p>
            <button
              type="button"
              onClick={fillGuestLogin}
              className="mt-2 text-xs font-semibold uppercase tracking-wide text-[var(--primary-blue)] hover:underline"
            >
              Use guest login
            </button>
          </div>
        )}
        <label className="block space-y-1 text-xs font-semibold uppercase tracking-wide text-[var(--gray-text)]">
          <span>Username</span>
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className={inputClass}
            autoComplete="username"
            required
          />
        </label>
        <label className="block space-y-1 text-xs font-semibold uppercase tracking-wide text-[var(--gray-text)]">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
            autoComplete="current-password"
            required
          />
        </label>
        {siteKey && <div ref={captchaRef} />}
        {error && (
          <p role="alert" className="text-sm font-medium text-red-600">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="w-full rounded-full bg-[var(--secondary-purple)] px-4 py-2 text-sm font-semibold uppercase tracking-wide text-white transition hover:brightness-110"
        >
          Sign in
        </button>
      </form>
    </main>
  );
};

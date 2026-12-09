import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const defaultBoard = JSON.parse(
  readFileSync(path.join(__dirname, "../../backend/app/default_board.json"), "utf8")
);

export const signIn = async (page: Page, password = "password") => {
  await page.goto("/");
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
};

export const signInToBoard = async (page: Page) => {
  await signIn(page);
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
};

// Signs in through the API, resets the stored board to the default, and opens it.
export const openFreshBoard = async (page: Page, board = defaultBoard) => {
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
  const response = await page.request.put("/api/board", { data: board });
  expect(response.ok()).toBe(true);
  await page.goto("/");
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
};

// Drops 120px below the column top, or in the middle of the column with `middle`.
export const dragCardToColumn = async (
  page: Page,
  cardId: string,
  columnId: string,
  { middle = false } = {}
) => {
  const cardBox = await page.getByTestId(`card-${cardId}`).boundingBox();
  const columnBox = await page.getByTestId(`column-${columnId}`).boundingBox();
  if (!cardBox || !columnBox) {
    throw new Error("Unable to resolve drag coordinates.");
  }
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
  await page.mouse.down();
  const y = middle ? columnBox.y + columnBox.height / 2 : columnBox.y + 120;
  await page.mouse.move(columnBox.x + columnBox.width / 2, y, { steps: 12 });
  await page.mouse.up();
};

// Reload once pending board saves are done; reloading mid-save would trigger the
// page's "leave site?" warning and lose the change.
export const reloadAfterSaves = async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.reload();
};

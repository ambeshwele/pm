import { expect, test } from "@playwright/test";
import { defaultBoard, dragCardToColumn, openFreshBoard, reloadAfterSaves } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openFreshBoard(page);
});

test("loads the kanban board", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  await expect(page.getByTestId("card-card-1")).toContainText("Align roadmap themes");
});

test("adds a card and keeps it after reload", async ({ page }) => {
  const column = page.getByTestId("column-col-backlog");
  await column.getByRole("button", { name: /add a card/i }).click();
  await column.getByPlaceholder("Card title").fill("Playwright card");
  await column.getByPlaceholder("Details").fill("Added via e2e.");
  await column.getByRole("button", { name: /add card/i }).click();
  await expect(column.getByText("Playwright card")).toBeVisible();

  await reloadAfterSaves(page);
  await expect(page.getByTestId("column-col-backlog").getByText("Playwright card")).toBeVisible();
  await expect(page.getByTestId("column-col-backlog").getByText("Added via e2e.")).toBeVisible();
});

test("edits a card and keeps it after reload", async ({ page }) => {
  const card = page.getByTestId("card-card-1");
  await card.getByRole("button", { name: "Edit Align roadmap themes", exact: true }).click();
  await card.getByLabel("Card title").fill("Edited title");
  await card.getByLabel("Card details").fill("Edited details");
  await card.getByRole("button", { name: /save/i }).click();
  await expect(card).toContainText("Edited title");

  await reloadAfterSaves(page);
  await expect(page.getByTestId("card-card-1")).toContainText("Edited title");
  await expect(page.getByTestId("card-card-1")).toContainText("Edited details");
});

test("renames a column and keeps it after reload", async ({ page }) => {
  const input = page.getByTestId("column-col-backlog").getByLabel("Column title");
  await input.fill("Ideas");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/board") && r.request().method() === "PUT");
  await input.press("Enter");
  await saved;

  await reloadAfterSaves(page);
  await expect(page.getByTestId("column-col-backlog").getByLabel("Column title")).toHaveValue("Ideas");
});

test("removes a card and keeps it removed after reload", async ({ page }) => {
  await page.getByRole("button", { name: "Delete Align roadmap themes", exact: true }).click();
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);

  await reloadAfterSaves(page);
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);
});

test("moves a card between columns and keeps it after reload", async ({ page }) => {
  await dragCardToColumn(page, "card-1", "col-review");
  await expect(page.getByTestId("column-col-review").getByTestId("card-card-1")).toBeVisible();

  await reloadAfterSaves(page);
  await expect(page.getByTestId("column-col-review").getByTestId("card-card-1")).toBeVisible();
  await expect(page.getByTestId("column-col-backlog").getByTestId("card-card-1")).toHaveCount(0);
});

test("drops a card in the middle of an empty column", async ({ page }) => {
  const board = structuredClone(defaultBoard);
  const discovery = board.columns.find((column: { id: string }) => column.id === "col-discovery");
  board.columns[0].cardIds.push(...discovery.cardIds);
  discovery.cardIds = [];
  await openFreshBoard(page, board);

  await dragCardToColumn(page, "card-1", "col-discovery", { middle: true });
  await expect(page.getByTestId("column-col-discovery").getByTestId("card-card-1")).toBeVisible();
});

test("keeps Add a card in view when a column has many cards", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const board = structuredClone(defaultBoard);
  for (let i = 0; i < 20; i++) {
    const id = `card-many-${i}`;
    board.cards[id] = { id, title: `Card ${i}`, details: "Details" };
    board.columns[0].cardIds.push(id);
  }
  await openFreshBoard(page, board);

  const addButton = page.getByTestId("column-col-backlog").getByRole("button", { name: /add a card/i });
  await expect(addButton).toBeInViewport();
  await expect(page.getByTestId("card-card-many-19")).not.toBeInViewport();
});

test("dropping a card outside the columns leaves it in place", async ({ page }) => {
  const card = await page.getByTestId("card-card-1").boundingBox();
  const heading = await page.getByRole("heading", { name: "Kanban Studio" }).boundingBox();
  await page.mouse.move(card!.x + card!.width / 2, card!.y + card!.height / 2);
  await page.mouse.down();
  await page.mouse.move(heading!.x + heading!.width / 2, heading!.y + heading!.height / 2, { steps: 12 });
  await page.mouse.up();
  await reloadAfterSaves(page);
  await expect(page.getByTestId("column-col-backlog").getByTestId("card-card-1")).toBeVisible();
});

test("a full board explains that a card must be removed first", async ({ page }) => {
  const board = structuredClone(defaultBoard);
  for (let i = 0; Object.keys(board.cards).length < 100; i++) {
    const id = `card-fill-${i}`;
    board.cards[id] = { id, title: `Fill ${i}`, details: "" };
    board.columns[3].cardIds.push(id);
  }
  await openFreshBoard(page, board);
  const backlog = page.getByTestId("column-col-backlog");
  await expect(backlog.getByText(/board is full \(100 cards\)/i)).toBeVisible();
  await expect(backlog.getByRole("button", { name: /add a card/i })).toHaveCount(0);

  await backlog.getByRole("button", { name: /^delete/i }).first().click();
  await expect(backlog.getByRole("button", { name: /add a card/i })).toBeVisible();
});

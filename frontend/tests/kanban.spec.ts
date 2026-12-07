import { expect, test } from "@playwright/test";
import { dragCardToColumn, openFreshBoard } from "./helpers";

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

  await page.reload();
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

  await page.reload();
  await expect(page.getByTestId("card-card-1")).toContainText("Edited title");
  await expect(page.getByTestId("card-card-1")).toContainText("Edited details");
});

test("renames a column and keeps it after reload", async ({ page }) => {
  const input = page.getByTestId("column-col-backlog").getByLabel("Column title");
  await input.fill("Ideas");
  await input.press("Enter");
  await expect(page.locator("header").getByText("Ideas")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("column-col-backlog").getByLabel("Column title")).toHaveValue("Ideas");
});

test("removes a card and keeps it removed after reload", async ({ page }) => {
  await page.getByRole("button", { name: "Delete Align roadmap themes", exact: true }).click();
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);

  await page.reload();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);
  await expect(page.getByTestId("card-card-1")).toHaveCount(0);
});

test("moves a card between columns and keeps it after reload", async ({ page }) => {
  await dragCardToColumn(page, "card-1", "col-review");
  await expect(page.getByTestId("column-col-review").getByTestId("card-card-1")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("column-col-review").getByTestId("card-card-1")).toBeVisible();
  await expect(page.getByTestId("column-col-backlog").getByTestId("card-card-1")).toHaveCount(0);
});

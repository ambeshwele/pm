import { expect, test } from "@playwright/test";
import { defaultBoard, openFreshBoard } from "./helpers";

test.beforeEach(async ({ page }) => {
  await openFreshBoard(page);
});

test("chat reply updates the board without reload", async ({ page }) => {
  const board = structuredClone(defaultBoard);
  board.cards["card-ai"] = { id: "card-ai", title: "Card from chat", details: "Mocked AI change." };
  board.columns.find((column: { id: string }) => column.id === "col-done").cardIds.push("card-ai");

  const requests: unknown[] = [];
  await page.route("/api/chat", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { reply: "Added it to Done.", board } });
  });

  await page.getByRole("button", { name: "AI chat" }).click();
  const chat = page.getByRole("complementary", { name: "AI chat" });
  await chat.getByLabel("Message").fill("Add a card to Done");
  await chat.getByRole("button", { name: "Send" }).click();

  await expect(chat.getByText("Added it to Done.")).toBeVisible();
  await expect(page.getByTestId("column-col-done").getByText("Card from chat")).toBeVisible();
  expect(requests).toEqual([{ message: "Add a card to Done", history: [] }]);
});

test("chat failure shows an error", async ({ page }) => {
  await page.route("/api/chat", (route) => route.fulfill({ status: 500, body: "error" }));

  await page.getByRole("button", { name: "AI chat" }).click();
  const chat = page.getByRole("complementary", { name: "AI chat" });
  await chat.getByLabel("Message").fill("Hello");
  await chat.getByRole("button", { name: "Send" }).click();

  await expect(chat.getByText(/could not reach the ai/i)).toBeVisible();
  await expect(chat.getByLabel("Message")).toHaveValue("Hello");
});

import { COLUMN_COLORS, PREVIEW_LENGTH, columnColor, previewDetails, createId, moveCard, type Column } from "@/lib/kanban";

describe("moveCard", () => {
  const baseColumns: Column[] = [
    { id: "col-a", title: "A", cardIds: ["card-1", "card-2"] },
    { id: "col-b", title: "B", cardIds: ["card-3"] },
  ];

  it("reorders cards in the same column", () => {
    const result = moveCard(baseColumns, "card-2", "card-1");
    expect(result[0].cardIds).toEqual(["card-2", "card-1"]);
  });

  it("moves cards to another column", () => {
    const result = moveCard(baseColumns, "card-2", "card-3");
    expect(result[0].cardIds).toEqual(["card-1"]);
    expect(result[1].cardIds).toEqual(["card-2", "card-3"]);
  });

  it("drops cards to the end of a column", () => {
    const result = moveCard(baseColumns, "card-1", "col-b");
    expect(result[0].cardIds).toEqual(["card-2"]);
    expect(result[1].cardIds).toEqual(["card-3", "card-1"]);
  });

  it("moves a card into an empty column", () => {
    const columns: Column[] = [...baseColumns, { id: "col-c", title: "C", cardIds: [] }];
    const result = moveCard(columns, "card-3", "col-c");
    expect(result[1].cardIds).toEqual([]);
    expect(result[2].cardIds).toEqual(["card-3"]);
  });

  it("moves a card to the end of its own column when dropped on the column", () => {
    const result = moveCard(baseColumns, "card-1", "col-a");
    expect(result[0].cardIds).toEqual(["card-2", "card-1"]);
  });

  it("returns the same columns for unknown ids", () => {
    expect(moveCard(baseColumns, "missing", "card-1")).toBe(baseColumns);
    expect(moveCard(baseColumns, "card-1", "missing")).toBe(baseColumns);
  });

  it("returns the same columns when dropped on itself", () => {
    expect(moveCard(baseColumns, "card-1", "card-1")).toBe(baseColumns);
  });
});

describe("createId", () => {
  it("uses the prefix and is unique", () => {
    const a = createId("card");
    const b = createId("card");
    expect(a).toMatch(/^card-/);
    expect(a).not.toBe(b);
  });
});

describe("columnColor", () => {
  it("cycles through the column colors", () => {
    expect(columnColor(0)).toBe(COLUMN_COLORS[0]);
    expect(columnColor(1)).not.toBe(columnColor(0));
    expect(columnColor(COLUMN_COLORS.length)).toBe(COLUMN_COLORS[0]);
  });
});

describe("previewDetails", () => {
  it("keeps short details", () => {
    expect(previewDetails("Short")).toBe("Short");
    expect(previewDetails("x".repeat(PREVIEW_LENGTH))).toBe("x".repeat(PREVIEW_LENGTH));
  });

  it("cuts long details to the first 50 characters", () => {
    expect(previewDetails("y".repeat(PREVIEW_LENGTH + 1))).toBe(`${"y".repeat(PREVIEW_LENGTH)}…`);
  });
});

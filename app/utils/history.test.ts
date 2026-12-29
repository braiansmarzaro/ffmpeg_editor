import { describe, it, expect } from "vitest";
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from "./history";

describe("Undo/Redo history stack", () => {
  it("pushes, undoes, and redoes states cleanly", () => {
    let h = createHistory(0);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);

    h = pushHistory(h, 1);
    h = pushHistory(h, 2);
    expect(h.present).toBe(2);
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);

    h = undoHistory(h);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);

    h = redoHistory(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(false);
  });

  it("clears redo future when a new edit is pushed after undo", () => {
    let h = createHistory("a");
    h = pushHistory(h, "b");
    h = pushHistory(h, "c");
    h = undoHistory(h);
    expect(h.present).toBe("b");

    h = pushHistory(h, "d");
    expect(h.present).toBe("d");
    expect(canRedo(h)).toBe(false);
  });

  it("respects maxSize cap on past stack", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) {
      h = pushHistory(h, i, 3);
    }
    expect(h.past).toEqual([7, 8, 9]);
    expect(h.present).toBe(10);
  });
});

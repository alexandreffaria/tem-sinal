import assert from "node:assert/strict";
import { test } from "node:test";
import { padding } from "./public/padding.js";

test("on a wide screen the way goes beside a panel at the left", () => {
  assert.deepEqual(padding({ right: 360, bottom: 900 }, 1920, 1080), { top: 40, right: 40, bottom: 40, left: 380 });
});

test("on a tall phone the way goes below a panel across the top", () => {
  assert.deepEqual(padding({ right: 390, bottom: 300 }, 390, 844), { top: 320, right: 40, bottom: 40, left: 40 });
});

test("on a landscape phone the way goes beside a panel taller than half the height", () => {
  assert.deepEqual(padding({ right: 360, bottom: 300 }, 740, 360), { top: 40, right: 40, bottom: 40, left: 380 });
});

test("where neither side leaves 100 px, a small margin all round", () => {
  assert.equal(padding({ right: 320, bottom: 320 }, 400, 400), 30);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidEmoji } from "./emoji.js";
import { itemInput, itemPatch, listInput } from "./services.js";

test("one complete emoji, including composed sequences and legacy checkmark", () => {
  for (const emoji of ["💛", "❤", "❤️", "👨‍👩‍👧‍👦", "👩🏽‍💻", "🇵🇱", "👍🏽", "1️⃣", "#️⃣", "✓"]) {
    assert.equal(isValidEmoji(emoji), true, emoji);
    assert.equal(itemInput.parse({ title: "Wish", emoji }).emoji, emoji);
    assert.equal(itemPatch.parse({ emoji }).emoji, emoji);
    assert.equal(listInput.parse({ name: "List", emoji }).emoji, emoji);
  }
});

test("invalid, multiple, oversized and malformed sequences are rejected", () => {
  for (const emoji of ["", " ", "a", "1", "hello", "😀😀", "💛\n", "🇵", "🏽", "👨‍", "👨‍🍫", "👍🏽🏽", "❤️️", "\uD83D", "👨" + "‍👨".repeat(30)]) {
    assert.equal(isValidEmoji(emoji), false, JSON.stringify(emoji));
    assert.equal(itemInput.safeParse({ title: "Wish", emoji }).success, false);
  }
});

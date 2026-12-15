export const MAX_EMOJI_LENGTH = 64;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const sequence = /^\p{RGI_Emoji}$/v;
const singleSymbol = /^[\p{Emoji}&&\p{Extended_Pictographic}]\uFE0F?$/v;
const modifier = /^\p{Emoji_Modifier}$/u;

export function isValidEmoji(value: string): boolean {
  if (!value || value.length > MAX_EMOJI_LENGTH) return false;
  if (value === "✓") return true;
  if (modifier.test(value) || [...graphemes.segment(value)].length !== 1) return false;
  return sequence.test(value) || singleSymbol.test(value);
}

// Terminal titles carry spinners, agent glyphs and emoji ("⠋ π - 🐳 ORCA: Fix login"). Shared by
// the panel's roster and the worker's notifications.
export function cleanTitle(title) {
  return title
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/^\S{1,2}\s+-\s+/u, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Une phrase par element, sans rien perdre. */
export function splitInSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter(Boolean);
}

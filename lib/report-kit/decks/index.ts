/** The deck registry. One entry per slide deck the kit can render. */
import type { Deck } from "../kit/deck.ts";
import weeklyExecDeck from "./weekly-exec-deck.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const DECKS: Deck<any>[] = [weeklyExecDeck];

export function deckByName(name: string): Deck<unknown> {
  const d = DECKS.find((x) => x.name === name);
  if (!d) throw new Error(`No deck named "${name}". Decks: ${DECKS.map((x) => x.name).join(", ")}`);
  return d;
}

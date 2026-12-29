import type { PrCard } from "./own.ts";

/** What a pull request needs, the most work first. */
const ORDER = ["conflict", "changes", "ciFailed", "draft", "ready", "approved", "closed", "merged"] as const;

function rankOf({ state, ci }: PrCard): number {
	const waits = state === "draft" || state === "ready" || state === "approved";
	return ORDER.indexOf(waits && ci !== null && ci.failed > 0 ? "ciFailed" : state);
}

/** `cards` with those that need the most work first; equals keep their order. */
export const byWork = (cards: readonly PrCard[]): PrCard[] => cards.toSorted((a, b) => rankOf(a) - rankOf(b));

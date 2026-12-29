import type { PrCard } from "./own.ts";

/** What the list sorts by: a card's state, or its failed CI. In the default order, the most work first. */
export const DEFAULT_ORDER = [
	"conflict",
	"changes",
	"ciFailed",
	"approved",
	"draft",
	"ready",
	"closed",
	"merged",
] as const satisfies readonly (PrCard["state"] | "ciFailed")[];
export type Rank = (typeof DEFAULT_ORDER)[number];

function rankOf({ state, ci }: PrCard): Rank {
	const waits = state === "draft" || state === "ready" || state === "approved";
	return waits && ci !== null && ci.failed > 0 ? "ciFailed" : state;
}

/** `cards` in `order`, which has every rank; equals keep their order. */
export const sorted = (cards: readonly PrCard[], order: readonly Rank[]): PrCard[] =>
	cards.toSorted((a, b) => order.indexOf(rankOf(a)) - order.indexOf(rankOf(b)));

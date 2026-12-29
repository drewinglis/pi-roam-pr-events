// The pull requests as the page's tray shows them. A card outlasts its subscription: a merged or closed one stays until
// a person dismisses it.

import {
	type Admission,
	type Admit,
	allow,
	bool,
	deny,
	EpochMs,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, configFile, givesTo } from "@earendil-works/pi-roam/v1/server";
import { sorted } from "./order.ts";
import { PrCard, PrCards } from "./own.ts";
import { prEventsPlugin } from "./plugin.ts";
import type { Address, PullRequest } from "./pull-request.ts";
import { DEFAULTS } from "./settings.ts";
import { SettingsFile, settingsIn } from "./settings-file.ts";

/** The most cards a session's list shows. */
const CARDS_MAX = 50;
const TITLE_MAX = 300;

const Rows = prEventsPlugin.table("cards", {
	version: 1,
	columns: { session: SessionId, url: str(), addedAt: EpochMs, card: json(PrCard, { version: 1 }) },
	key: ["session", "url"],
	indexes: { by_added: ["session", "addedAt"] },
});

export const CardStore = prEventsPlugin.local("card-store", {
	version: 1,
	params: {},
	members: {
		cards: queries(PrCard, { ofSession: obj({ session: SessionId }) }),
		add: method(obj({ session: SessionId, card: PrCard })),
		/** Brings a card up to date; one removed meanwhile stays gone. */
		update: method(obj({ session: SessionId, card: PrCard })),
		/** Marks a card as one that can't be read now. */
		failing: method(obj({ session: SessionId, url: str() })),
		/** Removes a card, with `ended` only a merged or closed one; answers whether one went. */
		remove: method(obj({ session: SessionId, url: str(), ended: bool() }), bool()),
		forget: method(obj({ session: SessionId })),
	},
});

/** The card of `pull`; `conflict` is the subscription's, which takes no single read's word for one. */
export function cardOf({ url, repo, number }: Address, pull: PullRequest, conflict: boolean): PrCard {
	const { title, draft, review, state, checks } = pull;
	const of = (wanted: string) => (checks ?? []).filter((check) => check.state === wanted).length;
	return {
		url,
		title: title.slice(0, TITLE_MAX),
		repo,
		number,
		state:
			state !== "open"
				? state
				: conflict
					? "conflict"
					: review === "changes"
						? "changes"
						: draft
							? "draft"
							: (review ?? "ready"),
		ci: checks === null ? null : { passed: of("passed"), pending: of("pending"), failed: of("failed") },
		failing: false,
	};
}

export function serveCards(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CardStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			cards: self.queries(
				rows,
				{ map: ({ card }) => card, reads: ["card"] },
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Rows)
							.where((row) => eq(row.session, session))
							.orderBy((row) => row.addedAt, "desc"),
				},
			),
			add: ({ session, card }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { session, url: card.url, addedAt: Date.now() as EpochMs, card });
					return null;
				}, ctx),
			update: ({ session, card }, ctx) =>
				self.tx(async (tx) => {
					const { url } = card;
					const row = await tx.get(rows, { session, url });
					if (row !== undefined && JSON.stringify(row.card) !== JSON.stringify(card))
						tx.update(rows, { session, url }, { card });
					return null;
				}, ctx),
			failing: ({ session, url }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session, url });
					if (row?.card.failing === false)
						tx.update(rows, { session, url }, { card: { ...row.card, failing: true } });
					return null;
				}, ctx),
			remove: ({ session, url, ended }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session, url });
					if (row === undefined || (ended && !isEnded(row.card))) return false;
					tx.delete(rows, { session, url });
					return true;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
	host.serve(
		PrCards,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(CardStore, {});
			const found = self.liveQuery(store.cards.ofSession, { session }, { first: CARDS_MAX });
			const file = self.follow(configFile(self, SettingsFile).attach);
			return {
				cards: self.derive([found, file], ([{ rows }, state]) => {
					const { read } = settingsIn(state);
					return sorted(rows, "order" in read ? read.order : DEFAULTS.order);
				}),
				dismiss: async ({ url }, ctx) => {
					if (!(await store.remove({ session, url, ended: true }, ctx)))
						throw invalid("args", "pr-events: only a merged or closed pull request can be dismissed");
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
}

const isEnded = ({ state }: PrCard) => state === "merged" || state === "closed";

const READ = allow({});
const EDIT = allow({ granted: ["edit"] });
const NOT_HERE: Admission<never> = deny("pr-events: no session of yours there");

/** Whoever is present in the session reads; its Editors (who may rename it) dismiss. */
const admitPresent: Admit<typeof PrCards, PiRoamPrincipal> = ({ session }, principal, self) =>
	self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([answers]) =>
		!Object.hasOwn(answers, session) ? NOT_HERE : answers[session]!.ticks.includes("rename") ? EDIT : READ,
	);

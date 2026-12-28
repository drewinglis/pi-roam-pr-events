// Every session's subscriptions, on the server: a session's worker stops when idle, and this outlives a restart.

import {
	arr,
	bool,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Seen } from "./news.ts";
import { prEventsPlugin } from "./plugin.ts";

/** Stored: change it with a version and a migration. */
export const WatchState = obj({
	seen: Seen,
	/** A message not known to have arrived. It is written before it is sent, so a crash sends it again under its id. */
	outbox: union([obj({ id: str(), text: str() }), nul()]),
	/** It merged or closed: the subscription goes once its last message arrived. */
	ended: bool(),
	paused: bool(),
	/** The messages sent with no word from a person known of, and when the first was. */
	wakes: int(),
	countedFrom: int(),
	/** Since when it can't be read, and whether the session was told. */
	failingSince: union([int(), nul()]),
	failureTold: bool(),
});
export type WatchState = Static<typeof WatchState>;

const Watch = obj({
	session: SessionId,
	url: str(),
	/** Its own id: one made again for the same pull request is another. */
	id: str(),
	state: WatchState,
});
export type Watch = Static<typeof Watch>;

const Rows = prEventsPlugin.table("watches", {
	version: 1,
	columns: { session: SessionId, url: str(), id: str(), state: json(WatchState, { version: 1 }) },
	key: ["session", "url"],
});

export const WatchStore = prEventsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		all: method(obj({}), arr(Watch)),
		ofSession: method(obj({ session: SessionId }), arr(Watch)),
		put: method(Watch),
		/** Writes `state` unless the subscription ended meanwhile. */
		update: method(Watch),
		/** Ends subscription `id`; one made since for the same pull request stays. */
		remove: method(obj({ id: str(), session: SessionId, url: str() })),
		forget: method(obj({ session: SessionId })),
	},
});

/** The most subscriptions read at once; `subscribe` keeps each session to far fewer. */
const ALL_MAX = 1_000;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WatchStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			all: (_args, ctx) => self.tx(async (tx) => [...(await tx.page(rows, query(Rows), ALL_MAX)).items], ctx),
			ofSession: ({ session }, ctx) =>
				self.tx(
					async (tx) => [
						...(
							await tx.page(
								rows,
								query(Rows).where((row) => eq(row.session, session)),
								ALL_MAX,
							)
						).items,
					],
					ctx,
				),
			put: (watch, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, watch);
					return null;
				}, ctx),
			update: ({ session, url, id, state }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { session, url }))?.id === id) tx.update(rows, { session, url }, { state });
					return null;
				}, ctx),
			remove: ({ session, url, id }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { session, url }))?.id === id) tx.delete(rows, { session, url });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
}

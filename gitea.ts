// Reads a pull request from Gitea's REST API.

import { credentialOf } from "./credentials.ts";
import { type Address, type Check, NOTES_READ, type Note, type PullRequest, ReadError } from "./pull-request.ts";

const PAGE = 50;
const PAGES_MAX = 20;

type User = { readonly login: string } | null;
type Pull = {
	readonly title: string;
	readonly state: string;
	readonly merged: boolean;
	readonly draft: boolean;
	readonly mergeable: boolean;
	readonly head: { readonly sha: string };
};
type Status = {
	readonly id: number;
	readonly context: string;
	readonly status: string;
	readonly target_url: string;
};
type Comment = {
	readonly id: number;
	readonly user: User;
	readonly body: string;
	readonly html_url: string;
	readonly created_at: string;
};
type Review = {
	readonly id: number;
	readonly user: User;
	readonly body: string;
	readonly state: string;
	readonly html_url: string;
	readonly submitted_at: string;
	readonly comments_count: number;
	readonly dismissed: boolean;
};
type LineComment = { readonly path: string; readonly body: string };

/** What each review state is called; the others (a draft, a request for one) are no news. */
const REVIEWS: Readonly<Record<string, string>> = {
	APPROVED: "Approving review",
	REQUEST_CHANGES: "Review requesting changes",
	COMMENT: "Review",
};

export async function readGitea(address: Address, signal: AbortSignal): Promise<PullRequest> {
	const { origin, owner, repo, number } = address;
	const { username, password } = await credentialOf(origin);
	const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
	const get = async <T>(path: string): Promise<T> => {
		const response = await fetch(`${origin}/api/v1/repos/${owner}/${repo}/${path}`, {
			headers: { authorization },
			signal,
		});
		if (!response.ok) throw new ReadError(`${new URL(origin).host} answered ${response.status} for ${path}`);
		return (await response.json()) as T;
	};
	const pages = async <T>(path: string, itemsOf: (page: never) => readonly T[] | null): Promise<T[]> => {
		const all: T[] = [];
		for (let page = 1; page <= PAGES_MAX; page++) {
			const items = itemsOf(await get<never>(`${path}?limit=${PAGE}&page=${page}`)) ?? [];
			all.push(...items);
			if (items.length < PAGE) return all;
		}
		throw new ReadError(`${path} has over ${PAGES_MAX * PAGE} entries`);
	};

	const pull = await get<Pull>(`pulls/${number}`);
	const [statuses, comments, reviews] = await Promise.all([
		pages<Status>(`commits/${pull.head.sha}/status`, (page: { statuses: Status[] | null }) => page.statuses),
		// Not paged by Gitea.
		get<Comment[]>(`issues/${number}/comments`),
		pages<Review>(`pulls/${number}/reviews`, (page: Review[]) => page),
	]);
	const published = reviews.filter(({ state }) => REVIEWS[state] !== undefined).slice(-NOTES_READ);
	return {
		title: pull.title,
		draft: pull.draft,
		review: reviewOf(reviews),
		state: pull.merged ? "merged" : pull.state === "open" ? "open" : "closed",
		head: pull.head.sha,
		// A draft is never mergeable, whether or not it conflicts.
		conflict: pull.draft ? null : !pull.mergeable,
		checks: statuses.map(
			({ id, context, status, target_url }): Check => ({
				id: String(id),
				name: context,
				state: status === "pending" ? "pending" : status === "failure" || status === "error" ? "failed" : "passed",
				url: URL.parse(target_url, origin)?.href ?? address.url,
			}),
		),
		notes: [
			...comments.slice(-NOTES_READ).map(
				({ id, user, body, html_url, created_at }): Note => ({
					id: `comment-${id}`,
					author: user?.login ?? "ghost",
					at: Date.parse(created_at),
					what: "Comment",
					body,
					url: html_url,
					lines: [],
				}),
			),
			...(await Promise.all(
				published.map(
					async ({ id, user, body, state, html_url, submitted_at, comments_count }): Promise<Note> => ({
						id: `review-${id}`,
						author: user?.login ?? "ghost",
						at: Date.parse(submitted_at),
						what: REVIEWS[state]!,
						body,
						url: html_url,
						lines:
							comments_count === 0
								? []
								: (
										await get<LineComment[]>(`pulls/${number}/reviews/${id}/comments`)
									).map(({ path, body }) => ({ path, body })),
					}),
				),
			)),
		],
	};
}

/** What `reviews`, the oldest first, come to: each person's last one that decides counts. */
function reviewOf(reviews: readonly Review[]): PullRequest["review"] {
	const last = new Map<string, string>();
	for (const { user, state, dismissed } of reviews)
		if (!dismissed && (state === "APPROVED" || state === "REQUEST_CHANGES")) last.set(user?.login ?? "ghost", state);
	const states = [...last.values()];
	return states.includes("REQUEST_CHANGES") ? "changes" : states.includes("APPROVED") ? "approved" : null;
}

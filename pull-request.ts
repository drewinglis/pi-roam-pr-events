// A pull request as either forge gives it, and its address.

import { PluginError } from "@earendil-works/pi-roam/v1";

export type Check = {
	/** Another id for another result, so a check that fails again is news. */
	readonly id: string;
	readonly name: string;
	readonly state: "pending" | "passed" | "failed";
	readonly url: string;
};

/** A comment or a review, a review's comments on lines within it. */
export type Note = {
	readonly id: string;
	/** A GitHub App's ends in `[bot]`: its login alone can be a person's. */
	readonly author: string;
	/** When it was published, in milliseconds. */
	readonly at: number;
	readonly what: string;
	readonly body: string;
	readonly url: string;
	readonly lines: readonly { readonly path: string; readonly body: string }[];
};

export type PullRequest = {
	readonly title: string;
	readonly state: "open" | "merged" | "closed";
	readonly draft: boolean;
	/** What its reviews come to: `null` while none decides. */
	readonly review: "approved" | "changes" | null;
	readonly head: string;
	/** `null`: the forge doesn't say now. */
	readonly conflict: boolean | null;
	/** `null`: the token may not read them. */
	readonly checks: readonly Check[] | null;
	readonly notes: readonly Note[];
};

export type Address = {
	readonly origin: string;
	readonly owner: string;
	readonly repo: string;
	readonly number: number;
	/** The one address the pull request is known by. */
	readonly url: string;
};

/** How many of a pull request's newest comments, and of its newest reviews, each read looks at. */
export const NOTES_READ = 30;

/** The pull request `text` links to, `undefined` for any other text. */
export function addressOf(text: string): Address | undefined {
	const url = URL.parse(text.trim());
	const [, owner, repo, word, number] =
		/^\/([\w.-]+)\/([\w.-]+)\/(pulls?)\/([1-9]\d{0,8})(?:\/.*)?$/.exec(url?.pathname ?? "") ?? [];
	if (url === null || owner === undefined || repo === undefined || !/^https?:$/.test(url.protocol)) return undefined;
	const at = { origin: url.origin, owner: owner.toLowerCase(), repo: repo.toLowerCase(), number: Number(number) };
	return { ...at, url: `${at.origin}/${at.owner}/${at.repo}/${word}/${at.number}` };
}

/** A read that failed: `forge.example answered 404: …`, never a credential. */
export class ReadError extends Error {}

/** What to say of `error`, whoever threw it. */
export function reasonOf(error: unknown): string {
	if (error instanceof ReadError || error instanceof PluginError) return error.message;
	const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
	return error instanceof Error ? `${error.message}${cause}` : String(error);
}

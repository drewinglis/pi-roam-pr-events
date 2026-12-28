// Reads pull requests from GitHub's GraphQL API, many in one request: its cost is a point or so an hour's budget of
// thousands, where REST would take several requests for each.

import { credentialOf } from "./credentials.ts";
import { type Address, type Check, NOTES_READ, type Note, type PullRequest, ReadError } from "./pull-request.ts";

/** How many pull requests one request reads. */
const BATCH = 20;
const CHECKS_READ = 100;

type Actor = { readonly __typename: string; readonly login: string } | null;
type Context =
	| {
			readonly __typename: "CheckRun";
			readonly id: string;
			readonly name: string;
			readonly status: string;
			readonly conclusion: string | null;
			readonly detailsUrl: string | null;
	  }
	| {
			readonly __typename: "StatusContext";
			readonly id: string;
			readonly context: string;
			readonly state: string;
			readonly targetUrl: string | null;
	  };
type Rollup = {
	readonly state: string;
	readonly contexts: { readonly totalCount: number; readonly nodes: readonly Context[] };
};
type Pull = {
	readonly title: string;
	readonly state: "OPEN" | "MERGED" | "CLOSED";
	readonly isDraft: boolean;
	/** `null` where the repository requires no review. */
	readonly reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
	/** Each reviewer's last approval, request for changes or dismissal of one. */
	readonly latestOpinionatedReviews: { readonly nodes: readonly { readonly state: string }[] } | null;
	readonly mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
	readonly headRefOid: string;
	readonly commits: { readonly nodes: readonly { readonly commit: { readonly statusCheckRollup: Rollup | null } }[] };
	readonly comments: {
		readonly nodes: readonly {
			readonly id: string;
			readonly author: Actor;
			readonly createdAt: string;
			readonly body: string;
			readonly url: string;
		}[];
	};
	readonly reviews: {
		readonly nodes: readonly {
			readonly id: string;
			readonly author: Actor;
			readonly state: string;
			readonly submittedAt: string | null;
			readonly body: string;
			readonly url: string;
			readonly comments: { readonly nodes: readonly { readonly path: string; readonly body: string }[] };
		}[];
	};
};
type GraphError = { readonly type?: string; readonly message: string; readonly path?: readonly (string | number)[] };
type Answer = {
	readonly data?:
		| ({ readonly rateLimit: { readonly limit: number; readonly remaining: number } | null } & Readonly<
				Record<`p${number}`, { readonly pullRequest: Pull | null } | null>
		  >)
		| null;
	readonly errors?: readonly GraphError[];
	readonly message?: string;
};

const FIELDS = `
	title state isDraft mergeable headRefOid reviewDecision
	latestOpinionatedReviews(first: 20) { nodes { state } }
	commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: ${CHECKS_READ}) { totalCount nodes {
		__typename
		... on CheckRun { id name status conclusion detailsUrl }
		... on StatusContext { id context state targetUrl }
	} } } } } }
	comments(last: ${NOTES_READ}) { nodes { id author { __typename login } createdAt body url } }
	reviews(last: ${NOTES_READ}) { nodes {
		id author { __typename login } state submittedAt body url comments(first: 30) { nodes { path body } }
	} }
`;

/** What each review state is called; the others (a draft, a dismissed one) are no news. */
const REVIEWS: Readonly<Record<string, string>> = {
	APPROVED: "Approving review",
	CHANGES_REQUESTED: "Review requesting changes",
	COMMENTED: "Review",
};

const PASSED: ReadonlySet<string> = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

export type GitHubRead = {
	/** Each address's pull request, or why it couldn't be read. */
	readonly read: ReadonlyMap<string, PullRequest | ReadError>;
	/** The share of the hour's request budget that is left, 0 to 1; `undefined`: not said. */
	readonly budget: number | undefined;
};

export async function readGitHub(addresses: readonly Address[], signal: AbortSignal): Promise<GitHubRead> {
	const read = new Map<string, PullRequest | ReadError>();
	let budget: number | undefined;
	for (let from = 0; from < addresses.length; from += BATCH) {
		const batch = addresses.slice(from, from + BATCH);
		const answer = await ask(batch, signal);
		const { rateLimit } = answer.data ?? {};
		if (rateLimit) budget = rateLimit.remaining / rateLimit.limit;
		for (const [index, { url }] of batch.entries()) {
			const errors = (answer.errors ?? []).filter(({ path }) => path === undefined || path[0] === `p${index}`);
			const pull = answer.data?.[`p${index}`]?.pullRequest;
			// A field the token may not read is null, with an error of its own: only the checks may be missing.
			const checksHidden = errors.some(({ path }) => path?.includes("statusCheckRollup"));
			const other = errors.find(({ path }) => !path?.includes("statusCheckRollup"));
			read.set(
				url,
				pull && other === undefined
					? pullRequestOf(pull, checksHidden, url)
					: new ReadError(`GitHub: ${other?.message ?? "no such pull request"}`),
			);
		}
	}
	return { read, budget };
}

async function ask(batch: readonly Address[], signal: AbortSignal): Promise<Answer> {
	const { origin } = batch[0]!;
	const { password } = await credentialOf(origin);
	const { host } = new URL(origin);
	const names = batch.map((_, i) => `$o${i}: String!, $r${i}: String!, $n${i}: Int!`).join(", ");
	const parts = batch.map(
		(_, i) => `p${i}: repository(owner: $o${i}, name: $r${i}) { pullRequest(number: $n${i}) { ${FIELDS} } }`,
	);
	const response = await fetch(host === "github.com" ? "https://api.github.com/graphql" : `${origin}/api/graphql`, {
		method: "POST",
		headers: { authorization: `Bearer ${password}`, "content-type": "application/json" },
		body: JSON.stringify({
			query: `query(${names}) { rateLimit { limit remaining } ${parts.join("\n")} }`,
			variables: Object.fromEntries(
				batch.flatMap(({ owner, repo, number }, i) => [
					[`o${i}`, owner],
					[`r${i}`, repo],
					[`n${i}`, number],
				]),
			),
		}),
		signal,
	});
	if (!response.ok) throw new ReadError(`${host} answered ${response.status}`);
	return (await response.json()) as Answer;
}

function pullRequestOf(pull: Pull, checksHidden: boolean, url: string): PullRequest {
	const rollup = pull.commits.nodes[0]?.commit.statusCheckRollup ?? null;
	return {
		title: pull.title,
		draft: pull.isDraft,
		review: reviewOf(pull),
		state: pull.state === "OPEN" ? "open" : pull.state === "MERGED" ? "merged" : "closed",
		head: pull.headRefOid,
		conflict: pull.mergeable === "UNKNOWN" ? null : pull.mergeable === "CONFLICTING",
		checks: checksHidden ? null : rollup === null ? [] : checksOf(rollup, url),
		notes: [
			...pull.comments.nodes.map(
				({ id, author, createdAt, body, url }): Note => ({
					id,
					author: loginOf(author),
					at: Date.parse(createdAt),
					what: "Comment",
					body,
					url,
					lines: [],
				}),
			),
			...pull.reviews.nodes.flatMap(({ id, author, state, submittedAt, body, url, comments }): Note[] => {
				const what = REVIEWS[state];
				if (what === undefined || submittedAt === null) return [];
				return [
					{ id, author: loginOf(author), at: Date.parse(submittedAt), what, body, url, lines: comments.nodes },
				];
			}),
		],
	};
}

function reviewOf({ reviewDecision, latestOpinionatedReviews }: Pull): PullRequest["review"] {
	if (reviewDecision === "REVIEW_REQUIRED") return null;
	if (reviewDecision !== null) return reviewDecision === "APPROVED" ? "approved" : "changes";
	const states = latestOpinionatedReviews?.nodes.map(({ state }) => state) ?? [];
	return states.includes("CHANGES_REQUESTED") ? "changes" : states.includes("APPROVED") ? "approved" : null;
}

function checksOf({ state, contexts }: Rollup, url: string): Check[] {
	const checks = contexts.nodes.map((context): Check => {
		if (context.__typename === "CheckRun") {
			const { id, name, status, conclusion, detailsUrl } = context;
			return {
				id: `${id} ${conclusion}`,
				name,
				state: status !== "COMPLETED" ? "pending" : PASSED.has(conclusion ?? "") ? "passed" : "failed",
				url: detailsUrl ?? url,
			};
		}
		return { id: context.id, name: context.context, state: stateOf(context.state), url: context.targetUrl ?? url };
	});
	const more = contexts.totalCount - contexts.nodes.length;
	// GitHub's own summary stands for the checks past those read.
	if (more > 0) checks.push({ id: `more ${state}`, name: `${more} more checks`, state: stateOf(state), url });
	return checks;
}

function stateOf(state: string): Check["state"] {
	return state === "SUCCESS" ? "passed" : state === "PENDING" || state === "EXPECTED" ? "pending" : "failed";
}

/** GraphQL gives an App the login of its slug, which can be a person's too. */
function loginOf(author: Actor): string {
	if (author === null) return "ghost";
	return author.__typename === "Bot" ? `${author.login}[bot]` : author.login;
}

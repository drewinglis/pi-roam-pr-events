// The forges' tokens, from the machine's own git credentials: asked at each read, since one may be short-lived.

import { execFile } from "node:child_process";
import { ReadError } from "./pull-request.ts";

/** The login git would use for `origin`. */
export function credentialOf(origin: string): Promise<{ readonly username: string; readonly password: string }> {
	const { protocol, host } = new URL(origin);
	return new Promise((resolve, reject) => {
		const none = () => reject(new ReadError(`git has no credential for ${host}`));
		const child = execFile(
			"git",
			["credential", "fill"],
			// Never a prompt: nobody is there to answer it.
			{ timeout: 10_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "true" } },
			(error, stdout) => {
				const field = (name: string) => new RegExp(`^${name}=(.+)$`, "m").exec(stdout)?.[1];
				const password = field("password");
				if (error !== null || password === undefined) none();
				else resolve({ username: field("username") ?? "", password });
			},
		);
		child.stdin?.on("error", none);
		child.stdin?.end(`protocol=${protocol.slice(0, -1)}\nhost=${host}\n\n`);
	});
}

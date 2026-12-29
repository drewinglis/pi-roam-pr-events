// The session's pull requests, a card in the widget tray (pi-roam-widgets).

import { Button, Chip, IconButton, Link } from "@earendil-works/elanor-react";
import {
	CloseIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { WidgetProps } from "pi-roam-widgets/contract.web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { byWork } from "./order.ts";
import { type PrCard, PrCards } from "./own.ts";
import styles from "./widget.module.css";

const READ = ["cards"] as const;
/** How many show before a person asks for more. */
const SHOWN = 5;

export function PullRequestsWidget({ session }: WidgetProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const hold = useHeld(PrCards, { session }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready" || hold.held.data.cards.length === 0) return null;
	const { edit } = hold.held.can;
	const cards = byWork(hold.held.data.cards);
	const more = cards.length - SHOWN;
	return (
		<>
			<ul className={styles.list}>
				{(open ? cards : cards.slice(0, SHOWN)).map((card) => (
					<Row
						card={card}
						key={card.url}
						onDismiss={
							edit === undefined ? undefined : () => action.run((ctx) => edit.dismiss({ url: card.url }, ctx))
						}
					/>
				))}
			</ul>
			{more > 0 ? (
				<Button
					aria-expanded={open}
					className={styles.toggle}
					density="compact"
					hierarchy="tertiary"
					iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					onClick={() => setOpen(!open)}
				>
					{open ? t("showLess") : t("showMore", more)}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}

function Row({ card, onDismiss }: { readonly card: PrCard; readonly onDismiss: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const { url, title, repo, number, state, failing } = card;
	const ended = state === "merged" || state === "closed";
	return (
		<li className={styles.row} data-pull-request={url}>
			<div className={styles.words}>
				<Link className={styles.title} href={url} rel="noopener noreferrer" target="_blank" title={title}>
					{title}
				</Link>
				<span className={styles.repo}>{`${repo} #${number}`}</span>
				<span className={styles.status}>
					<Chip.Root className={styles.chip} density="compact" data-state={state} variant="soft">
						<Chip.Label>{t(state)}</Chip.Label>
					</Chip.Root>
					{failing ? <span data-ci="failed">{t("unreadable")}</span> : ended ? null : <Ci ci={card.ci} />}
				</span>
			</div>
			{ended && onDismiss !== undefined ? (
				<IconButton
					aria-label={t("dismiss", title)}
					className={styles.dismiss}
					density="compact"
					hierarchy="tertiary"
					onClick={onDismiss}
				>
					<CloseIcon />
				</IconButton>
			) : null}
		</li>
	);
}

function Ci({ ci }: { readonly ci: PrCard["ci"] }) {
	const { t } = useMessages(messages);
	if (ci === null) return <span>{t("ciHidden")}</span>;
	const { passed, pending, failed } = ci;
	const all = passed + pending + failed;
	if (all === 0) return null;
	if (failed > 0) return <span data-ci="failed">{t("ciFailed", failed, all)}</span>;
	if (pending > 0) return <span>{t("ciRunning", passed, all)}</span>;
	return <span data-ci="passed">{t("ciPassed")}</span>;
}

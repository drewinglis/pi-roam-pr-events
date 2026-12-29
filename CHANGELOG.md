## [0.4.0]

### Changed

- The list of pull requests starts with those that need the most work, and shows 5 until a person asks for more.

### Added

- The setting `order`, for another order of that list.

## [0.3.0]

### Added

- The count of watched pull requests as a metric, `pi_roam.pr_events.watched`, with `pi-roam-otel` installed.

## [0.2.3]

### Changed

- A more muted purple for merged pull requests.

## [0.2.2]

### Changed

- The states of pull requests have colors like GitHub's, from Pi Roam's palette.

## [0.2.1]

### Changed

- Even spacing in the list of pull requests, whose titles underline only on hover.

## [0.2.0]

### Added

- A card of the session's pull requests in the widget tray, with `pi-roam-widgets` installed: each one's title, state and
  CI. One watched since before this version shows once the agent subscribes to it again.

### Changed

- A paused subscription ends without a message when its pull request merges or closes.

## [0.1.0]

### Added

- Tools to watch a GitHub or Gitea pull request, and messages that wake the session when CI finishes, a comment or review
  arrives, a conflict appears, or it merges or closes.

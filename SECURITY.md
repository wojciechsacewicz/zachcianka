# Security and privacy

If you find a problem, use GitHub’s private vulnerability reporting option when available or contact the maintainer privately. Include the affected version and a minimal example using invented accounts. Never put tokens, database exports, live links to personal content, browser traces or screenshots of private lists in a public issue.

## How your data is stored

| Data | How it is kept |
| --- | --- |
| Passwords | PBKDF2-SHA256 with a random salt and 600,000 iterations. Nobody can read them back. |
| Sessions, OAuth codes and tokens | Only a SHA-256 hash of a 256-bit random value. A database copy can't be used to sign in. |
| Lists, notes, messages and photos | As written, so the app can show them to the people they're shared with. |
| Everything in D1 | Encrypted at rest with AES-256 and in transit with TLS by [Cloudflare](https://developers.cloudflare.com/d1/reference/data-security/). |

Content is not end-to-end encrypted. Whoever runs a deployment, and anyone with access to its Cloudflare account, can read lists, notes and photos. Photos lose their location and camera metadata on upload.

You can sign out every device and disconnect connected apps, or delete your account, in Settings. Deleting an account removes the lists you own with their items, notes and photos. D1 keeps point-in-time history for 7 days on the Free plan and 30 days on paid plans, so deleted data stays in the operator's recovery history for that long.

## Limits on a public instance

Sign-ups, sign-in attempts, invitations, friend requests, notifications, OAuth client registrations and photo storage are limited per account and per address. Wrong passwords are capped per account and per address, and pushes from other people always show who sent them. External images in notes load only after a tap, so a note can't tell its author when you opened it.

## Deployment boundaries

- A link opens a screen. It does not grant access. List membership and OAuth scopes are checked server-side. Group membership is a shortcut for sending invitations.
- Hosting a reachable instance allows account registration. Use a private hostname or an access policy if you intend to restrict who can register. Check OAuth client compatibility before putting an identity proxy in front of the API.
- Photos are private application data. The operator controls the D1 database and backups. Content is not end-to-end encrypted. Push titles and text may be visible on a locked device.
- The service worker caches static assets only. Link previews contain static artwork and a common description. Avoid sharing links that identify private objects outside your group.
- Keep production tokens out of builds, pull requests and local configuration committed to Git. Use separate credentials per deployment and restrict each token to the required account and zone. Keep deployment credentials out of repositories used only for development.
- Use synthetic data for tests. Keep production exports and recordings outside the checkout. Before distributing an archive, follow the [release checks](docs/setup.md).

If credentials are shared accidentally, revoke and replace them first. Review where they were used and who could read them, including CI logs, history and release artifacts. Removing a file from the current branch does not undo an exposure.

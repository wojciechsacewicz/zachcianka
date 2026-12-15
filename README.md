![Zachcianka](docs/zachcianka.svg)

**Shared shopping lists, wishes and notes for two people.**

Zachcianka is a small web app for a couple, or any two people who share a fridge. One of you adds oat milk, the other ticks it off in the shop. You keep a wishlist the other person can quietly plan gifts from, and you leave each other notes. That's most of it.

"Zachcianka" is Polish for a craving or a whim, the sudden "I really want a Kinder Bueno" kind.

**[Open Zachcianka](https://zachcianka.sacewi.cz)** and create an account, or run your own copy.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/list-dark.png">
    <img src="docs/screenshots/list-light.png" width="250" alt="A shared grocery list with four items to buy and two already checked off">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/wishes-dark.png">
    <img src="docs/screenshots/wishes-light.png" width="250" alt="A wishlist with a film camera, a silver bracelet due on 14 February, Kinder Bueno and linen bedsheets">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/notes-dark.png">
    <img src="docs/screenshots/notes-light.png" width="250" alt="Three sticky notes in pink, blue and yellow pinned to the grocery list">
  </picture>
</p>

## Made for your phone

Open it in Safari on an iPhone and choose **Add to Home Screen**. From then on it opens full screen, like any other app: a tab bar at the bottom, sheets that follow your finger, room around the notch and the home indicator, and notifications on iOS 16.4 or later. It works on Android and in desktop browsers too.

It speaks English and Polish and follows your phone's language and light or dark appearance until you pick something else in Settings. You can also choose your own accent color.

## What you can do

- **Shop together.** Shopping lists and checklists you both can add to, edit, check off and undo. Finished lists go to an archive instead of disappearing.
- **Keep a wishlist.** Add something you want with an emoji, a note, a photo, how much you want it and by when. Pin up to three. The other person can mark a wish as bought without being able to change what you wrote.
- **Leave notes.** Sticky notes on a list, or longer shared notes with formatting, pasted screenshots and photos straight from the camera.
- **Get a nudge.** Optional notifications when the other person adds something, with a test button in Settings so you know they work.
- **Sign up with a username.** No email or phone number. Stay signed in for as long as you like, sign out every device at once, or delete your account and everything you own from Settings.

You can invite more people to a list, keep a few friends and groups, and fill in a small profile. Zachcianka is designed around two people, though, and that's where it feels best.

## Ask ChatGPT, if you want to

Zachcianka has an [MCP](https://modelcontextprotocol.io) server at `/mcp`, protected with OAuth. Connect it to ChatGPT or another MCP client and you can type or dictate "add what we need for tonight's lasagne to our shopping list". The client asks you for permission first and only sees lists you can already open. The app works the same without it. See [MCP tools and permissions](docs/MCP.md).

## Try it on your computer

You need Node from `.nvmrc` and Bun 1.4.5. No Cloudflare account is needed: the app and a local database run on your machine.

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run build
bun run preview
```

Open the address that Wrangler prints and create two accounts, one of them in a private window. Make a shopping list with the first, invite the second and check something off. Use `bun run dev` while you change the code. [Development and tests](docs/setup.md) explains the checks and browser tests.

## Host your own

The whole app is one Cloudflare Worker with a D1 database. Vite builds the front end, and the Worker serves the API, notifications and MCP. Your lists stay in your own database. They are not end-to-end encrypted, so whoever runs the deployment can read them.

Forks of this repository don't deploy anything. [Hosting on Cloudflare](docs/hosting.md) walks you through deploying your own copy, from GitHub Actions or from your machine. Read [Security and privacy](SECURITY.md) before you open it to other people.

## Credits

The mobile tab bar uses [Liquid Glass](https://github.com/onlymoein/liquidglass) by Kelvin Zhang and Moein Saharkhiz ([MIT](vendor/LiquidGlass-MIT.txt)).

When a browser can't open an iPhone HEIC photo itself, Zachcianka loads [heic-to](https://github.com/hoppergee/heic-to), built on [libheif](https://github.com/strukturag/libheif) (both LGPL-3.0), as a separate file to decode it.

## License

Zachcianka is released under the [MIT License](LICENSE). Use it, change it, host it or build on it, including commercially. Just keep the copyright notice and the license text with your copy.

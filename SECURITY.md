# Security

Last Light is a static web page. It has no server, no accounts and no analytics, and it collects nothing about the people who use it.

## Reporting a vulnerability

Please report security problems privately: open this repository's **Security** tab and choose **Report a vulnerability**. Please don't open a public issue for them.

## What the page does and doesn't do

- **Network.** It loads its own files plus two web fonts from Google Fonts, and makes no other requests. A Content Security Policy enforces this: scripts only from this site, no network connections from scripts, no plugins, no forms, no `<base>` changes.
- **Storage.** It saves only its display settings (black hole mass, quality, sound and so on) in the browser's `localStorage`. Every value is checked when read back, so a corrupted or tampered entry falls back to the defaults.
- **Page content.** Nothing a visitor types, clicks or passes in the URL is ever written into the page as HTML.
- **Referrer.** No referrer is sent to Google when the fonts load.

## Known limits

- GitHub Pages can't send custom HTTP headers, so the policy is set with a `<meta>` tag. That tag can't stop other sites from embedding the page in a frame. The page has no logins or actions worth hijacking, so this is accepted.
- Google can see the IP address of each visitor when the fonts load. To remove that, self-host the two fonts (both are under the SIL Open Font License) and tighten `style-src` and `font-src` to `'self'`.

// Builds the static site at https://bible-study.subzerodev.com into dist/. It links to the source, never to the running app.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { defineTheme, renderMasthead } from "subzerodev-platform-ui-masthead";
import { darkTheme, ecosystem, ecosystemLabel } from "subzerodev-platform-ui-masthead/presets/subzerodev";

const address = "https://bible-study.subzerodev.com/";
const overview = "A private Bible-study app for a small group: shared narrated reading, questions during the week, and solo study.";

const theme = defineTheme({ ...darkTheme.tokens, spaceInlineInset: "0" });
if (!theme.ok) throw new Error(JSON.stringify(theme.errors));

const main = (path) => `https://subzerodev.com/${path}`;
const masthead = renderMasthead({
  brand: { text: "SubZeroDev", href: main("") },
  meta: "Professional uncertainty since 2026.",
  slogan: "Well… Why not?",
  ecosystem,
  labels: { ecosystem: ecosystemLabel, localNav: "Site navigation" },
  localNav: [
    ["", "Effortless Action"], ["ecosystem/", "The Echo System"], ["in-the-wild/", "In the Wild"],
    ["contamination/", "Contamination"], ["testimonials/", "Testimonials"], ["consulting/", "Consulting"],
    ["investors/", "For Investors"], ["contact/", "Contact"],
  ].map(([path, label]) => ({ href: main(path), label })),
  theme: theme.value,
});
if (!masthead.ok) throw new Error(JSON.stringify(masthead.errors));

const css = masthead.value.css + readFileSync(new URL("site.css", import.meta.url), "utf8");
const icon = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#111113"/><text x="16" y="23" text-anchor="middle" font-family="ui-monospace, monospace" font-size="22" fill="#F3F1EC">0</text></svg>');

const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const link = (href, text) => `<a class="link" href="${href}">${escape(text)}</a>`;
const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;

const footer = [
  [main(""), "SubZeroDev.com"],
  ["https://blog.subzerodev.com/", "Journal"],
  ["https://portfolio.subzerodev.com/", "Portfolio"],
  ["https://github.com/The-Running-Dev?tab=repositories", "Projects"],
  [main("contact/"), "Get in Touch"],
];

function page({ title, description, content, current }) {
  const url = address + (current === "docs" ? "how-it-works.html" : "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<meta name="theme-color" content="#111113">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${address}reader.png">
<link rel="icon" href="${icon}">
<style>${css}</style>
</head>
<body>
<div class="page">
${masthead.value.html}
<p class="section-title">Bible Study</p>
<nav class="section-tabs" aria-label="Pages"><a href="./"${current === "index" ? ' aria-current="page"' : ""}>Overview</a><a href="how-it-works.html"${current === "docs" ? ' aria-current="page"' : ""}>How to Use It</a></nav>
<main class="stack">${content}</main>
<hr class="rule">
<footer class="bar"><p>Trust us… It&#x27;ll be fine. Or not.</p><nav aria-label="Footer links">${footer.map(([href, text]) => link(href, text)).join("")}</nav></footer>
</div>
</body>
</html>
`;
}

const repo = "https://github.com/The-Running-Dev/SubZeroDev.BibleStudy";
const part = (heading, items) => `<section class="tool stack"><h2>${heading}</h2>${list(items.map(escape))}</section>`;

const overviewPage = `<h1>Read It Together, Ask About It, Pick Up Where You Stopped</h1>
<p>An app for a small group that studies the Bible together: shared narrated reading, questions during the week, and solo study. Phones can install it from the browser.</p>
<p class="note">It was built for one private group. This page shows no group's content.</p>
<figure class="shot"><img src="reader.png" width="390" height="844" alt="The reader on a phone, open at Romans 1 in the Berean Standard Bible, with a narrator choice, an audio player and offline download buttons"><figcaption class="note">The reader, from a local copy with the public-domain Berean Standard Bible.</figcaption></figure>
${part("Study Together", [
  "Everyone in a session hears the same narration at the same point.",
  "Any member can play, pause, skip, change the passage, narrator or speed, and end the study. The screen says who paused.",
  "Someone who joins late, or whose connection drops, picks up the current state.",
  "At the end, a member confirms where the group stopped, and the next study resumes there.",
])}
${part("Between Meetings", [
  "Post a question on a verse, a range or a chapter. Others reply when they can.",
  "Questions appear as the reading reaches their verses.",
  "Reminder emails show the meeting in each person's own time zone.",
])}
${part("On Your Own", [
  "A separate bookmark, reading and private notes, kept apart from the group's place.",
  "Download chapters, or a whole translation's text, and read with no connection.",
  "Narration can be downloaded chapter by chapter.",
])}
${part("What It Does Not Do", [
  "It has no built-in voice call. The group talks over its usual one.",
  "It is not a church management system: no public accounts, group discovery or large rooms.",
  "Real iPhone and Android checks are recorded as not yet performed.",
])}
<p>${link("how-it-works.html", "How to use it")}<br>${link(repo, "Source code")}</p>`;

const docsPage = `<h1>How to Use It</h1>
${part("Sign In", [
  "Enter your email address, then the one-time code sent to it. There is no password.",
  "Set a display name and your time zone.",
  "To join a group, open the invitation link its owner sent you. A link admits one person and works for 14 days.",
])}
${part("Read and Listen", [
  "Choose a book and chapter, or type a reference such as Romans 3:12.",
  "The Berean Standard Bible is the default text, narrated by Bob Souer or Barry Hays.",
  "The current verse is highlighted where verified timing exists. Elsewhere the chapter plays without it.",
])}
${part("Study as a Group", [
  "Press Start study. Anyone who arrives later presses Join study.",
  "With a translation that has no narration, the group reads together and a tap on a verse marks it for everyone.",
  "Wrap up by marking each open question Close, Carry forward, Resolved or No longer relevant, and confirming the stopping point.",
])}
${part("Install on a Phone", [
  "Installing is optional. The app also works in the browser.",
  "iPhone, in Safari: Share, then Add to Home Screen, then Add. Sign in again in the installed app.",
  "Android, in Chrome: tap Install when offered, or choose Install app in the menu.",
])}
${part("Keep Chapters Offline", [
  "Press Download for offline on a chapter and wait for Ready. You can include its narration.",
  "To save a whole translation's text, choose the entire-Bible download and keep the page open until it finishes.",
  "The device can clear browser storage. Download again to replace what is missing.",
])}
${part("Run Your Own", [
  "It needs Node.js 24 or later, PostgreSQL and an email relay, and ships as a container.",
  "Setup, deployment, backup and restore are written up in the repository.",
])}
<p>${link(repo + "#readme", "Setup instructions")}<br>${link(repo + "/blob/main/docs/deploy.md", "Deployment guide")}</p>`;

const out = new URL("dist/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(new URL("reader.png", import.meta.url), new URL("reader.png", out));
writeFileSync(new URL("index.html", out), page({ title: "SubZeroDev | Bible Study", description: overview, content: overviewPage, current: "index" }));
writeFileSync(new URL("how-it-works.html", out), page({ title: "SubZeroDev | How to Use Bible Study", description: overview, content: docsPage, current: "docs" }));
writeFileSync(new URL("404.html", out), page({
  title: "SubZeroDev | Not Found",
  description: "That page is not here.",
  content: `<h1>Not Here</h1><p>That page does not exist.</p><p>${link("/", "Bible Study")}</p>`,
}).replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex"><base href="/">'));
writeFileSync(new URL("robots.txt", out), `User-agent: *\nAllow: /\nSitemap: ${address}sitemap.xml\n`);
writeFileSync(new URL("sitemap.xml", out),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${address}</loc></url>\n  <url><loc>${address}how-it-works.html</loc></url>\n</urlset>\n`);
console.log("3 pages written to dist/");

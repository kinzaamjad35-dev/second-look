# Kiroween 2026 — Submission Compliance Checklist

Sources (re-read 29 Nov 2026 PKT): https://kiroween.devpost.com/ (overview), /rules (Official Rules), /resources.
All times PKT (UTC+5) unless marked. **Deadline: Fri 4 Dec 2026, 2:00 PM PST = Sat 5 Dec 2026, 3:00 AM PKT. No extensions, no late submissions. Our target: Thu 3 Dec.**

Category: **Resurrection** ("bring your favorite dead technology back to life": the forgotten "read it later" idea, resurrected for screenshots).

## Required in the submission

| # | Requirement (from the rules) | Status | Notes |
|---|---|---|---|
| 1 | Working software application **built using Kiro** (IDE, CLI, Web and/or Crew). "Insufficient use of Kiro will result in disqualification at the Judges' sole discretion." | PARTLY, see "Code written outside Kiro" below | Specs + steering + hooks exist. Tasks 1-4 and part of 5 were Kiro; 5-17 were finished outside Kiro. Everything left must be done in Kiro on/after 1 Dec. |
| 2 | **New project, created after 30 Oct 2026**, built during the Submission Period. Pre-existing code/work must be disclosed (standard frameworks, libraries, starter templates are fine). | OK | First commit 25 Nov 2026. Disclose in the write-up: Expo create-app template, open-source libraries. |
| 3 | **Public GitHub** repo (not GitLab/Bitbucket) with all source, assets and run instructions | PUBLIC already | https://github.com/kinzaamjad35-dev/second-look. README must say how to run (Expo Go + web demo). Local commits are not on GitHub until Kinza approves a push. |
| 4 | **Open-source license file**, detectable and shown in the repo "About" box | OK | `LICENSE` is MIT. After the next push, check the GitHub About box shows "MIT license". |
| 5 | **`/.kiro` directory at the repo root; never in `.gitignore`** (can disqualify) | OK | `.kiro/{specs,steering,hooks}` present; `.gitignore` has no `.kiro` entry (re-check before submit with `git check-ignore -v .kiro`). |
| 6 | **URL to a working app** (judges' login/instructions go in the private Devpost form) | TODO | Deploy the Expo web build (Demo mode) to Vercel (tasks 15/28). Native app needs Expo Go + the iPhone. Put judge instructions in the form: "web = Demo mode; auto-import is a phone-only feature". |
| 7 | **Text description** of features and functionality | TODO | Draft from README + spec. |
| 8 | **Demo video < 3 minutes**, public on **YouTube**, shows the project **working on the device it was built for** (iPhone), no third-party trademarks or copyrighted music | TODO | Screen-record the iPhone. Use no music or only music you own. Avoid showing other brands' logos in screenshots. Don't show private screenshots; use the Demo set. |
| 9 | **Write-up on how Kiro was used** (IDE/CLI/Web/Crew, custom agents, hooks, spec-driven, steering, MCP, property-based testing, powers) | TODO | Judges "must understand how effectively you used Kiro". Be honest about what was done outside Kiro. |
| 10 | Pick **category** (Resurrection) and **bonus prizes** in the form | TODO | Realistic bonuses: Best Demo (no extra steps), Social Blitz, Bonus Blog. Student bonus only if she is enrolled (she is on a gap year: do not claim). |

## Bonus prizes (optional, all during the Submission Period)

- **Social Blitz:** a public post that **starts with** `#KiroweenHackathon26`; share a favorite thing about Kiro and how it changed how you build; add the URL to the form.
- **Bonus Blog:** public post on a third-party blog platform (Dev.to, Medium...) about Kiro and the project that **says it is written for the Kiroween 2026 hackathon**; add the URL.
- **Best Demo:** nothing extra.
- Not applicable: Startup, Student (gap year), Ghost of Kiroween Past (needs a 2025 registration), Kiro Crew App (needs a separate Crew repo).

## Judging criteria (each 20%)

Potential Impact · **Technological Implementation (how thoroughly and skillfully Kiro is used; variety of Kiro tools; experimentation)** · Design · Innovation · Presentation. Stage One is pass/fail: fits the theme and reasonably applies Kiro.

Variety of Kiro features to show in the write-up: spec-driven development (`.kiro/specs/second-look`: requirements, design, tasks), steering docs (`.kiro/steering`), agent hooks (`.kiro/hooks`), property-based testing (fast-check, many modules), and, still to add on 1 Dec: MCP server and a Kiro Power (and a custom agent if time allows).

## Kiro credits and dates

- Request by **Tue 1 Dec 12:00 PM PT** (Wed 2 Dec 1:00 AM PKT). Already requested 25 Nov; passed review 26 Nov; **ID check email (Didit) still pending**. Devpost name must match the ID exactly.
- Review takes 48 business hours. **Redeem by Fri 4 Dec**; redeemed credits expire 31 Dec.
- Kiro Free plan requests reset on 1 Dec.

## Code written outside Kiro (flag)

The rules say the project must be "built using Kiro" and that insufficient use of Kiro can disqualify. They do **not** forbid code written elsewhere. They do require disclosure of pre-existing code. Because the Kiro Free quota ran out (402 `MONTHLY_REQUEST_COUNT`), these tasks were done outside Kiro by a general-purpose AI assistant working in the terminal: **part of 5, then 6, 8, 9, 10, 12, 13, 14, 16, 17** (see `docs/KIRO_USAGE_LOG.md`, every one is logged honestly).

Risk and mitigation:
1. Do not hide it. The write-up must say which tasks were Kiro-built and which were not. Misrepresenting this is the real disqualification risk.
2. Keep a **visible, substantial Kiro share**: all remaining tasks plus the Kiro-only features (hooks, steering, MCP, a Power) are deliberately saved for Kiro on 1-4 Dec (see `docs/STANDBY_PLAN.md`, "Left for Kiro").
3. Show Kiro usage in the video and write-up: spec-driven task runs, hooks firing, steering files, PBT.
4. The spec (the heart of "spec-driven development") is Kiro-authored and was followed by the outside work; mention that.

## Other rule items to remember

- Eligibility: Pakistan is not on the excluded list (excluded: Quebec, Argentina, Brazil, Italy, Philippines, Russia, Cuba, Iran, North Korea, Syria, Belarus, Crimea, DNR, LNR, UAE). Entrant must be at the age of majority where she lives.
- Third-party APIs/data: only use what we are authorized to use (Gemini API under Google's terms; picsum.photos demo images; fonts must be redistributable).
- The Gemini API key must never be committed or placed in client code (`EXPO_PUBLIC_*`).
- An eligible project wins at most one overall or category prize, plus any bonus prizes.
- Judging period 16 Dec 2026 - 29 Jan 2027, winners about 3 Feb 2027: keep the live URL and the repo up until then.

## Final pre-submit check (run on 3 Dec)

- [ ] `git check-ignore -v .kiro` prints nothing; `.kiro/specs`, `steering`, `hooks` (+ MCP/Power files) are pushed
- [ ] GitHub About shows the MIT license; repo is public; README has run instructions + live URL
- [ ] Live web URL opens in a private window with no login
- [ ] Video: under 3:00, public on YouTube, shows the iPhone, no copyrighted music/trademarks
- [ ] Write-up covers specs, steering, hooks, MCP, PBT, powers and honestly lists the outside-Kiro tasks
- [ ] Category = Resurrection; bonus choices set; post/blog URLs added (hashtag first in the post)
- [ ] Submit by Thu 3 Dec, well before Sat 5 Dec 3:00 AM PKT

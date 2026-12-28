# OlivePace interface guide

**Grow at your own pace.** Direction D combines Soft Minimalism with Apple Gallery aesthetics. Give a single focal point room to breathe. Use subtle shadows and motion that explains a change of state. Pomodor informs timer behavior and customization. Create an original interface and use original or appropriately licensed artwork.

[Product rules](PRD.md) · [Delivery checks](ROADMAP.md)

## One day, two layouts

| Surface | Desktop | Phone |
| --- | --- | --- |
| Sign-in | Pair the OlivePace identity and tagline with a simple email-code and Google sign-in view. Keep language and theme controls visible. | Keep the same controls and a single column. In M1.1 explain why both sign-in methods are disabled. |
| Today | A compact navigation rail, date, focus dial at left and task list above habits at right. | Current task, remaining time and Start first. Tasks and habits follow in a single column. |
| Focus | Large tabular timer and current task. Offer an immersive background and a compact view for working beside another window. | Keep Pause / Resume and Finish within thumb reach. Allow a simple text-only timer. |
| Plan | Task list and day or week calendar side by side. | Switch between list and agenda. Provide edit controls for every drag action. |
| Habits and goals | Weekly check-ins, goal milestones and linked tasks. | One-tap check-ins with undo. Open a detail view for dates, frequency and progress. |
| Insights | A time range, summary and charts with drill-down. | Stack a short summary, chart and accessible data table. |
| Garden and profile | Optional garden, rewards, account settings and appearance. | Reach these from More. Keep the main navigation compact. |

**Navigation proposal.** Desktop uses Today, Focus, Plan, Habits, Goals and Insights. Mobile uses Today, Focus, Plan and More. Keep the active timer accessible while navigating. Remember the preferred home screen per account and widget layouts per screen size.

## Focus appearance

Offer circular, digital, minimal and progress-bar timer styles with readable time text. Allow custom colors and backgrounds. A simple focus environment can combine a static background with optional ambient sound, silent by default and separate from alerts. Defer animated environments and large collections.

Keep progress toward the optional daily target distinct from the active countdown and its estimated local finish time. Neither should compete with the time remaining. In Full rewards, use quiet companion reactions to focus, breaks and achievements. Label rarity in text as well as color.

## Appearance, alerts and floating controls

Keep the header mode switch. In Settings, separate System, Light and Dark from a nine-choice palette selector with miniature surface, text and action previews. Use semantic canvas, panel, divider, selected state, text, focus, control and status colors on every surface. OlivePace Classic is the default. Keep the user's existing selection. Olive, Ocean, Lavender, Sakura, Autumn, Sand, Graphite and Mint remain available with rewards off. Always resolve the ring, track, progress bars and indicators from the active palette. Keep any saved custom timer color as a subtle digit tint.

Group phase sound choices with labeled previews, a single volume control, mute and optional ticking. Keep notifications and the chosen device distinct. Use concise permission feedback without modal interruptions. Add a floating action beside timer settings. Minimal hides chrome until interaction, Compact adds controls and progress, Expanded adds task and phase. Mirror controls in Arabic and isolate digits left to right. A fallback floats inside the app only.

## OlivePace Classic

The production design at `09b5c5b` defines the default. Keep its system font, spacing, card borders, shadows and controls. On desktop, stack the timer above daily progress and Today’s tasks above habits in independent columns. Mirror the two stacks in Arabic. Keep custom orders and sizes independent of palette choice. The live timer link and page cards share the same centered content width.

| Token | Light | Dark |
| --- | --- | --- |
| Canvas | `#F5F8F7` | `#101816` |
| Surface | `#FFFFFF` | `#1B2522` |
| Main text | `#172822` | `#EDF6F2` |
| Secondary text | `#52665E` | `#B4C8BF` |
| Action fill | `#086B5B` | `#90E4CD` |
| Text on action | `#FFFFFF` | `#10392F` |
| Active navigation | `#E2F1EB` | `#233E35` |
| Divider | `#D5DED9` | `#394944` |
| Timer track | `#EAF0ED` | `#13201C` |

## Olive visual tokens

| Token | Light | Dark |
| --- | --- | --- |
| Canvas | `#F6F8F2` | `#141811` |
| Surface | `#FFFFFF` | `#20261B` |
| Main text | `#202B19` | `#F0F5EA` |
| Secondary text | `#53634B` | `#BBC9B1` |
| Action fill | `#48652B` | `#B6D792` |
| Text on action | `#FFFFFF` | `#203114` |

- Use the system sans-serif stack and an Arabic-capable fallback. Start at 16 px for body copy, 28–32 px for page headings and 48–80 px for timer digits. Reserve digit width to prevent jumps.
- Use 4, 8, 12, 16, 24 and 32 px spacing. Give major panels 16–22 px corners. Use dividers within lists and one prominent action per view.
- Provide system, light and dark choices. Apply accents, blur and optional gallery imagery behind a readable surface. Preserve contrast under customization. Avoid a grid of competing cards.
- Make the first session possible without opening settings. Offer timer style, duration, shortcuts, sound and background choices progressively. Use the in-app floating panel when a separate window is unavailable.
- Support keyboard use, visible focus, 44 px touch targets and reduced motion. Announce timer transitions once. Never announce each second or steal focus for rewards.

## States and wording

| Situation | English | Egyptian Arabic |
| --- | --- | --- |
| First run | Start focus | ابدأ التركيز |
| Sign-in | Send me a code | ابعتلي كود |
| No tasks | Add your first task | ضيف أول مهمة |
| Saved remotely | Synced | تمّت المزامنة |
| Upload pending | Syncing… | بنزامن دلوقتي… |
| Offline write | Saved on this device. Waiting for internet. | اتحفظ على الجهاز ده. مستنيين الإنترنت يرجع. |
| Save failed | Couldn't sync. Retry | المزامنة ما تمّتش. جرّب تاني |

Use `lang` and `dir` at the document root. Mirror layout with logical CSS properties. Isolate timers, codes and email addresses so digits and punctuation stay in order. Localize dates, plurals and week starts. Have a native speaker review copy before launch.

## Visual acceptance

Check 320, 390, 768 and 1440 px widths, both languages and themes, long task names, empty lists and 200% zoom. Verify that the task, remaining time and primary action stay legible. Test first sign-in, expired code, pause, zero, overtime, pending edits, reconnect conflict and sign-out. Minimal rewards stay silent during focus. Off hides all reward surfaces.

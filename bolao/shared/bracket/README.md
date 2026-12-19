# Shared prediction bracket — `bolao/shared/bracket/`

Reusable single-elimination **prediction bracket** for the bolão apps. First consumer:
`bolao/copafem2027/` (Copa do Mundo Feminina - 2027). Built so CDB2027 and Libertadores 2027 can
reuse it without code changes: the tournament shape is data.

| File | Role |
|---|---|
| `bracket_core.js` | Pure state/logic (no DOM, no storage, no network). Browser global `window.BolaoBracket`; Node `require()`. |
| `bracket_view.js` | DOM renderer (tree on desktop and mobile; optional per-round list on mobile). Browser global `window.BolaoBracketView`. Needs `bracket_core.js` loaded first. |
| `bracket.css` | Styles. Only shared tokens (`tokens.css`) and the shared `.match-card` vocabulary; every selector is namespaced `.bkt*`. |
| `fixture_core.js` | Pure scoring for per-match score picks on a **fixed** fixture list (group stage, league round, legs). Browser global `window.BolaoFixtures`; Node `require()`. Added v1.1 of this folder (2026-12-03), see §5. |
| `test_bracket_core.mjs` | Unit tests: structure, propagation, invalidation, scoring, ranking, payouts — and `fixture_core.js`. |

Load order in a page: `tokens.css … components.css`, `bracket.css`, then `bracket_core.js`,
`bracket_view.js`, then the app. Add the three files to the app's entry in
`bolao/scripts/cachebust.mjs` → `APP_SHARED_FILES` so `?v=` tracks their content.

**Isolation from the live apps:** none of `copa2026`, `br2026`, `cdb2026` loads these files. Editing
them cannot change those apps. `cdb2026` keeps its own bracket code (`audit_bracket_progression.mjs`,
`test_bracket_propagation.mjs` remain its gates).

## 1. Bracket definition

```js
const def = BolaoBracket.defineBracket({
  rounds:  [{ id: "R16" }, { id: "QF" }, { id: "SF" }, { id: "3P" }, { id: "F" }],
  final: "64",
  thirdPlace: "63",              // optional (CDB has no 3rd-place match: omit it)
  matches: [
    { id: "49", round: "R16", a: "1A", b: "2B" },                       // seed keys
    { id: "57", round: "QF",  a: "Winner Match 49", b: "Winner Match 50" },
    { id: "63", round: "3P",  a: "Loser Match 61",  b: "Loser Match 62" },
    // ...
  ],
});
```

* A side is a **seed key** (any string: `"1A"`, `"Pote1-3"`, `"Flamengo"`) or a reference:
  `"Winner Match N"` / `"Loser Match N"` (copa2026 data style) or `"W49"` / `"L61"` / `"W:49"`.
* Extra fields on a match (date, venue…) are kept in `def.matches[id].meta`.
* `defineBracket` **throws** on: duplicate ids, unknown round, dangling reference, a winner/loser
  consumed twice, a seed used twice, missing final, cycles.
* Returns (frozen): `matches`, `order` (topological: feeders first), `feeds`
  (`{id: [{kind, match, side}]}`), `rounds` (`[{id, label, matches}]` in **tree layout order** —
  siblings that feed the same next match are adjacent), `final`, `thirdPlace`, `seedKeys`.

Two-legged ties (CDB, Libertadores): model each tie as one "match" whose pick is the aggregate
outcome (`advanceSide`), using `mode: "winner"`; keep leg scores in the app.

## 2. Picks and seeds

```js
seeds = { "1A": "Brazil", "2B": "Mexico", ... }           // who is in each seeded slot
picks = { "49": { goalsA: 2, goalsB: 0, advanceSide: "A", teamA: "Brazil", teamB: "Mexico" } }
```

`goalsA/goalsB/advanceSide` are the copa2026 pick fields. `teamA/teamB` are a **snapshot** of the
teams the pick was made for — written by `applyPick`, used by `reconcile` to detect upstream
changes. `review: true` marks a pick whose opponent changed.

| Function | Purpose |
|---|---|
| `parseScore(v)` | Integer 0–20 or `null` (copa2026 rule). |
| `outcomeSide(p)` | `"A"`/`"B"`: decisive score wins, else `advanceSide`. |
| `validatePick(p, mode)` | `null` or `"missing" \| "missingScore" \| "invalidScore" \| "tieNeedsAdvance" \| "inconsistentAdvance" \| "missingWinner"`. `mode`: `"score"` (copa2026) or `"winner"`. |
| `propagatingSide(p)` | Side a pick sends forward: any non-contradictory advancing side, **even before scores** (winner-first filling). |
| `resolve(def, seeds, picks, {mode})` | `{matches: {id: {teamA, teamB, side, winner, loser, complete, pick}}, podium: {champion, runnerUp, third, fourth}, progress: {done, total}}`. `complete` = both teams known and `validatePick === null`. |
| `applyPick(def, seeds, picks, id, patch, {mode})` | Merge a patch (or `null` to clear), snapshot teams, force `advanceSide` from a decisive score, then `reconcile`. Returns `{picks, changes}`. Never mutates inputs. |
| `reconcile(def, seeds, picks, {mode})` | Re-validates the whole tree after any upstream change (earlier pick, group picks, official qualifiers). Returns `{picks, changes}`. |
| `acknowledge(picks, id)` | Clears `review`. |
| `pendingMatches(def, seeds, picks, {mode})` | Ids not yet `complete` (use to block saving). |
| `seedsFromGroupPicks({A: {first, second}, ...})` | `{"1A": …, "2A": …}` for pre-tournament group-stage seeding. |

### Consistency rules (`reconcile`)

For each pick, in topological order:

1. **Cleared** (`{type: "cleared", match, team}`): the team the pick sends through is no longer in
   that slot, or can no longer reach it given what is decided upstream. Clearing cascades.
2. **Opponent changed** (`{type: "opponentChanged", match, team, from, to}`): the advancing team
   is still there but the other side changed → pick kept, `review: true`.
3. **Dormant** (no change emitted): a side is temporarily unknown but the advancing team can still
   get there (e.g. you un-picked a quarter-final). The pick is kept but does not propagate; it
   comes back to life if the upstream is re-filled the same way, and is cleared if it is filled
   differently.
4. Picks without a snapshot (legacy/imported) are adopted silently.

## 3. Scoring (defaults reproduce copa2026 exactly)

```js
const rules = {
  scoring: { exactScore: 10, advance: 5, oneTeamGoals: 1 },   // from the app's config
  bonus:   { champion: 25, runnerUp: 15, third: 10, fourth: 5 },
  advanceRule: "slot",    // "slot" (copa2026, default) | "team"
  pickMode: "score",      // "score" | "winner"
};
```

| Function | Purpose |
|---|---|
| `scoreMatch(pick, result, rules, ctx)` | `null` until the result has `advanceSide`; else `{pts, exact, goalsACorrect, goalsBCorrect, advanceCorrect}`. |
| `officialPodium(def, officialSeeds, results)` | Real podium, `null` until Final or 3rd place decided. |
| `scoreEntry(def, {picks, seeds?}, results, rules, {officialSeeds})` | `{total, matchTotal, exact, bonus: {champion, runnerUp, third, fourth, total, podiumHits}, perMatch, predictedPodium}`. |
| `rankEntries(def, entries, results, rules, ctx)` | Sorted `[{entry, score, rank, tieKey}]`. Cascade: total → exact scores → podiumHits (champion/runner-up/3rd, never 4th); ties share the rank; display-only final order is `entryName.toUpperCase()` **reverse** code-unit order (copa2026 quirk kept so a Python sender can match byte for byte). |
| `payouts(ranked, pot, {first, second, third})` | Ties split their rank's share; a rank skipped by a tie (1,1,3) pays nothing (copa2026 behaviour). |

* `advanceRule: "slot"` — copa2026: each match of your bracket is compared with the **real match of
  the same number**, side by side ("o time real herda a posição futura"). Goals compared per side.
* `advanceRule: "team"` — advance point only if the predicted advancing **team** is the real one;
  goal points only if the predicted pairing is exactly the real pairing. Recommended if an app
  seeds the bracket from participants' group-stage guesses.

No rule value is hard-coded here; apps own their numbers and their own audit (`audit_scoring.py`).

## 4. View

```js
const ctl = BolaoBracketView.mount(container, {
  def, seeds, picks,
  mode: "score",                 // "score" | "winner"
  readOnly: false,
  t: (key, vars) => string|undefined,   // labels; keys listed in BolaoBracketView.DEFAULT_LABELS
  teamLabel: team => team, flag: team => "🇧🇷",
  seedLabel: key => "1º do Grupo A",
  seedShort: key => "1º A",                  // seed text inside path labels (optional)
  matchMeta: id => "10 jul · Fortaleza",
  annotate: (id, resolved) => "+15 pts",     // extra line, e.g. read-only ranking view
  stackWith: { "3P": "F" },                  // render 3rd place under the Final column
  breakpoint: 900, idPrefix: "bkt", showProgress: true,
  onChange: (picks, changes) => {},
});
ctl.getPicks(); ctl.setPicks(p); ctl.setSeeds(s);   // setSeeds reconciles + announces
ctl.setReadOnly(true); ctl.relabel(); ctl.showRound("QF"); ctl.resolve(); ctl.destroy();
```

* **Path before the team exists (D1, 2026-12-18):** an unknown side shows the path in natural
  language, never the raw slot: `pathWinner`/`pathLoser` ("Quem passar entre Brasil e Japão",
  teams of the source match already known in this bracket, or its seeds via `seedShort`), else
  `pathWinnerRound`/`pathLoserRound` ("Quem passar no jogo M57 (Quartas)"). The full text is also
  the side's `title`; the name wraps to two lines.
* **Desktop** (> breakpoint): one column per round, connector lines between sibling matches.
* **Mobile** (<= breakpoint), **tree view — default since v1.1 (2026-12-07)**: the same tree, with
  its connectors, inside the component's own horizontal scroller (the page never scrolls
  sideways), `scroll-snap` one stop per round, the next round peeking in. Above it, the round
  pills as a `role="toolbar"` (roving tabindex, ←/→/Home/End): `aria-current="true"` marks the
  round in view and follows the scroll; activating a pill scrolls the tree to that round and, if
  its first match is off screen, brings it up to where the bar was. Fully editable in place:
  team buttons and score inputs >= 44px, inputs 16px (no iOS zoom), names wrap instead of being
  cut, the round name is repeated on each card (`.bkt-match__round`, `aria-hidden`; the column
  already names it). Both scrollers use `contain: inline-size` so they can never widen a grid/flex
  ancestor.
* **Mobile, list view** (opt-in, "Ver em lista" / "Ver chave"): the v1.0 layout — ARIA `tablist`
  of rounds (←/→/Home/End), one `tabpanel` at a time, prev/next buttons, horizontal swipe. The
  choice lives in memory for the page session (new mounts start from it); nothing is stored. A
  one-column bracket has no bar and is always shown whole.
* Label keys added in v1.1: `viewList`, `viewTree`.
* **Accessibility**: team buttons are real `<button aria-pressed>` with names like
  "Brazil avança (jogo 49)"; score inputs are labelled per team and match; cleared/review changes
  are announced in an `aria-live="polite"` region and highlighted on the card; focus visible on
  every control. DOM is built once with DOM APIs (no `innerHTML`) and patched in place, so typing
  never loses focus.
* Score mode: a decisive score decides the winner; on a draw, clicking a team picks the penalties
  winner; clicking the team the score contradicts clears the score (and says so).

## 5. Fixed fixtures — `fixture_core.js` (`window.BolaoFixtures`)

Additive module (nothing in `bracket_core.js` / `bracket_view.js` changed; v1.2 of 2026-12-03 only
ADDED `groupStandings`, `groupSeeds` and the optional `rankTotals` cascade; v1.3 of 2026-12-07 only
ADDED `opts.criteria: "fifaWwc2027"`). For matches whose two
teams are known in advance — nothing propagates, so no bracket is needed. A pick/result is
`{goalsA, goalsB}`; ids are whatever the app uses (`"A-1"`, `"r1-m3"`…).

```js
const rules = { scoring: { exactScore: 10, result: 5, oneTeamGoals: 1 }, combine: "copa2026" };
BolaoFixtures.scoreFixtures(ids, picks, results, rules)   // {total, exact, resultHits, scored, perMatch}
BolaoFixtures.combine(fixtureScore, BolaoBracket.scoreEntry(...))  // one pool score
BolaoFixtures.rankTotals([{entry, score}])                // same cascade as rankEntries -> payouts()
BolaoFixtures.rankTotals(items, { tiebreak: ["exact", "r16Hits"] })   // custom cascade (v1.2)
BolaoFixtures.groupSeeds({A: ["A1","A2","A3","A4"], …}, fixtures, picks, { manualOrder: {A: […]} })
```

| Function | Purpose |
|---|---|
| `parseScore(v)` | Same as `BolaoBracket.parseScore` (integer 0–20). |
| `outcome(p)` | `"A"` / `"D"` / `"B"` or `null`. |
| `validateScorePick(p)` | `null` or `"missing" \| "missingScore" \| "invalidScore"`. |
| `pendingFixtures(ids, picks)` | Ids whose pick is incomplete (block saving). |
| `scoreFixture(pick, result, rules)` | `null` until both have two valid scores; else `{pts, exact, resultCorrect, goalsACorrect, goalsBCorrect}`. |
| `scoreFixtures(ids, picks, results, rules)` | Sum over `ids` only (stray picks/results never count). |
| `combine(fixtureScore, bracketScore)` | `{total, exact, podiumHits, fixtureTotal, bracketTotal, bonus, fixture, bracket}`; either part may be `null`. Exact scores add up across stages; podium hits come from the bracket. |
| `rankTotals(items, opts?)` | copa2026 cascade (total → exact → podiumHits, reverse-alpha display), output shape of `rankEntries`, so `BolaoBracket.payouts` takes it unchanged. v1.2: `opts.tiebreak` = levels after the total (score field names or `score => number`, each desc); the rank advances whenever any level changes (composite `tieKey`, the br2026 pattern). Without `opts` the behaviour is byte-identical to v1.0. |
| `groupStandings(teams, fixtures, picks, opts?)` | v1.2. Predicted group table: FIFA Women's World Cup 2023 criteria that scores can decide — a) points, b) goal difference, c) goals scored over all group matches; still level: d–f) the same among the tied teams (one pass). Fair play / drawing of lots are not computable: a cluster still level is ordered by `opts.manualOrder` (the participant's choice) when it names every tied team, else it is in `unresolved` (when it touches positions `1..opts.decisive`) and kept in `teams` order — never randomised. Returns `{table, order, ties, unresolved, complete}`; `opts.points` default `{win: 3, draw: 1}`. v1.3: `opts.criteria: "fifaWwc2027"` = FIFA Women's World Cup 2027 regulations, art. 13.1 — teams level on points: a–c) points, goal difference, goals scored in the matches AMONG them, re-applied to the teams still level only while it separates anyone; then d) goal difference and e) goals scored over all group matches, in order, without restarting; what is still level goes to `manualOrder`/`unresolved` as above. Omitted = the 2023 order, byte-identical. |
| `groupSeeds(groups, fixtures, picks, opts?)` | v1.2. `{seeds: {"1A": …, "2A": …}, standings, incomplete, unresolved}` for the top `opts.qualify` (default 2) of every complete group; a qualifying position inside an unresolved tie is left out until the participant orders it (`opts.manualOrder` = `{group: [...]}`), the others are seeded. Best-placed thirds are not handled (no consumer needs them). v1.3: forwards `opts.criteria`. |

`rules.combine`:

* `"copa2026"` (default) — exactly copa2026 `matchPoints()`: exact score **or** 1 pt per side whose
  goals match, **plus** `result` when the outcome is right (copa2026's "advance" read as
  win/draw/loss). Max per match = exact + result.
* `"exclusive"` — exactly cdb2026 `matchPoints()`: exact, else result, else 1 pt per matching side;
  never summed.

## 6. Tests

```bash
node bolao/shared/bracket/test_bracket_core.mjs          # pure logic
node bolao/copafem2027/scripts/test_scoring_parity.mjs   # core + real app data vs shared fixture
python3 bolao/copafem2027/scripts/audit_scoring.py       # independent Python engine, same fixture
node bolao/copafem2027/scripts/test_bracket_browser.mjs  # Playwright, desktop + mobile (tree at 320/375/430 + list view)
```

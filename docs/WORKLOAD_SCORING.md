# Workload scoring (POT-01)

The workload score is computed in one place, `computeWorkloadScore()` in
`src/lib/workload.ts`. It is used by the AI assistant's
`getMembersWithWorkload` tool, Project Health, the Bottleneck Detective,
Change Impact and the Handover brief. No other copy of the formula exists.

## Formula

For one member, over their **active** stories (every status except `DONE`):

```
score = Σ weight                 (unweighted stories count as 3)
      + 4 × overdueCount
      + 2 × upcomingCount
      + 0.5 × activeCount
```

| Term | Meaning |
|---|---|
| `weight` | The story weight (1–13). Stories without a weight count as 3 (Medium). |
| `overdueCount` | Active stories whose due date is **before today**. |
| `upcomingCount` | Active stories due **today or within the next 3 days**. |
| `activeCount` | Number of active stories. |

The overdue and upcoming terms are **additive bonuses per story**. They do not
multiply the story's weight. The original spec ("overdue multiplier 4,
upcoming multiplier 2") could be read either way. The code always used the
additive reading, and that reading is kept, so existing scores and
thresholds stay comparable. For the QA example (7 active stories, total
weight 21, 1 overdue, 3 upcoming) the score is 21 + 4 + 6 + 3.5 = **34.5**.
A multiplicative reading would give a different number. Choosing it would
be a product decision, and the thresholds would need re-tuning.

## Days and timezones

"Today" is the calendar day in the **user's timezone**, which the browser
sends with every request. Due dates are calendar days (see
`src/lib/dates.ts`). A story due today is *upcoming*, not overdue. It
becomes overdue on the next calendar day.

## Levels

Levels are decided on the **exact** score, before any rounding:

| Level | Score |
|---|---|
| Low | < 15 |
| Medium | ≥ 15 and < 35 |
| High (overloaded) | ≥ 35 |

The score shown to users is rounded to one decimal place (34.5 stays 34.5).
Before BUG-11 was fixed, the score was rounded to a whole number first, so
34.5 became 35 and the member was wrongly flagged as overloaded.

## Project Health messaging

An overloaded member's risk text states the score and the threshold. It
mentions the team average only when the project has more than one member
and the member is above that average. A single member is never described
as "above the team average".

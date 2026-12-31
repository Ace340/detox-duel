# Detox Duel

A social focus app where people cut their screen time by completing focus sessions and competing with friends.

## Language

### Focus sessions

**Focus Session**:
A period a person sets aside to stay off distracting apps, with a chosen length. It is active until it becomes a **Completed Session** or a **Cancelled Session**.
_Avoid_: Timer, focus mode, stuck session

**Planned Minutes**:
The length a person chose when starting a **Focus Session**.
_Avoid_: Duration

**Focused Minutes**:
The whole minutes that passed between the start and end of a **Focus Session**, never more than its **Planned Minutes**. All credit is based on these.
_Avoid_: Duration

**Completed Session**:
A **Focus Session** that ended with at least 5 **Focused Minutes**, either by reaching its **Planned Minutes** or by an **Early Finish**. It earns credit.
_Avoid_: Finished session

**Early Finish**:
A person's choice to end a **Focus Session** before its **Planned Minutes** and keep credit for the **Focused Minutes**.
_Avoid_: Complete early

**Cancelled Session**:
A **Focus Session** that a person abandoned, or that ended with fewer than 5 **Focused Minutes**. It earns no credit.
_Avoid_: Failed session

**Credit**:
What a person gains from a **Completed Session**: focus time, points, and progress towards streaks and badges.
_Avoid_: Reward (a duel prize)

**Session Day**:
The calendar day, in the person's local time, on which a **Focus Session** ended. Daily totals and streaks count a session on this day.
_Avoid_: Start date

### App blocking

**Blocking Claim**:
A request by one **Focus Session** or duel to keep certain apps blocked until it ends. An app stays blocked while any claim includes it.
_Avoid_: Blocking state, active duel (when a focus session is meant)

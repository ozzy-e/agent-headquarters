# Agent Headquarters

Agent Headquarters brings Orca agents into one roster so you can see who needs your attention.

## Language

**Local agent**:
An agent in a workspace on this Orca desktop rather than on a paired server.

**Agent identity**:
A **Local agent** keeps its identity while its session or terminal uniquely identifies it without contradicting what HQ already knows, even when **Not live**. A different session in the same terminal or a return after confirmed departure is a new agent.

**Status**:
What Orca last reported about an agent’s work: Working, **Waiting**, **Blocked**, or Done.
_Avoid_: Liveness

**Waiting**:
The agent is awaiting your response, such as approval to proceed.
_Avoid_: Needs you

**Blocked**:
An obstacle, such as a missing dependency, prevents the agent from proceeding.

**Liveness**:
Whether HQ has current information about an agent, independent of the agent’s **Status**. An agent can be both **Live** and Done.
_Avoid_: Activity

**Live**:
HQ can confirm the agent is on the current roster of its local workspace or paired server.
_Avoid_: Working, active

**Not live**:
HQ has only last-known information because it could not confirm the current roster. An agent last reported as **Blocked** might have resumed work since then.
_Avoid_: Offline, stopped

**Need you**:
The group of **Live** agents whose **Status** is **Waiting** or **Blocked**.

**Incomplete roster**:
A roster in which HQ cannot account for every workspace or paired server. An empty **Need you** group in an **Incomplete roster** is not an all-clear.

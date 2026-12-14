# Keep agent status separate from roster liveness

When HQ cannot reach a workspace or paired server, it knows neither that its agents have left nor that they still need attention. We keep their last reported status visible in **All** but mark them **Not live** and exclude them from **Need you**, live counts, and the office floor. This preserves context without treating an old request for help as current.

## Consequences

A confirmed empty roster clears that source’s last-known agents; a failed refresh does not. Even if the source had no known agents, its failure makes the roster incomplete, so an empty **Need you** group is not an all-clear.

# Independent evaluation request

Review the Inside Sales Dashboard implementation as a skeptical product/UI/engineering evaluator. Read the implementation brief and the user's request/reference image, inspect the final code and report, and review the supplied screenshot at 1440 px. Focus on correctness and usability, not stylistic preference alone.

Check:

1. Does the screenshot materially match the reference's hierarchy, density, typography, color, and spacing? Identify concrete defects visible in the screenshot, including clipped text, poor chart sizing, or unusually large empty areas.
2. Are the six KPI definitions and click-through targets coherent and consistent with their server queries? In particular, distinct assignment metrics, today IST, and all-time waiting.
3. Do pending queue counts and opened queue results use the same date-independent/non-date filters, including product, and retain role visibility?
4. Are source, state, city, funnel, SLA-cycle, activity, and report/export semantics accurate and clearly communicated?
5. Does the notification badge now count unread notifications without breaking the alert list?
6. Are service/AMC payload privacy and Inside Sales permissions still enforced?
7. Are test claims and screenshots honestly reported, with clear unresolved gaps?

Return a concise verdict: PASS, PASS WITH FIXES, or FAIL. List only actionable findings, cite file paths and screenshot observations, and separate blockers from minor polish. Do not edit files or change tests. Independent evaluator only; do not run services that touch the dev DB.

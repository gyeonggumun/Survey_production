export const checksUrl = 'https://github.com/gyeonggumun/Survey_production/actions/workflows/production-smoke.yml';
export const checkRunsUrl = 'https://github.com/gyeonggumun/Survey_production/actions/runs';
export const unavailableStatus = { state: 'unavailable', checkedAt: null, runId: null };

const staleAfterMs = 30 * 60 * 60 * 1000;
const outcomes = { success: 'passed', failure: 'failed', timed_out: 'failed' };
const checkEvents = ['schedule', 'deployment_status', 'workflow_dispatch'];

export function summarizeCheckRuns(runs, now = Date.now()) {
  let latest;
  let checkedTime = 0;
  for (const run of runs ?? []) {
    if (run.head_branch !== 'main' || !checkEvents.includes(run.event) || run.status !== 'completed'
      || !Object.hasOwn(outcomes, run.conclusion) || !Number.isSafeInteger(run.id) || run.id <= 0) continue;
    const updated = Date.parse(run.updated_at);
    if (!(updated > checkedTime && updated <= now)) continue;
    latest = run;
    checkedTime = updated;
  }
  if (!latest) return unavailableStatus;

  return {
    state: now - checkedTime >= staleAfterMs ? 'stale' : outcomes[latest.conclusion],
    checkedAt: new Date(checkedTime).toISOString(),
    runId: latest.id,
  };
}

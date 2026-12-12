import { summarizeCheckRuns, unavailableStatus } from '../src/lib/serviceStatus.js';

const workflowRunsUrl = 'https://api.github.com/repos/gyeonggumun/Survey_production/actions/workflows/production-smoke.yml/runs?branch=main&status=completed&per_page=10';

export async function GET() {
  let status = unavailableStatus;
  try {
    const response = await fetch(workflowRunsUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2026-03-10',
        'User-Agent': 'moa-survey-service-status',
      },
      signal: AbortSignal.timeout(4_000),
    });
    if (response.ok) status = summarizeCheckRuns((await response.json()).workflow_runs);
  } catch {
    // 외부 점검 기록을 읽지 못하면 확인 불가 상태를 반환합니다.
  }

  const maxAge = status.state === 'unavailable' ? 30 : 300;
  return Response.json(status, {
    headers: { 'Cache-Control': 'max-age=0, must-revalidate', 'Vercel-CDN-Cache-Control': `max-age=${maxAge}` },
  });
}

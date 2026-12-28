// Match the authenticated routes in App.tsx. The URLSearchParams caller
// decodes the outer next parameter once. Never decode a second path layer.
const routes: Record<string, RegExp> = {
  "/student/dashboard":
    /^\/student\/(?:dashboard|modules(?:\/[\w-]+(?:\/lessons\/[\w-]+\/activities\/[\w-]+)?)?|join|classes|specialty|advanced|avatar|play|create-challenge|challenge\/[\w-]+|gallery|settings|benchmark\/[\w-]+|arena)\/?$/,
  "/teacher/dashboard":
    /^\/teacher\/(?:dashboard|classes(?:\/[\w-]+(?:\/gallery)?)?|students|prep\/[\w-]+|resources|pd|settings|impact|showcase)\/?$/,
  "/pathways":
    /^\/pathways(?:\/(?:welcome(?:\/(?:skills|mission|goals|complete))?|tracks(?:\/[\w-]+){0,2}|challenges(?:\/[\w-]+)?|glossary|profile|join))?\/?$/,
  "/pathways/facilitator":
    /^\/pathways\/facilitator(?:\/(?:cohorts(?:\/[\w-]+)?|tracks|learners(?:\/[\w-]+)?|reports|resources|settings))?\/?$/,
};

export function loginDestination(
  candidate: string | undefined,
  fallback: string,
) {
  if (
    !candidate ||
    candidate.length > 2048 ||
    candidate.includes("\\") ||
    Array.from(candidate).some(
      (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
    )
  )
    return fallback;
  const [path] = candidate.split(/[?#]/, 1);
  return routes[fallback]?.test(path) ? candidate : fallback;
}

import type { Prisma } from "@prisma/client";
import { declaredGameKey } from "../validation/gameSpecific";

type Db = Prisma.TransactionClient;
type Scope = { courseId?: string; teacherId?: string };

// A finish is evidence of a play even if the original start request was lost.
// Count a cross-boundary play once in any window it touches, never twice in
// one window. No student-level data leaves this service.
export async function weeklyEngagement(db: Db, end: Date, scope: Scope = {}) {
  const start = new Date(end.getTime() - 7 * 86400000);
  const rows = await db.$queryRaw<
    {
      studentId: string;
      activityId: string;
      plays: number;
      finishes: number;
      replays: number;
    }[]
  >`
 WITH bounds AS (
   SELECT (${start.toISOString()}::timestamptz AT TIME ZONE 'UTC') AS since,
          (${end.toISOString()}::timestamptz AT TIME ZONE 'UTC') AS until
 ), learners AS (
   SELECT u.id, b.until, greatest(b.since, r.enrolled) AS since
   FROM "User" u CROSS JOIN bounds b
   LEFT JOIN (
     SELECT e."studentId", min(e."enrolledAt") enrolled FROM "Enrollment" e
     JOIN "Course" c ON c.id=e."courseId"
     WHERE (${scope.courseId ?? null}::text IS NULL OR c.id=${scope.courseId ?? null})
       AND (${scope.teacherId ?? null}::text IS NULL OR c."teacherId"=${scope.teacherId ?? null})
     GROUP BY e."studentId"
   ) r ON r."studentId"=u.id
   WHERE u.role='student' AND u."userType"='k8'
     AND (${!scope.teacherId && !scope.courseId} OR r.enrolled<=b.until)
 ), events AS (
   SELECT a."studentId",a."activityId",a."attemptId",false finished,false replay
   FROM "ActivityStart" a JOIN learners l ON l.id=a."studentId"
   WHERE a."startedAt" BETWEEN l.since AND l.until
   UNION ALL
   SELECT p."studentId",p."activityId",f."attemptId",true,f."isReplay"
   FROM "ActivityFinishReceipt" f JOIN "Progress" p ON p.id=f."progressId"
   JOIN learners l ON l.id=p."studentId"
   WHERE f."createdAt" BETWEEN l.since AND l.until
   UNION ALL
   SELECT p."studentId",p."activityId",NULL::uuid,false,false
   FROM "Progress" p JOIN learners l ON l.id=p."studentId"
   WHERE p.status='IN_PROGRESS' AND p."updatedAt" BETWEEN l.since AND l.until
 )
 SELECT "studentId","activityId",count(DISTINCT "attemptId")::int plays,
   count(*) FILTER (WHERE finished)::int finishes,
   count(*) FILTER (WHERE replay)::int replays
 FROM events GROUP BY "studentId","activityId"`;
  const games = await db.activity.findMany({
    where: {
      kind: "INTERACT",
      id: { in: [...new Set(rows.map((r) => r.activityId))] },
    },
    select: { id: true, content: true },
  });
  const ids = new Set(
    games.filter((g) => declaredGameKey(g.content)).map((g) => g.id),
  );
  const gameRows = rows.filter((r) => ids.has(r.activityId));
  const finished = gameRows.filter((r) => r.finishes > 0);
  return {
    activeStudents: new Set(rows.map((r) => r.studentId)).size,
    gameCompletions: finished.length,
    studentsWithGameFinish: new Set(finished.map((r) => r.studentId)).size,
    attemptsStarted: gameRows.reduce((s, r) => s + r.plays, 0),
    attemptsFinished: gameRows.reduce((s, r) => s + r.finishes, 0),
    replaysFinished: gameRows.reduce((s, r) => s + r.replays, 0),
  };
}

// Keep the existing UTC completion streak definition. Starts alone never
// award streak credit. An immutable receipt survives a later replay.
export async function learningDays(db: Db, id: string) {
  const days = await db.$queryRaw<{ day: string }[]>`
 SELECT DISTINCT to_char(f."createdAt",'YYYY-MM-DD') AS day
 FROM "ActivityFinishReceipt" f JOIN "Progress" p ON p.id=f."progressId"
 WHERE p."studentId"=${id}
 UNION
 SELECT to_char(p."updatedAt",'YYYY-MM-DD') FROM "Progress" p
 WHERE p."studentId"=${id} AND p.status='COMPLETED'
 AND NOT EXISTS (SELECT 1 FROM "ActivityFinishReceipt" f WHERE f."progressId"=p.id)`;
  return new Set(days.map((d) => d.day));
}

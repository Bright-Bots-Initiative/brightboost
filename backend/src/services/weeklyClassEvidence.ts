import type { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { weeklyEngagement } from "./engagement";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function weeklyClassEvidence(
  courseId: string,
  teacherId: string,
  end = new Date(),
) {
  return prisma.$transaction(
    (tx) => readWeeklyClassEvidence(tx, courseId, teacherId, end),
    { isolationLevel: "RepeatableRead" },
  );
}

export async function readWeeklyClassEvidence(
  tx: Prisma.TransactionClient,
  courseId: string,
  teacherId: string,
  end: Date,
) {
  const start = new Date(end.getTime() - WEEK_MS);
  const course = await tx.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      _count: {
        select: { enrollments: { where: { enrolledAt: { lte: end } } } },
      },
    },
  });
  if (!course) return null;
  return {
    windowStart: start.toISOString(),
    windowEnd: end.toISOString(),
    rosterSize: course._count.enrollments,
    ...(await weeklyEngagement(tx, end, { courseId, teacherId })),
  };
}

import { NextResponse } from "next/server";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET() {
  try {
    const session = await getSession();

    const [subjects, progressRows, attemptRows] = await Promise.all([
      prisma.subject.findMany({
        where: session ? { ownerId: session.userId } : { ownerId: null },
        orderBy: { createdAt: "asc" },
        include: {
          nodes: {
            orderBy: { orderIndex: "asc" },
          },
          edges: true,
        },
      }),
      session
        ? prisma.userNodeProgress.findMany({
            where: { userId: session.userId },
          })
        : Promise.resolve([]),
      session
        ? prisma.explanationAttempt.findMany({
            where: { userId: session.userId },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve([]),
    ]);

    const progressMap = new Map<
      string,
      { status: NodeStatus; bestScore: number }
    >();
    const attemptsMap = new Map<
      string,
      {
        id: string;
        explanation: string;
        score: number;
        passed: boolean;
        feedback: string;
        matchedTerms: string[];
        missingTerms: string[];
        misconception: string | null;
        createdAt: Date;
      }[]
    >();

    if (session) {
      progressRows.forEach((p) => {
        progressMap.set(p.nodeId, { status: p.status, bestScore: p.bestScore });
      });

      attemptRows.forEach((a) => {
        const list = attemptsMap.get(a.nodeId) ?? [];
        list.push({
          id: a.id,
          explanation: a.explanation,
          score: a.score,
          passed: a.passed,
          feedback: a.feedback,
          matchedTerms: a.matchedTerms,
          missingTerms: a.missingTerms,
          misconception: a.misconception,
          createdAt: a.createdAt,
        });
        attemptsMap.set(a.nodeId, list);
      });
    }

    const formattedSubjects = subjects.map((subject) => ({
      id: subject.id,
      slug: subject.slug,
      title: subject.title,
      description: subject.description,
      ownerId: subject.ownerId,
      isPublic: subject.isPublic,
      edges: subject.edges,
      nodes: subject.nodes.map((node, index) => {
        const userProgress = progressMap.get(node.id);
        const defaultStatus =
          index === 0 ? NodeStatus.UNLOCKED : NodeStatus.LOCKED;

        return {
          id: node.id,
          slug: node.slug,
          title: node.title,
          shortPrompt: node.shortPrompt,
          hint: node.hint,
          keyTerms: node.keyTerms,
          x: node.x,
          y: node.y,
          status: session ? userProgress?.status ?? defaultStatus : defaultStatus,
          bestScore: session ? userProgress?.bestScore ?? 0 : 0,
          xpReward: node.xpReward,
          attempts: session ? attemptsMap.get(node.id) ?? [] : [],
        };
      }),
    }));

    return NextResponse.json({
      user: session
        ? { id: session.userId, name: session.name, email: session.email }
        : null,
      subjects: formattedSubjects,
    });
  } catch (error) {
    console.error("GET /api/subjects error:", error);
    return NextResponse.json(
      { error: "Failed to load subjects" },
      { status: 500 }
    );
  }
}
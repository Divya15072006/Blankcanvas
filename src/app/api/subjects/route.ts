import { NextResponse } from "next/server";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET() {
  try {
    const session = await getSession();

    const subjects = await prisma.subject.findMany({
      where: session
        ? {
            OR: [{ ownerId: null }, { ownerId: session.userId }],
          }
        : {
            ownerId: null,
          },
      orderBy: { createdAt: "asc" },
      include: {
        nodes: {
          orderBy: { orderIndex: "asc" },
          ...(session
            ? {
                include: {
                  attempts: {
                    where: { userId: session.userId },
                    orderBy: { createdAt: "desc" },
                    take: 10,
                  },
                  progress: {
                    where: { userId: session.userId },
                    take: 1,
                  },
                },
              }
            : {}),
        },
        edges: true,
      },
    });

    const formattedSubjects = subjects.map((subject) => ({
      id: subject.id,
      slug: subject.slug,
      title: subject.title,
      description: subject.description,
      ownerId: subject.ownerId,
      edges: subject.edges,
      nodes: subject.nodes.map((node) => {
        const nodeWithRelations = node as typeof node & {
          progress?: { status: NodeStatus; bestScore: number }[];
          attempts?: unknown[];
        };

        const userProgress =
          session && Array.isArray(nodeWithRelations.progress)
            ? nodeWithRelations.progress[0]
            : undefined;

        const status: NodeStatus = userProgress
          ? userProgress.status
          : node.orderIndex === 1
          ? NodeStatus.UNLOCKED
          : NodeStatus.LOCKED;

        const bestScore = userProgress ? userProgress.bestScore : 0;

        return {
          id: node.id,
          slug: node.slug,
          title: node.title,
          shortPrompt: node.shortPrompt,
          hint: node.hint,
          keyTerms: node.keyTerms,
          x: node.x,
          y: node.y,
          status,
          bestScore,
          xpReward: node.xpReward,
          attempts:
            session && Array.isArray(nodeWithRelations.attempts)
              ? nodeWithRelations.attempts
              : [],
        };
      }),
    }));

    return NextResponse.json({
      subjects: formattedSubjects,
      user: session
        ? { id: session.userId, name: session.name, email: session.email }
        : null,
    });
  } catch (error) {
    console.error("GET /api/subjects error:", error);
    return NextResponse.json(
      { error: "Failed to load subjects" },
      { status: 500 }
    );
  }
}
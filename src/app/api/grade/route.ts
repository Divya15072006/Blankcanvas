import { NextResponse } from "next/server";
import { z } from "zod";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { gradeExplanation } from "@/lib/gemini";
import { getSession } from "@/lib/auth";

const GradeRequestSchema = z.object({
  nodeId: z.string().min(1),
  explanation: z
    .string()
    .trim()
    .min(10, "Write at least a short sentence explaining the concept."),
});

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to grade explanations and save your progress." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = GradeRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 }
      );
    }

    const { nodeId, explanation } = parsed.data;

    const node = await prisma.conceptNode.findUnique({
      where: { id: nodeId },
      include: {
        outEdges: {
          include: {
            toNode: true,
          },
        },
      },
    });

    if (!node) {
      return NextResponse.json({ error: "Concept node not found" }, { status: 404 });
    }

    const result = await gradeExplanation({
      title: node.title,
      prompt: node.shortPrompt,
      keyTerms: node.keyTerms,
      explanation,
    });

    // Save attempt linked to this user
    await prisma.explanationAttempt.create({
      data: {
        userId: session.userId,
        nodeId: node.id,
        explanation,
        score: result.score,
        passed: result.passed,
        feedback: result.feedback,
        matchedTerms: result.matchedTerms,
        missingTerms: result.missingTerms,
        misconception: result.misconception,
      },
    });

    // Update this user's personal progress on the node
    const existingProgress = await prisma.userNodeProgress.findUnique({
      where: {
        userId_nodeId: {
          userId: session.userId,
          nodeId: node.id,
        },
      },
    });

    const newBestScore = Math.max(existingProgress?.bestScore ?? 0, result.score);
    const newStatus: NodeStatus =
      result.passed || existingProgress?.status === NodeStatus.MASTERED
        ? NodeStatus.MASTERED
        : NodeStatus.UNLOCKED;

    await prisma.userNodeProgress.upsert({
      where: {
        userId_nodeId: {
          userId: session.userId,
          nodeId: node.id,
        },
      },
      update: {
        status: newStatus,
        bestScore: newBestScore,
      },
      create: {
        userId: session.userId,
        nodeId: node.id,
        status: newStatus,
        bestScore: newBestScore,
      },
    });

    // Unlock downstream nodes for this user if they passed
    const unlockedNodeIds: string[] = [];
    if (result.passed) {
      for (const edge of node.outEdges) {
        const targetId = edge.toNodeId;
        const targetProgress = await prisma.userNodeProgress.findUnique({
          where: {
            userId_nodeId: {
              userId: session.userId,
              nodeId: targetId,
            },
          },
        });

        if (!targetProgress || targetProgress.status === NodeStatus.LOCKED) {
          await prisma.userNodeProgress.upsert({
            where: {
              userId_nodeId: {
                userId: session.userId,
                nodeId: targetId,
              },
            },
            update: {
              status: NodeStatus.UNLOCKED,
            },
            create: {
              userId: session.userId,
              nodeId: targetId,
              status: NodeStatus.UNLOCKED,
              bestScore: 0,
            },
          });
          unlockedNodeIds.push(targetId);
        }
      }
    }

    return NextResponse.json({
      result,
      unlockedNodeIds,
    });
  } catch (error) {
    console.error("POST /api/grade error:", error);
    return NextResponse.json(
      { error: "Failed to grade explanation" },
      { status: 500 }
    );
  }
}
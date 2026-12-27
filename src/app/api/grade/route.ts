import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { gradeExplanation } from "@/lib/gemini";

const GradeSchema = z.object({
  nodeId: z.string().min(1),
  explanation: z
    .string()
    .min(10, "Write at least a sentence explaining the concept."),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = GradeSchema.safeParse(body);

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
            toNode: {
              include: {
                inEdges: {
                  include: { fromNode: true },
                },
              },
            },
          },
        },
      },
    });

    if (!node) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }

    // 1. Grade with Gemini
    const result = await gradeExplanation({
      title: node.title,
      prompt: node.shortPrompt,
      keyTerms: node.keyTerms,
      explanation,
    });

    // 2. Save the attempt
    const attempt = await prisma.explanationAttempt.create({
      data: {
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

    // 3. Update node status & best score
    const newBestScore = Math.max(node.bestScore, result.score);
    const newStatus = result.passed ? "MASTERED" : node.status;

    await prisma.conceptNode.update({
      where: { id: node.id },
      data: {
        bestScore: newBestScore,
        status: newStatus,
      },
    });

    // 4. Unlock downstream nodes if all prerequisites are now mastered
    const unlockedNodeIds: string[] = [];

    if (result.passed) {
      for (const edge of node.outEdges) {
        const target = edge.toNode;
        if (target.status !== "LOCKED") continue;

        const allPrereqsMastered = target.inEdges.every((inEdge) =>
          inEdge.fromNodeId === node.id
            ? true
            : inEdge.fromNode.status === "MASTERED"
        );

        if (allPrereqsMastered) {
          await prisma.conceptNode.update({
            where: { id: target.id },
            data: { status: "UNLOCKED" },
          });
          unlockedNodeIds.push(target.id);
        }
      }
    }

    return NextResponse.json({
      attempt,
      result,
      status: newStatus,
      bestScore: newBestScore,
      unlockedNodeIds,
    });
  } catch (error) {
    console.error("POST /api/grade error:", error);
    return NextResponse.json(
      { error: "Grading failed. Check your GEMINI_API_KEY and try again." },
      { status: 500 }
    );
  }
}
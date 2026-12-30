import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];

const GradeSchema = z.object({
  nodeId: z.string().min(1),
  explanation: z
    .string()
    .trim()
    .min(10, "Write at least a short sentence explaining the concept."),
});

interface GradeResult {
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini request timed out")), ms)
    ),
  ]);
}

function localGradeFallback(
  title: string,
  keyTerms: string[],
  explanation: string
): GradeResult {
  const lower = explanation.toLowerCase();
  const matchedTerms = keyTerms.filter((term) =>
    lower.includes(term.toLowerCase())
  );
  const missingTerms = keyTerms.filter(
    (term) => !lower.includes(term.toLowerCase())
  );

  const termRatio =
    keyTerms.length > 0 ? matchedTerms.length / keyTerms.length : 0.5;
  const wordBonus = Math.min(20, Math.floor(explanation.split(/\s+/).length / 2));
  const score = Math.max(
    45,
    Math.min(92, Math.round(40 + termRatio * 45 + wordBonus))
  );
  const passed = score >= 70;

  return {
    score,
    passed,
    feedback: passed
      ? `Solid plain-English explanation of ${title}! (Graded with local fallback while Gemini was slow.)`
      : `You're on the right track for ${title}. Try including a couple of the missing terms below and resubmit.`,
    matchedTerms,
    missingTerms,
    misconception: null,
  };
}

async function gradeExplanation(
  title: string,
  shortPrompt: string,
  keyTerms: string[],
  explanation: string
): Promise<GradeResult> {
  const prompt = `You are a friendly CS tutor grading a student's plain-English explanation.
Concept: "${title}"
Prompt asked: "${shortPrompt}"
Key terms to look for: ${JSON.stringify(keyTerms)}
Student's explanation: "${explanation}"

Return ONLY valid JSON with this exact shape:
{
  "score": integer from 0 to 100,
  "passed": boolean (true if score >= 70),
  "feedback": "1-2 clear, encouraging sentences explaining what they nailed or what to refine",
  "matchedTerms": ["terms from the key terms list they clearly covered"],
  "missingTerms": ["terms from the key terms list they missed"],
  "misconception": string or null
}`;

  for (const model of MODELS) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: "application/json" },
        }),
        6000
      );

      const parsed = JSON.parse(response.text ?? "{}");
      const score =
        typeof parsed.score === "number"
          ? Math.max(0, Math.min(100, Math.round(parsed.score)))
          : 70;

      return {
        score,
        passed: typeof parsed.passed === "boolean" ? parsed.passed : score >= 70,
        feedback:
          typeof parsed.feedback === "string" && parsed.feedback.trim()
            ? parsed.feedback.trim()
            : "Nice explanation!",
        matchedTerms: Array.isArray(parsed.matchedTerms)
          ? parsed.matchedTerms.filter((t: unknown): t is string => typeof t === "string")
          : [],
        missingTerms: Array.isArray(parsed.missingTerms)
          ? parsed.missingTerms.filter((t: unknown): t is string => typeof t === "string")
          : [],
        misconception:
          typeof parsed.misconception === "string" && parsed.misconception.trim()
            ? parsed.misconception.trim()
            : null,
      };
    } catch (err) {
      console.warn(`Grade model ${model} failed/timed out, trying next...`, err);
    }
  }

  console.warn("All Gemini models unavailable for grading, using local fallback.");
  return localGradeFallback(title, keyTerms, explanation);
}

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to grade your explanation." },
        { status: 401 }
      );
    }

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
      include: { subject: true },
    });

    if (!node) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }

    const result = await gradeExplanation(
      node.title,
      node.shortPrompt,
      node.keyTerms,
      explanation
    );

    // Save attempt for this user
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

    // Update user's progress on this node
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
        bestScore: newBestScore,
        status: newStatus,
      },
      create: {
        userId: session.userId,
        nodeId: node.id,
        bestScore: newBestScore,
        status: newStatus,
      },
    });

    // Unlock downstream nodes if this node is mastered
    const unlockedNodeIds: string[] = [];
    if (result.passed) {
      const outgoingEdges = await prisma.conceptEdge.findMany({
        where: { fromNodeId: node.id },
      });

      for (const edge of outgoingEdges) {
        const targetProgress = await prisma.userNodeProgress.findUnique({
          where: {
            userId_nodeId: {
              userId: session.userId,
              nodeId: edge.toNodeId,
            },
          },
        });

        if (!targetProgress || targetProgress.status === NodeStatus.LOCKED) {
          await prisma.userNodeProgress.upsert({
            where: {
              userId_nodeId: {
                userId: session.userId,
                nodeId: edge.toNodeId,
              },
            },
            update: { status: NodeStatus.UNLOCKED },
            create: {
              userId: session.userId,
              nodeId: edge.toNodeId,
              status: NodeStatus.UNLOCKED,
              bestScore: 0,
            },
          });
          unlockedNodeIds.push(edge.toNodeId);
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
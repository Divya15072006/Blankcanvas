import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const MODELS = [
  "gemini-3.5-flash-lite", // Fastest primary model
  "gemini-helium",         // First fallback
  "gemini-3.8-flash",      // Second stable fallback
];

interface GradeResult {
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
}

async function gradeWithFallback(
  ai: GoogleGenAI,
  prompt: string
): Promise<{ text: string; modelUsed: string }> {
  let lastError: unknown;

  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      });
      const text = response.text;
      if (text) return { text, modelUsed: model };
    } catch (err) {
      lastError = err;
      // Try next model in fallback chain
    }
  }

  throw lastError ?? new Error("All Gemini models failed to respond.");
}

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    const body = await req.json();
    const nodeId = typeof body.nodeId === "string" ? body.nodeId.trim() : "";
    const explanation =
      typeof body.explanation === "string" ? body.explanation.trim() : "";

    if (!nodeId || explanation.length < 10) {
      return NextResponse.json(
        { error: "Write at least a short sentence explaining the concept." },
        { status: 400 }
      );
    }

    const node = await prisma.conceptNode.findUnique({
      where: { id: nodeId },
      include: {
        subject: {
          select: { id: true, title: true, ownerId: true },
        },
      },
    });

    if (!node) {
      return NextResponse.json({ error: "Concept node not found." }, { status: 404 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    const prompt = `You are a friendly, encouraging college tutor grading a student's plain-English explanation of a concept.

Subject: ${node.subject.title}
Concept: ${node.title}
Prompt asked: ${node.shortPrompt}
Expected key terms: ${(node.keyTerms || []).join(", ") || "core ideas of the topic"}

Student's explanation:
"""
${explanation}
"""

Return ONLY valid JSON matching this exact shape:
{
  "score": <integer 0 to 100>,
  "passed": <boolean, true if score >= 70>,
  "feedback": "<2-3 concise, encouraging sentences explaining what they nailed and what to add>",
  "matchedTerms": [<strings from expected key terms that the student covered>],
  "missingTerms": [<strings from expected key terms that are still missing>],
  "misconception": <string describing any major misconception, or null if none>
}`;

    const { text, modelUsed } = await gradeWithFallback(ai, prompt);

    let parsed: GradeResult;
    try {
      const raw = JSON.parse(text);
      const score = Math.max(0, Math.min(100, Math.round(Number(raw.score) || 0)));
      parsed = {
        score,
        passed: score >= 70,
        feedback:
          typeof raw.feedback === "string" && raw.feedback.trim()
            ? raw.feedback.trim()
            : "Good effort! Try mentioning a couple more key terms.",
        matchedTerms: Array.isArray(raw.matchedTerms)
          ? raw.matchedTerms.map(String)
          : [],
        missingTerms: Array.isArray(raw.missingTerms)
          ? raw.missingTerms.map(String)
          : [],
        misconception:
          typeof raw.misconception === "string" && raw.misconception.trim()
            ? raw.misconception.trim()
            : null,
      };
    } catch {
      return NextResponse.json(
        { error: "Received an unreadable response from Gemini. Please try again." },
        { status: 502 }
      );
    }

    // Save the attempt
    await prisma.explanationAttempt.create({
      data: {
        userId: session.userId,
        nodeId: node.id,
        explanation,
        score: parsed.score,
        passed: parsed.passed,
        feedback: parsed.feedback,
        matchedTerms: parsed.matchedTerms,
        missingTerms: parsed.missingTerms,
        misconception: parsed.misconception,
      },
    });

    // Update node status & bestScore if passed
    const newBestScore = Math.max(node.bestScore ?? 0, parsed.score);
    const unlockedNodeIds: string[] = [];

    if (parsed.passed) {
      await prisma.conceptNode.update({
        where: { id: node.id },
        data: {
          status: "MASTERED",
          bestScore: newBestScore,
        },
      });

      // Find outgoing edges to unlock dependent nodes
      const outgoing = await prisma.conceptEdge.findMany({
        where: { fromNodeId: node.id },
        select: { toNodeId: true },
      });

      for (const edge of outgoing) {
        const target = await prisma.conceptNode.findUnique({
          where: { id: edge.toNodeId },
          select: { id: true, status: true },
        });
        if (target && target.status === "LOCKED") {
          await prisma.conceptNode.update({
            where: { id: target.id },
            data: { status: "UNLOCKED" },
          });
          unlockedNodeIds.push(target.id);
        }
      }
    } else if (newBestScore !== node.bestScore) {
      await prisma.conceptNode.update({
        where: { id: node.id },
        data: { bestScore: newBestScore },
      });
    }

    return NextResponse.json({
      result: parsed,
      unlockedNodeIds,
      modelUsed,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const isRateLimit =
      message.includes("429") ||
      message.toLowerCase().includes("quota") ||
      message.toLowerCase().includes("rate limit");

    if (isRateLimit) {
      return NextResponse.json(
        {
          error:
            "AI grading is temporarily busy. Please wait a few seconds and try again.",
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      {
        error:
          "Could not reach Gemini right now. Please try submitting your explanation again.",
      },
      { status: 503 }
    );
  }
}
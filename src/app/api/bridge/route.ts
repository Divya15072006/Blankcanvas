import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

const BridgeSchema = z.object({
  fromNodeId: z.string().min(1),
  toNodeId: z.string().min(1),
  userBridge: z
    .string()
    .trim()
    .min(10, "Write at least a short sentence connecting the two concepts."),
});

interface BridgeEvalResult {
  score: number;
  feedback: string;
}

function localBridgeFallback(
  fromTitle: string,
  toTitle: string,
  userBridge: string
): BridgeEvalResult {
  const words = userBridge.trim().split(/\s+/).length;
  const score = Math.min(85, Math.max(60, 50 + words * 2));
  return {
    score,
    feedback: `Good attempt linking ${fromTitle} and ${toTitle}! (Evaluated with local fallback while Gemini is busy.)`,
  };
}

async function evaluateBridge(
  fromTitle: string,
  toTitle: string,
  userBridge: string
): Promise<BridgeEvalResult> {
  const prompt = `Evaluate how well a student connected two CS concepts in one sentence.
Concept A: "${fromTitle}"
Concept B: "${toTitle}"
Student's bridge: "${userBridge}"

Return valid JSON with:
- "score": integer 0 to 100
- "feedback": 1-2 crisp, encouraging sentences.`;

  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const parsed = JSON.parse(response.text ?? "{}");
      const score =
        typeof parsed.score === "number"
          ? Math.max(0, Math.min(100, Math.round(parsed.score)))
          : 70;

      return {
        score,
        feedback:
          typeof parsed.feedback === "string" && parsed.feedback.trim()
            ? parsed.feedback
            : "Nice connection between these two concepts!",
      };
    } catch (err) {
      console.warn(`Bridge Gemini model ${model} unavailable, trying next...`, err);
    }
  }

  console.warn("All Gemini models unavailable for bridge, using local fallback.");
  return localBridgeFallback(fromTitle, toTitle, userBridge);
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ bridges: [] });
    }

    const bridges = await prisma.bridgeChallenge.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    if (bridges.length === 0) {
      return NextResponse.json({ bridges: [] });
    }

    const nodeIds = Array.from(
      new Set(bridges.flatMap((b) => [b.fromNodeId, b.toNodeId]))
    );

    const nodes = await prisma.conceptNode.findMany({
      where: { id: { in: nodeIds } },
      select: {
        id: true,
        title: true,
        subject: { select: { title: true } },
      },
    });

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    const formatted = bridges.map((b) => {
      const fromNode = nodeMap.get(b.fromNodeId);
      const toNode = nodeMap.get(b.toNodeId);

      return {
        id: b.id,
        fromTitle: fromNode?.title ?? "Deleted Concept",
        fromSubject: fromNode?.subject.title ?? "Unknown",
        toTitle: toNode?.title ?? "Deleted Concept",
        toSubject: toNode?.subject.title ?? "Unknown",
        userBridge: b.userBridge,
        score: b.score,
        feedback: b.feedback,
        createdAt: b.createdAt,
      };
    });

    return NextResponse.json({ bridges: formatted });
  } catch (error) {
    console.error("GET /api/bridge error:", error);
    return NextResponse.json(
      { error: "Failed to load saved bridges" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to evaluate and save bridge challenges." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = BridgeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 }
      );
    }

    const { fromNodeId, toNodeId, userBridge } = parsed.data;

    const [fromNode, toNode] = await Promise.all([
      prisma.conceptNode.findUnique({ where: { id: fromNodeId } }),
      prisma.conceptNode.findUnique({ where: { id: toNodeId } }),
    ]);

    if (!fromNode || !toNode) {
      return NextResponse.json({ error: "Nodes not found" }, { status: 404 });
    }

    const evalResult = await evaluateBridge(
      fromNode.title,
      toNode.title,
      userBridge
    );

    const saved = await prisma.bridgeChallenge.create({
      data: {
        userId: session.userId,
        fromNodeId,
        toNodeId,
        userBridge,
        score: evalResult.score,
        feedback: evalResult.feedback,
      },
    });

    return NextResponse.json({ bridge: saved, evalResult });
  } catch (error) {
    console.error("POST /api/bridge error:", error);
    return NextResponse.json(
      { error: "Failed to evaluate bridge challenge" },
      { status: 500 }
    );
  }
}
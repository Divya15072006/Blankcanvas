import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const BridgeSchema = z.object({
  fromNodeId: z.string().min(1),
  toNodeId: z.string().min(1),
  userBridge: z
    .string()
    .min(10, "Write at least a short sentence connecting the two concepts."),
});

export async function POST(req: Request) {
  try {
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

    const prompt = `Evaluate how well a student connected two CS concepts in one sentence.
Concept A: "${fromNode.title}"
Concept B: "${toNode.title}"
Student's bridge: "${userBridge}"

Return valid JSON with:
- "score": integer 0 to 100
- "feedback": 1-2 crisp, encouraging sentences.`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });

    const evalResult = JSON.parse(
      response.text ?? '{"score": 70, "feedback": "Nice connection!"}'
    );

    const saved = await prisma.bridgeChallenge.create({
      data: {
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
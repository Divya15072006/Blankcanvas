import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

const GenerateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Enter a subject title (at least 2 characters).")
    .max(60, "Keep the title under 60 characters."),
  syllabus: z
    .string()
    .trim()
    .max(2000, "Keep syllabus notes under 2000 characters.")
    .optional(),
});

interface GeneratedNode {
  slug: string;
  title: string;
  shortPrompt: string;
  hint: string;
  keyTerms: string[];
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function buildFallbackNodes(title: string, syllabus?: string): GeneratedNode[] {
  const customTopics = (syllabus || "")
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
    .slice(0, 4);

  const defaults = [
    `${title} Fundamentals`,
    `Core ${title} Mechanics`,
    `${title} Trade-offs & Patterns`,
    `Applied ${title} Systems`,
  ];

  const titles = [0, 1, 2, 3].map((i) => customTopics[i] || defaults[i]);

  return titles.map((nodeTitle, idx) => ({
    slug: `${slugify(nodeTitle) || `concept-${idx + 1}`}-${idx + 1}`,
    title: nodeTitle.slice(0, 40),
    shortPrompt: `Explain ${nodeTitle} in plain English and why it matters in ${title}.`,
    hint: `Break down what ${nodeTitle} does, when you use it, and one simple analogy.`,
    keyTerms: [
      nodeTitle.toLowerCase(),
      title.toLowerCase(),
      "purpose",
      "example",
      "trade-off",
    ],
  }));
}

async function generateNodesWithAI(
  title: string,
  syllabus?: string
): Promise<GeneratedNode[]> {
  const prompt = `You are designing a 4-node prerequisite learning graph for a student studying "${title}".
${syllabus ? `The student provided these topics/notes:\n${syllabus}` : ""}

Return ONLY valid JSON matching this exact structure:
{
  "nodes": [
    {
      "slug": "short-kebab-case-slug",
      "title": "Concise Node Title (max 32 chars)",
      "shortPrompt": "One clear plain-English question asking the student to explain this concept.",
      "hint": "One helpful analogy or nudge without giving away the whole answer.",
      "keyTerms": ["term1", "term2", "term3", "term4", "term5"]
    }
  ]
}

Rules:
- Exactly 4 nodes ordered from foundational (index 0) to intermediate (index 1 & 2) to capstone (index 3).
- Keep titles crisp so they fit inside a diagram box.`;

  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const parsed = JSON.parse(response.text ?? "{}");
      if (Array.isArray(parsed.nodes) && parsed.nodes.length === 4) {
        return parsed.nodes.map((n: Record<string, unknown>, idx: number) => ({
          slug:
            typeof n.slug === "string" && n.slug.trim()
              ? `${slugify(n.slug)}-${idx + 1}`
              : `node-${idx + 1}`,
          title:
            typeof n.title === "string" && n.title.trim()
              ? n.title.trim().slice(0, 40)
              : `Concept ${idx + 1}`,
          shortPrompt:
            typeof n.shortPrompt === "string" && n.shortPrompt.trim()
              ? n.shortPrompt.trim()
              : `Explain concept ${idx + 1} of ${title} in plain English.`,
          hint:
            typeof n.hint === "string" && n.hint.trim()
              ? n.hint.trim()
              : "Think of a simple everyday analogy.",
          keyTerms: Array.isArray(n.keyTerms)
            ? n.keyTerms
                .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
                .slice(0, 6)
            : [title.toLowerCase(), "concept", "example"],
        }));
      }
    } catch (err) {
      console.warn(`Generate graph model ${model} unavailable, trying next...`, err);
    }
  }

  console.warn("All Gemini models unavailable for graph generation, using fallback.");
  return buildFallbackNodes(title, syllabus);
}

const NODE_COORDS = [
  { x: 120, y: 200, status: NodeStatus.UNLOCKED, xpReward: 50, orderIndex: 1 },
  { x: 380, y: 120, status: NodeStatus.LOCKED, xpReward: 75, orderIndex: 2 },
  { x: 380, y: 280, status: NodeStatus.LOCKED, xpReward: 100, orderIndex: 3 },
  { x: 640, y: 200, status: NodeStatus.LOCKED, xpReward: 120, orderIndex: 4 },
];

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to generate a custom subject graph." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = GenerateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { title, syllabus } = parsed.data;
    const baseSlug = slugify(title) || "custom-subject";
    const uniqueSlug = `${baseSlug}-${Date.now().toString(36)}`;

    const generatedNodes = await generateNodesWithAI(title, syllabus);

    const subject = await prisma.subject.create({
      data: {
        slug: uniqueSlug,
        title,
        description: syllabus
          ? syllabus.slice(0, 140)
          : `Custom ${title} prerequisite graph.`,
      },
    });

    const createdNodeIds: string[] = [];

    for (let i = 0; i < 4; i++) {
      const nodeData = generatedNodes[i];
      const layout = NODE_COORDS[i];

      const created = await prisma.conceptNode.create({
        data: {
          subjectId: subject.id,
          slug: nodeData.slug,
          title: nodeData.title,
          shortPrompt: nodeData.shortPrompt,
          hint: nodeData.hint,
          keyTerms: nodeData.keyTerms,
          x: layout.x,
          y: layout.y,
          status: layout.status,
          xpReward: layout.xpReward,
          orderIndex: layout.orderIndex,
        },
      });
      createdNodeIds.push(created.id);
    }

    const edges = [
      [createdNodeIds[0], createdNodeIds[1]],
      [createdNodeIds[0], createdNodeIds[2]],
      [createdNodeIds[1], createdNodeIds[3]],
      [createdNodeIds[2], createdNodeIds[3]],
    ];

    for (const [fromNodeId, toNodeId] of edges) {
      await prisma.conceptEdge.create({
        data: {
          subjectId: subject.id,
          fromNodeId,
          toNodeId,
        },
      });
    }

    return NextResponse.json({ subjectId: subject.id }, { status: 201 });
  } catch (error) {
    console.error("POST /api/subjects/generate error:", error);
    return NextResponse.json(
      { error: "Failed to generate custom graph." },
      { status: 500 }
    );
  }
}
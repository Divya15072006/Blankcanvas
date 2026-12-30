import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];

const SyllabusFileSchema = z.object({
  name: z.string().min(1),
  mimeType: z.string().min(1),
  data: z.string().min(1), // base64 string without data URL prefix
});

const GenerateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Enter a subject title (at least 2 characters).")
    .max(60, "Keep the title under 60 characters."),
  syllabus: z
    .string()
    .trim()
    .max(6000, "Keep syllabus notes under 6000 characters.")
    .optional(),
  syllabusFiles: z.array(SyllabusFileSchema).max(5).optional(),
  nodeCount: z.union([z.literal(4), z.literal(6), z.literal(8)]).default(4),
});

interface GeneratedNode {
  slug: string;
  title: string;
  shortPrompt: string;
  hint: string;
  keyTerms: string[];
}

interface LayoutSpec {
  coords: { x: number; y: number; xpReward: number }[];
  edges: [number, number][];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Gemini request timed out")), ms)
    ),
  ]);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function getLayout(nodeCount: 4 | 6 | 8): LayoutSpec {
  if (nodeCount === 6) {
    return {
      coords: [
        { x: 115, y: 200, xpReward: 50 },
        { x: 315, y: 115, xpReward: 65 },
        { x: 315, y: 285, xpReward: 65 },
        { x: 525, y: 115, xpReward: 85 },
        { x: 525, y: 285, xpReward: 85 },
        { x: 735, y: 200, xpReward: 120 },
      ],
      edges: [
        [0, 1],
        [0, 2],
        [1, 3],
        [2, 4],
        [3, 5],
        [4, 5],
      ],
    };
  }

  if (nodeCount === 8) {
    return {
      coords: [
        { x: 110, y: 200, xpReward: 50 },
        { x: 275, y: 100, xpReward: 60 },
        { x: 275, y: 300, xpReward: 60 },
        { x: 455, y: 80, xpReward: 75 },
        { x: 455, y: 200, xpReward: 75 },
        { x: 455, y: 320, xpReward: 75 },
        { x: 635, y: 140, xpReward: 95 },
        { x: 635, y: 260, xpReward: 120 },
      ],
      edges: [
        [0, 1],
        [0, 2],
        [1, 3],
        [1, 4],
        [2, 4],
        [2, 5],
        [3, 6],
        [4, 6],
        [4, 7],
        [5, 7],
      ],
    };
  }

  return {
    coords: [
      { x: 130, y: 200, xpReward: 50 },
      { x: 420, y: 120, xpReward: 75 },
      { x: 420, y: 280, xpReward: 100 },
      { x: 710, y: 200, xpReward: 120 },
    ],
    edges: [
      [0, 1],
      [0, 2],
      [1, 3],
      [2, 3],
    ],
  };
}

function buildFallbackNodes(
  title: string,
  nodeCount: number,
  syllabus?: string
): GeneratedNode[] {
  const customTopics = (syllabus || "")
    .split(/[\n,;]+/)
    .map((t) => t.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((t) => t.length >= 3)
    .slice(0, nodeCount);

  const defaults = [
    `${title} Fundamentals`,
    `Core ${title} Architecture`,
    `${title} Key Operations`,
    `${title} Design Patterns`,
    `${title} Performance`,
    `${title} Reliability`,
    `${title} Security`,
    `Applied ${title} Systems`,
  ];

  const titles = Array.from(
    { length: nodeCount },
    (_, i) => customTopics[i] || defaults[i] || `${title} Topic ${i + 1}`
  );

  return titles.map((nodeTitle, idx) => ({
    slug: `${slugify(nodeTitle) || `concept-${idx + 1}`}-${idx + 1}`,
    title: nodeTitle.slice(0, 36),
    shortPrompt: `Explain ${nodeTitle} in plain English and why it matters in ${title}.`,
    hint: `Break down what ${nodeTitle} does, when you use it, and one concrete real-world example.`,
    keyTerms: [
      nodeTitle.toLowerCase(),
      title.toLowerCase(),
      "core mechanism",
      "real-world use case",
      "limitation",
    ],
  }));
}

async function generateNodesWithAI(
  title: string,
  nodeCount: number,
  syllabus?: string,
  syllabusFiles?: { name: string; mimeType: string; data: string }[]
): Promise<{ nodes: GeneratedNode[]; usedFallback: boolean }> {
  const fileNames = syllabusFiles?.map((f) => f.name).join(", ");
  const prompt = `You are designing a ${nodeCount}-node prerequisite learning graph for a student studying "${title}".
${syllabus ? `The student provided these topics/notes:\n${syllabus}` : ""}
${
  syllabusFiles && syllabusFiles.length > 0
    ? `The student attached ${syllabusFiles.length} syllabus file(s): ${fileNames}. Read all of them carefully and base the ${nodeCount} nodes directly on the key topics inside them.`
    : ""
}

Return ONLY valid JSON matching this exact structure:
{
  "nodes": [
    {
      "slug": "short-kebab-case-slug",
      "title": "Concise Node Title (max 30 chars)",
      "shortPrompt": "One clear plain-English question asking the student to explain this concept.",
      "hint": "One helpful analogy or nudge without giving away the whole answer.",
      "keyTerms": ["specific technical term 1", "term 2", "term 3", "term 4", "term 5"]
    }
  ]
}

Rules:
- Exactly ${nodeCount} nodes ordered from foundational (index 0) to intermediate to capstone (index ${nodeCount - 1}).
- Keep titles crisp so they fit cleanly inside a diagram box.
- Every item in "keyTerms" MUST be a specific, domain-relevant technical term for that exact node (e.g., for "S3 bucket": ["object storage", "bucket", "durability", "access policy", "static hosting"]).
- NEVER use generic filler words like "purpose", "example", "trade-off", "concept", "overview", or "definition" in keyTerms.`;

  const contents =
    syllabusFiles && syllabusFiles.length > 0
      ? [
          {
            role: "user",
            parts: [
              { text: prompt },
              ...syllabusFiles.map((file) => ({
                inlineData: {
                  mimeType: file.mimeType,
                  data: file.data,
                },
              })),
            ],
          },
        ]
      : prompt;

  for (const model of MODELS) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents,
          config: { responseMimeType: "application/json" },
        }),
        30000
      );

      const rawText = (response.text ?? "{}")
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();

      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed.nodes) && parsed.nodes.length === nodeCount) {
        const nodes = parsed.nodes.map(
          (n: Record<string, unknown>, idx: number) => ({
            slug:
              typeof n.slug === "string" && n.slug.trim()
                ? `${slugify(n.slug)}-${idx + 1}`
                : `node-${idx + 1}`,
            title:
              typeof n.title === "string" && n.title.trim()
                ? n.title.trim().slice(0, 36)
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
                  .filter(
                    (t): t is string =>
                      typeof t === "string" && t.trim().length > 0
                  )
                  .slice(0, 6)
              : [title.toLowerCase(), "core mechanism"],
          })
        );
        return { nodes, usedFallback: false };
      }
    } catch (err) {
      console.warn(
        `Generate graph model ${model} unavailable/timed out, trying next...`,
        err
      );
    }
  }

  console.warn(
    "All Gemini models unavailable for graph generation, using fallback."
  );
  return {
    nodes: buildFallbackNodes(title, nodeCount, syllabus),
    usedFallback: true,
  };
}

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

    const { title, syllabus, syllabusFiles, nodeCount } = parsed.data;

    // Prevent duplicate subject titles (case-insensitive) for this user
    const existing = await prisma.subject.findFirst({
      where: {
        ownerId: session.userId,
        title: { equals: title, mode: "insensitive" },
      },
      select: { id: true, title: true },
    });

    if (existing) {
      return NextResponse.json(
        { error: `You already have a graph named "${existing.title}".` },
        { status: 409 }
      );
    }

    const baseSlug = slugify(title) || "custom-subject";
    const uniqueSlug = `${baseSlug}-${Date.now().toString(36)}`;

    const { nodes: generatedNodes, usedFallback } = await generateNodesWithAI(
      title,
      nodeCount,
      syllabus,
      syllabusFiles
    );
    const layout = getLayout(nodeCount);

    const subject = await prisma.subject.create({
      data: {
        slug: uniqueSlug,
        title,
        description: syllabus
          ? syllabus.slice(0, 140)
          : syllabusFiles && syllabusFiles.length > 0
          ? `Generated from ${syllabusFiles.length} file(s) (${nodeCount} nodes).`
          : `Custom ${title} prerequisite graph (${nodeCount} nodes).`,
        ownerId: session.userId,
      },
    });

    const createdNodeIds: string[] = [];

    for (let i = 0; i < nodeCount; i++) {
      const nodeData = generatedNodes[i];
      const spec = layout.coords[i];

      const created = await prisma.conceptNode.create({
        data: {
          subjectId: subject.id,
          slug: nodeData.slug,
          title: nodeData.title,
          shortPrompt: nodeData.shortPrompt,
          hint: nodeData.hint,
          keyTerms: nodeData.keyTerms,
          x: spec.x,
          y: spec.y,
          status: i === 0 ? NodeStatus.UNLOCKED : NodeStatus.LOCKED,
          xpReward: spec.xpReward,
          orderIndex: i + 1,
        },
      });
      createdNodeIds.push(created.id);
    }

    for (const [fromIdx, toIdx] of layout.edges) {
      if (createdNodeIds[fromIdx] && createdNodeIds[toIdx]) {
        await prisma.conceptEdge.create({
          data: {
            subjectId: subject.id,
            fromNodeId: createdNodeIds[fromIdx],
            toNodeId: createdNodeIds[toIdx],
          },
        });
      }
    }

    return NextResponse.json(
      { subjectId: subject.id, usedFallback },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/subjects/generate error:", error);
    return NextResponse.json(
      { error: "Failed to generate custom graph." },
      { status: 500 }
    );
  }
}
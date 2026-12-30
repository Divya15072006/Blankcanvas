import { NextResponse } from "next/server";
import { z } from "zod";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const AddNodeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Enter a concept title (at least 2 characters).")
    .max(40, "Keep the title under 40 characters."),
  shortPrompt: z.string().trim().max(240).optional(),
  hint: z.string().trim().max(240).optional(),
  prerequisiteNodeId: z.string().optional(),
  xpReward: z.number().int().min(25).max(200).default(75),
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to add a node." },
        { status: 401 }
      );
    }

    const { id: subjectId } = await context.params;
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId },
      include: { nodes: { orderBy: { orderIndex: "asc" } } },
    });

    if (!subject) {
      return NextResponse.json(
        { error: "Subject not found." },
        { status: 404 }
      );
    }

    if (subject.ownerId !== session.userId) {
      return NextResponse.json(
        { error: "You can only add nodes to your own custom graphs." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = AddNodeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { title, shortPrompt, hint, prerequisiteNodeId, xpReward } =
      parsed.data;

    // Pick clean coordinates on the SVG canvas so the new node doesn't overlap
    const count = subject.nodes.length;
    const x = Math.min(760, 120 + (count % 4) * 200);
    const y = count < 4 ? 200 : count % 2 === 0 ? 110 : 290;

    const newNode = await prisma.conceptNode.create({
      data: {
        subjectId: subject.id,
        slug: `${slugify(title) || "node"}-${Date.now().toString(36)}`,
        title,
        shortPrompt:
          shortPrompt && shortPrompt.length > 0
            ? shortPrompt
            : `Explain ${title} in plain English and why it matters in ${subject.title}.`,
        hint:
          hint && hint.length > 0
            ? hint
            : `Think about what problem ${title} solves and give one simple example.`,
        keyTerms: [title.toLowerCase(), subject.title.toLowerCase(), "example"],
        x,
        y,
        status: prerequisiteNodeId ? NodeStatus.LOCKED : NodeStatus.UNLOCKED,
        xpReward,
        orderIndex: count + 1,
      },
    });

    if (prerequisiteNodeId) {
      const prereqExists = subject.nodes.some(
        (n) => n.id === prerequisiteNodeId
      );
      if (prereqExists) {
        await prisma.conceptEdge.create({
          data: {
            subjectId: subject.id,
            fromNodeId: prerequisiteNodeId,
            toNodeId: newNode.id,
          },
        });
      }
    }

    return NextResponse.json({ node: newNode }, { status: 201 });
  } catch (error) {
    console.error("POST /api/subjects/[id]/nodes error:", error);
    return NextResponse.json(
      { error: "Failed to add node." },
      { status: 500 }
    );
  }
}
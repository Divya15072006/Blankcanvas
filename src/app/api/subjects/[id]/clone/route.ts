import { NextResponse } from "next/server";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to clone this graph." },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const source = await prisma.subject.findUnique({
      where: { id },
      include: {
        nodes: { orderBy: { orderIndex: "asc" } },
        edges: true,
      },
    });

    if (!source || (!source.isPublic && source.ownerId !== session.userId)) {
      return NextResponse.json(
        { error: "This graph is not shared publicly." },
        { status: 404 }
      );
    }

    const clonedSubject = await prisma.subject.create({
      data: {
        slug: `${source.slug}-copy-${Date.now().toString(36)}`,
        title: `${source.title} (Copy)`,
        description: source.description,
        ownerId: session.userId,
        isPublic: false,
      },
    });

    const idMap = new Map<string, string>();

    for (const node of source.nodes) {
      const created = await prisma.conceptNode.create({
        data: {
          subjectId: clonedSubject.id,
          slug: `${node.slug}-${Date.now().toString(36)}`,
          title: node.title,
          shortPrompt: node.shortPrompt,
          hint: node.hint,
          keyTerms: node.keyTerms,
          x: node.x,
          y: node.y,
          status:
            node.orderIndex === 1 ? NodeStatus.UNLOCKED : NodeStatus.LOCKED,
          xpReward: node.xpReward,
          orderIndex: node.orderIndex,
        },
      });
      idMap.set(node.id, created.id);
    }

    for (const edge of source.edges) {
      const newFrom = idMap.get(edge.fromNodeId);
      const newTo = idMap.get(edge.toNodeId);
      if (newFrom && newTo) {
        await prisma.conceptEdge.create({
          data: {
            subjectId: clonedSubject.id,
            fromNodeId: newFrom,
            toNodeId: newTo,
          },
        });
      }
    }

    return NextResponse.json({ subjectId: clonedSubject.id }, { status: 201 });
  } catch (error) {
    console.error("POST /api/subjects/[id]/clone error:", error);
    return NextResponse.json(
      { error: "Failed to clone graph." },
      { status: 500 }
    );
  }
}
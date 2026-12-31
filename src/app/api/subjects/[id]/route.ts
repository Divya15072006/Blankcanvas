import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

function replaceWholePhrase(text: string, oldPhrase: string, newPhrase: string): string {
  if (!text || !oldPhrase || oldPhrase === newPhrase) return text;
  const escaped = oldPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(escaped, "gi");
  return text.replace(regex, newPhrase);
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const subject = await prisma.subject.findUnique({
      where: { id },
      include: {
        nodes: true,
        edges: true,
      },
    });

    if (!subject) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    return NextResponse.json({ subject });
  } catch {
    return NextResponse.json(
      { error: "Could not load subject." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    const { id } = await context.params;
    const body = await req.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";

    if (!title || title.length < 2 || title.length > 60) {
      return NextResponse.json(
        { error: "Title must be between 2 and 60 characters." },
        { status: 400 }
      );
    }

    const existing = await prisma.subject.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        ownerId: true,
        nodes: {
          select: {
            id: true,
            title: true,
            shortPrompt: true,
            hint: true,
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    if (existing.ownerId !== session.userId) {
      return NextResponse.json(
        { error: "You can only rename your own graphs." },
        { status: 403 }
      );
    }

    const oldTitle = existing.title;

    // 1. Update Subject title
    const updated = await prisma.subject.update({
      where: { id },
      data: { title },
      select: { id: true, title: true },
    });

    // 2. Also fix any occurrences of the old typo inside its ConceptNodes
    if (oldTitle && oldTitle.toLowerCase() !== title.toLowerCase()) {
      for (const node of existing.nodes) {
        const nextNodeTitle = replaceWholePhrase(node.title, oldTitle, title);
        const nextPrompt = replaceWholePhrase(node.shortPrompt, oldTitle, title);
        const nextHint = replaceWholePhrase(node.hint, oldTitle, title);

        if (
          nextNodeTitle !== node.title ||
          nextPrompt !== node.shortPrompt ||
          nextHint !== node.hint
        ) {
          await prisma.conceptNode.update({
            where: { id: node.id },
            data: {
              title: nextNodeTitle,
              shortPrompt: nextPrompt,
              hint: nextHint,
            },
          });
        }
      }
    }

    return NextResponse.json({ subject: updated });
  } catch {
    return NextResponse.json(
      { error: "Could not rename subject right now." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    const { id } = await context.params;
    const existing = await prisma.subject.findUnique({
      where: { id },
      select: { id: true, ownerId: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    if (existing.ownerId !== session.userId) {
      return NextResponse.json(
        { error: "You can only delete your own graphs." },
        { status: 403 }
      );
    }

    await prisma.subject.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json(
      { error: "Could not delete subject right now." },
      { status: 500 }
    );
  }
}
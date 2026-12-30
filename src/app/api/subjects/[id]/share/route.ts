import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function PATCH(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const { id } = await context.params;
    const subject = await prisma.subject.findUnique({ where: { id } });

    if (!subject) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    if (subject.ownerId !== session.userId) {
      return NextResponse.json(
        { error: "Only the graph owner can change sharing settings." },
        { status: 403 }
      );
    }

    const updated = await prisma.subject.update({
      where: { id },
      data: { isPublic: !subject.isPublic },
    });

    return NextResponse.json({ isPublic: updated.isPublic });
  } catch (error) {
    console.error("PATCH /api/subjects/[id]/share error:", error);
    return NextResponse.json(
      { error: "Failed to update sharing setting." },
      { status: 500 }
    );
  }
}
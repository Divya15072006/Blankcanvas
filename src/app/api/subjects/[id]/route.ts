import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

const PROTECTED_SLUGS = new Set(["dbms", "operating-systems", "os"]);

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in to delete a custom graph." },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json(
        { error: "Subject ID is required." },
        { status: 400 }
      );
    }

    const subject = await prisma.subject.findUnique({
      where: { id },
      select: { id: true, slug: true, title: true, ownerId: true },
    });

    if (!subject) {
      return NextResponse.json(
        { error: "Subject not found." },
        { status: 404 }
      );
    }

    if (
      subject.ownerId === null ||
      PROTECTED_SLUGS.has(subject.slug.toLowerCase()) ||
      ["dbms", "operating systems"].includes(subject.title.toLowerCase())
    ) {
      return NextResponse.json(
        { error: "Default seeded subjects cannot be deleted." },
        { status: 403 }
      );
    }

    if (subject.ownerId !== session.userId) {
      return NextResponse.json(
        { error: "You can only delete custom graphs that you created." },
        { status: 403 }
      );
    }

    await prisma.subject.delete({
      where: { id: subject.id },
    });

    return NextResponse.json({ deletedId: subject.id });
  } catch (error) {
    console.error("DELETE /api/subjects/[id] error:", error);
    return NextResponse.json(
      { error: "Failed to delete subject." },
      { status: 500 }
    );
  }
}
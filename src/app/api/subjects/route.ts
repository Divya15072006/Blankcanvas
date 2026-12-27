import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const subjects = await prisma.subject.findMany({
      include: {
        nodes: {
          orderBy: { orderIndex: "asc" },
          include: {
            attempts: {
              orderBy: { createdAt: "desc" },
              take: 5,
            },
          },
        },
        edges: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ subjects });
  } catch (error) {
    console.error("GET /api/subjects error:", error);
    return NextResponse.json(
      { error: "Failed to load subjects" },
      { status: 500 }
    );
  }
}
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { NodeStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";

const RegisterSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = RegisterSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const { name, password } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
        },
        select: {
          id: true,
          name: true,
          email: true,
        },
      });

      // Find global starter templates (ownerId: null) and clone them for this user
      const starterSubjects = await tx.subject.findMany({
        where: { ownerId: null },
        include: {
          nodes: { orderBy: { orderIndex: "asc" } },
          edges: true,
        },
      });

      const userTag = createdUser.id.slice(-6);
      const timeTag = Date.now().toString(36);

      for (const template of starterSubjects) {
        const clonedSubject = await tx.subject.create({
          data: {
            slug: `${template.slug}-${userTag}-${timeTag}`,
            title: template.title,
            description: template.description,
            ownerId: createdUser.id,
            isPublic: false,
          },
        });

        // Map old template node IDs -> new cloned node IDs so edges point correctly
        const nodeIdMap = new Map<string, string>();

        for (let i = 0; i < template.nodes.length; i++) {
          const node = template.nodes[i];
          const clonedNode = await tx.conceptNode.create({
            data: {
              subjectId: clonedSubject.id,
              slug: node.slug,
              title: node.title,
              shortPrompt: node.shortPrompt,
              hint: node.hint,
              keyTerms: node.keyTerms,
              x: node.x,
              y: node.y,
              status: i === 0 ? NodeStatus.UNLOCKED : NodeStatus.LOCKED,
              bestScore: 0,
              xpReward: node.xpReward,
              orderIndex: node.orderIndex,
            },
          });
          nodeIdMap.set(node.id, clonedNode.id);
        }

        for (const edge of template.edges) {
          const newFromId = nodeIdMap.get(edge.fromNodeId);
          const newToId = nodeIdMap.get(edge.toNodeId);
          if (newFromId && newToId) {
            await tx.conceptEdge.create({
              data: {
                subjectId: clonedSubject.id,
                fromNodeId: newFromId,
                toNodeId: newToId,
              },
            });
          }
        }
      }

      return createdUser;
    });

    await createSession({
      userId: user.id,
      name: user.name,
      email: user.email,
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    console.error("POST /api/auth/register error:", error);
    return NextResponse.json(
      { error: "Failed to register account." },
      { status: 500 }
    );
  }
}
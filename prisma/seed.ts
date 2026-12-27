import { PrismaClient, NodeStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dbms = await prisma.subject.upsert({
    where: { slug: "dbms" },
    update: {},
    create: {
      slug: "dbms",
      title: "DBMS",
      description: "Core relational database concepts for exams and interviews.",
    },
  });

  const nodesData = [
    {
      slug: "relational-schema",
      title: "Relational Schema",
      shortPrompt: "Explain what a relational schema is and how tables store data.",
      hint: "Think of it as the blueprint of a table: table name, column names, and data types.",
      keyTerms: ["table", "columns", "attributes", "rows", "data types"],
      x: 120,
      y: 200,
      status: NodeStatus.UNLOCKED,
      xpReward: 50,
      orderIndex: 1,
    },
    {
      slug: "keys",
      title: "Primary & Foreign Keys",
      shortPrompt: "Explain how primary keys and foreign keys keep tables connected and valid.",
      hint: "One uniquely identifies each row in its own table; the other points to a row in another table.",
      keyTerms: ["unique", "primary key", "foreign key", "relationship", "reference"],
      x: 380,
      y: 120,
      status: NodeStatus.LOCKED,
      xpReward: 75,
      orderIndex: 2,
    },
    {
      slug: "normalization",
      title: "Normalization (1NF–3NF)",
      shortPrompt: "Why do we normalize tables, and what problem does it solve?",
      hint: "Focus on avoiding duplicate data and insert/update/delete anomalies.",
      keyTerms: ["redundancy", "anomalies", "1NF", "2NF", "3NF"],
      x: 380,
      y: 280,
      status: NodeStatus.LOCKED,
      xpReward: 100,
      orderIndex: 3,
    },
    {
      slug: "acid",
      title: "ACID Transactions",
      shortPrompt: "Explain what ACID guarantees when multiple operations run together.",
      hint: "Think of a bank transfer: either both debit and credit succeed, or neither does.",
      keyTerms: ["atomicity", "consistency", "isolation", "durability"],
      x: 640,
      y: 200,
      status: NodeStatus.LOCKED,
      xpReward: 120,
      orderIndex: 4,
    },
  ];

  const createdNodes: Record<string, string> = {};

  for (const n of nodesData) {
    const node = await prisma.conceptNode.upsert({
      where: { subjectId_slug: { subjectId: dbms.id, slug: n.slug } },
      update: {},
      create: { ...n, subjectId: dbms.id },
    });
    createdNodes[n.slug] = node.id;
  }

  const edges = [
    ["relational-schema", "keys"],
    ["relational-schema", "normalization"],
    ["keys", "acid"],
    ["normalization", "acid"],
  ];

  for (const [from, to] of edges) {
    await prisma.conceptEdge.upsert({
      where: {
        fromNodeId_toNodeId: {
          fromNodeId: createdNodes[from],
          toNodeId: createdNodes[to],
        },
      },
      update: {},
      create: {
        subjectId: dbms.id,
        fromNodeId: createdNodes[from],
        toNodeId: createdNodes[to],
      },
    });
  }

  console.log("Seeded DBMS graph successfully.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
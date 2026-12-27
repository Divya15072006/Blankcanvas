import { PrismaClient, NodeStatus } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // --- Subject 1: DBMS ---
  const dbms = await prisma.subject.upsert({
    where: { slug: "dbms" },
    update: {},
    create: {
      slug: "dbms",
      title: "DBMS",
      description: "Core relational database concepts for exams and interviews.",
    },
  });

  const dbmsNodesData = [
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

  const createdDbmsNodes: Record<string, string> = {};

  for (const n of dbmsNodesData) {
    const node = await prisma.conceptNode.upsert({
      where: { subjectId_slug: { subjectId: dbms.id, slug: n.slug } },
      update: {},
      create: { ...n, subjectId: dbms.id },
    });
    createdDbmsNodes[n.slug] = node.id;
  }

  const dbmsEdges = [
    ["relational-schema", "keys"],
    ["relational-schema", "normalization"],
    ["keys", "acid"],
    ["normalization", "acid"],
  ];

  for (const [from, to] of dbmsEdges) {
    await prisma.conceptEdge.upsert({
      where: {
        fromNodeId_toNodeId: {
          fromNodeId: createdDbmsNodes[from],
          toNodeId: createdDbmsNodes[to],
        },
      },
      update: {},
      create: {
        subjectId: dbms.id,
        fromNodeId: createdDbmsNodes[from],
        toNodeId: createdDbmsNodes[to],
      },
    });
  }

  console.log("Seeded DBMS graph successfully.");

  // --- Subject 2: Operating Systems ---
  const os = await prisma.subject.upsert({
    where: { slug: "operating-systems" },
    update: {},
    create: {
      slug: "operating-systems",
      title: "Operating Systems",
      description: "Core concepts of processes, scheduling, deadlocks, and virtual memory.",
    },
  });

  const osNodesData = [
    {
      slug: "processes-threads",
      title: "Processes & Threads",
      shortPrompt: "Explain the difference between a process and a thread in plain English.",
      hint: "Think of a process as a house with its own locked walls (memory), and threads as roommates sharing that same house.",
      keyTerms: ["process", "thread", "memory", "shared", "execution", "context switch"],
      x: 120,
      y: 200,
      status: NodeStatus.UNLOCKED,
      xpReward: 50,
      orderIndex: 1,
    },
    {
      slug: "cpu-scheduling",
      title: "CPU Scheduling",
      shortPrompt: "How does the OS decide which process gets to run on the CPU next?",
      hint: "Mention fairness vs. speed—ideas like Round Robin, FCFS, or priority queues.",
      keyTerms: ["scheduler", "time slice", "round robin", "priority", "starvation", "throughput"],
      x: 380,
      y: 120,
      status: NodeStatus.LOCKED,
      xpReward: 75,
      orderIndex: 2,
    },
    {
      slug: "deadlocks",
      title: "Deadlocks",
      shortPrompt: "What is a deadlock, and how do two processes get permanently stuck?",
      hint: "Imagine two people trying to cross a narrow hallway, each waiting for the other to step aside first.",
      keyTerms: ["mutual exclusion", "hold and wait", "no preemption", "circular wait", "resource"],
      x: 380,
      y: 280,
      status: NodeStatus.LOCKED,
      xpReward: 100,
      orderIndex: 3,
    },
    {
      slug: "virtual-memory",
      title: "Virtual Memory",
      shortPrompt: "Why can a computer run programs that require more memory than its physical RAM?",
      hint: "Think of RAM as your desk and the hard drive/SSD as a filing cabinet you swap pages in and out of.",
      keyTerms: ["paging", "RAM", "disk", "page fault", "address space", "swap"],
      x: 640,
      y: 200,
      status: NodeStatus.LOCKED,
      xpReward: 120,
      orderIndex: 4,
    },
  ];

  const createdOsNodes: Record<string, string> = {};

  for (const n of osNodesData) {
    const node = await prisma.conceptNode.upsert({
      where: { subjectId_slug: { subjectId: os.id, slug: n.slug } },
      update: {},
      create: { ...n, subjectId: os.id },
    });
    createdOsNodes[n.slug] = node.id;
  }

  const osEdges = [
    ["processes-threads", "cpu-scheduling"],
    ["processes-threads", "deadlocks"],
    ["cpu-scheduling", "virtual-memory"],
    ["deadlocks", "virtual-memory"],
  ];

  for (const [from, to] of osEdges) {
    await prisma.conceptEdge.upsert({
      where: {
        fromNodeId_toNodeId: {
          fromNodeId: createdOsNodes[from],
          toNodeId: createdOsNodes[to],
        },
      },
      update: {},
      create: {
        subjectId: os.id,
        fromNodeId: createdOsNodes[from],
        toNodeId: createdOsNodes[to],
      },
    });
  }

  console.log("Seeded Operating Systems graph successfully.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
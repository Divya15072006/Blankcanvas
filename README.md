# BlankCanvas

An interactive concept-map learning platform that turns syllabi into visual study graphs, evaluates plain-English explanations, and tracks mastery across subjects.

**Live Demo:** [https://blankcanvas-flax.vercel.app/](https://blankcanvas-flax.vercel.app/)  
**GitHub:** [https://github.com/Divya15072006/Blankcanvas](https://github.com/Divya15072006/Blankcanvas)

## Overview
Passive reading makes it easy to feel like you understand a topic until someone asks you to explain it out loud. BlankCanvas flips that process into an active prerequisite graph where advanced concepts stay locked until you explain the foundational ones in your own plain English.

## Key Features
* **Interactive Concept Graphs:** Visual prerequisite trees with `LOCKED`, `UNLOCKED`, and `MASTERED` states, XP rewards, and clean layout spacing.
* **Starter Templates & Per-User Isolation:** Built-in Operating Systems and DBMS graphs are automatically cloned into every new account on signup, keeping each user's progress isolated from shared templates.
* **Custom Syllabus Uploads:** Upload PDFs, images, or text files to generate structured concept graphs with prompts, hints, and expected key terms.
* **Plain-English Explanation Grading:** Submit written or spoken explanations to receive structured feedback, matched and missing key term highlights, and automatic child-node unlocking when you pass (70+).
* **LinkLab Bridge Challenges:** Connect concepts across different subjects, get scored on your explanation, and review saved bridge history.
* **Built-In Study Tools:** Includes Quick Viva (single subject or all subjects), 3D Flashcards, Cloze Quizzes, Printable Cheat Sheets, and SVG graph export.
* **Share & Clone Graphs:** Publish any graph with a public share link so others can preview it and clone it into their own account.
* **Guest Preview Mode:** Logged-out visitors can explore the seeded DBMS and OS starter graphs before creating an account.

## Tech Stack
* **Framework:** Next.js (App Router), React, TypeScript
* **Database & ORM:** PostgreSQL, Prisma
* **Authentication & Validation:** bcryptjs, Zod, JWT sessions
* **AI Evaluation:** Google Gemini API (with model fallback chain)
* **Deployment:** Vercel

## Architecture & Performance
* **Separated Progress Model:** Node definitions (`conceptNode`) are stored separately from per-user mastery (`userNodeProgress`) and submission history (`explanationAttempt`), ensuring progress updates cleanly per account without mutating global templates.
* **Parallelized Reads:** `GET /api/subjects` executes subject, progress, and attempt queries concurrently with `Promise.all` to avoid sequential remote PostgreSQL round-trips on page load.
* **Batched Registration Cloning:** `POST /api/auth/register` pre-generates node IDs using `crypto.randomUUID()` and batch-inserts cloned nodes and edges via `createMany` inside a Prisma transaction with explicit timeouts (`maxWait` / `timeout`).

## Local Setup

### 1. Clone the repository
```bash
git clone [https://github.com/Divya15072006/Blankcanvas.git](https://github.com/Divya15072006/Blankcanvas.git)
cd Blankcanvas
```

2. Install dependencies
Bash
```npm install```

3. Configure environment variables
Create a .env file in the root directory and add:

Code snippet
```
DATABASE_URL="your_postgresql_connection_string"
GEMINI_API_KEY="your_gemini_api_key"
JWT_SECRET="your_session_secret"     
```

4. Generate Prisma client and push schema
Bash
```
npx prisma generate
npx prisma db push
```



5. Run the development server
Bash
```
npm run dev
Open http://localhost:3000 in your browser.
```

Deployment
BlankCanvas is deployed on Vercel with DATABASE_URL, GEMINI_API_KEY, and JWT_SECRET configured in Project Settings.

For a production build locally:

Bash
```
npx prisma generate && npm run build
```

License
This project is built for educational and portfolio purposes.


Paste it into `README.md`, save, and run:
```bash
git add README.md && git commit -m "docs: add complete README" ; git push origin master

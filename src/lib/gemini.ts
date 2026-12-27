import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

export interface GradeInput {
  title: string;
  prompt: string;
  keyTerms: string[];
  explanation: string;
}

export interface GradeResult {
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
}

function localKeyTermGrade({ keyTerms, explanation }: GradeInput): GradeResult {
  const lower = explanation.toLowerCase();
  const matchedTerms = keyTerms.filter((t) => lower.includes(t.toLowerCase()));
  const missingTerms = keyTerms.filter((t) => !lower.includes(t.toLowerCase()));
  const ratio = keyTerms.length ? matchedTerms.length / keyTerms.length : 0;
  const score = Math.min(100, Math.round(45 + ratio * 55));
  const passed = score >= 70;

  return {
    score,
    passed,
    feedback: passed
      ? `Nice explanation! You covered ${matchedTerms.length} of${keyTerms.length} core concepts clearly. (Graded with local fallback)`
      : `Good start. Try weaving in the missing key terms below to strengthen your explanation. (Graded with local fallback)`,
    matchedTerms,
    missingTerms,
    misconception: null,
  };
}

export async function gradeExplanation(input: GradeInput): Promise<GradeResult> {
  const { title, prompt: conceptPrompt, keyTerms, explanation } = input;

  const prompt = `You are a supportive CS tutor grading a student's plain-English (Feynman-style) explanation.

Concept: "${title}"
Prompt given to student: "${conceptPrompt}"
Expected key terms: ${keyTerms.join(", ")}
Student's explanation: "${explanation}"

Evaluate accuracy, clarity, and coverage of the key terms. Return valid JSON with:
- "score": integer 0 to 100
- "passed": boolean (true if score >= 70)
- "feedback": 2-3 crisp, encouraging sentences
- "matchedTerms": array of key terms the student clearly covered
- "missingTerms": array of key terms the student missed
- "misconception": string describing any factual mistake, or null if none`;

  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });

      const parsed = JSON.parse(response.text ?? "{}");
      const score = typeof parsed.score === "number" ? parsed.score : 0;

      return {
        score,
        passed: typeof parsed.passed === "boolean" ? parsed.passed : score >= 70,
        feedback: parsed.feedback || "Explanation graded.",
        matchedTerms: Array.isArray(parsed.matchedTerms) ? parsed.matchedTerms : [],
        missingTerms: Array.isArray(parsed.missingTerms) ? parsed.missingTerms : [],
        misconception: parsed.misconception ?? null,
      };
    } catch (err) {
      console.warn(`Gemini model ${model} unavailable, trying next...`, err);
    }
  }

  console.warn("All Gemini models unavailable, using local key-term grader.");
  return localKeyTermGrade(input);
}
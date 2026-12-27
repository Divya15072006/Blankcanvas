import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

export interface GradeResult {
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
}

export async function gradeExplanation(input: {
  title: string;
  prompt: string;
  keyTerms: string[];
  explanation: string;
}): Promise<GradeResult> {
  const prompt = `You are a friendly, sharp computer science tutor grading a student using the Feynman Technique.
Concept: "${input.title}"
Question: "${input.prompt}"
Expected key terms: ${input.keyTerms.join(", ")}

Student's plain-English explanation:
"""${input.explanation}"""

Grade their understanding strictly and return valid JSON with:
- "score": integer 0 to 100
- "passed": boolean (true if score >= 70)
- "feedback": 2-3 encouraging, specific sentences
- "matchedTerms": array of expected concepts they clearly explained
- "missingTerms": array of expected concepts they left out
- "misconception": string describing any factual mistake, or null if none`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: { responseMimeType: "application/json" },
  });

  const text = response.text ?? "{}";
  return JSON.parse(text) as GradeResult;
}
"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Lock,
  Sparkles,
  Lightbulb,
  BookOpen,
  RotateCcw,
  Send,
  AlertCircle,
  Link2,
  Mic,
  MicOff,
  LogOut,
  User as UserIcon,
  X,
  History,
  Trash2,
  Plus,
  FileText,
  Printer,
  Flame,
  TrendingUp,
  Share2,
  Check,
  Shuffle,
  Zap,
  Layers,
  ChevronLeft,
  ChevronRight,
  Download,
  ArrowRight,
  Puzzle,
  Target,
  Eye,
  EyeOff,
  Upload,
  Pencil,
} from "lucide-react";

interface User {
  id: string;
  name: string;
  email: string;
}

interface Attempt {
  id: string;
  explanation: string;
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
  misconception: string | null;
  createdAt: string;
}

interface ConceptNode {
  id: string;
  slug: string;
  title: string;
  shortPrompt: string;
  hint: string;
  keyTerms: string[];
  x: number;
  y: number;
  status: "LOCKED" | "UNLOCKED" | "MASTERED";
  bestScore: number;
  xpReward: number;
  attempts: Attempt[];
}

interface ConceptEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
}

interface Subject {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  ownerId?: string | null;
  isPublic?: boolean;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

interface SavedBridge {
  id: string;
  fromTitle: string;
  fromSubject: string;
  toTitle: string;
  toSubject: string;
  userBridge: string;
  score: number;
  feedback: string;
  createdAt: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: {
        resultIndex: number;
        results: {
          length: number;
          [index: number]: {
            isFinal: boolean;
            0: { transcript: string };
          };
        };
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VivaFeedback {
  score: number;
  passed: boolean;
  feedback: string;
  matchedTerms: string[];
  missingTerms: string[];
}

interface ClozePart {
  type: "text" | "blank";
  value: string;
  index?: number;
}

interface SyllabusFilePayload {
  name: string;
  mimeType: string;
  data: string;
}

const GENERATE_STEPS = [
  "Reading your syllabus...",
  "Designing concept path...",
  "Writing plain-English prompts...",
  "Finalizing your graph...",
];

const GRADE_STEPS = [
 "Evaluating your answer...",
  "Reviewing your explanation...",
  "Preparing feedback...",
];

async function compressImageFile(
  file: File,
  maxWidth = 1600,
  quality = 0.8
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode image"));
    el.src = dataUrl;
  });

  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, width, height);

  // Returns pure base64 without the data:image/jpeg;base64, prefix
  return canvas.toDataURL("image/jpeg", quality).split(",")[1];
}

function toDayKey(dateInput: string | Date): string {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function computeStreak(dayKeys: Set<string>): number {
  if (dayKeys.size === 0) return 0;
  let streak = 0;
  const cursor = new Date();
  if (!dayKeys.has(toDayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dayKeys.has(toDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function buildClozeParts(text: string, terms: string[]): {
  parts: ClozePart[];
  answers: string[];
} {
  const cleanTerms = Array.from(
    new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).sort((a, b) => b.length - a.length);

  if (!text || cleanTerms.length === 0) {
    return { parts: [{ type: "text", value: text }], answers: [] };
  }

  const escaped = cleanTerms.map((t) =>
    t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");

  const parts: ClozePart[] = [];
  const answers: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    const idx = answers.length;
    answers.push(match[0]);
    parts.push({ type: "blank", value: match[0], index: idx });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ type: "text", value: text.slice(lastIndex) });
  }

  return { parts, answers };
}

export default function BlankCanvasPage() {
  const [user, setUser] = useState<User | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"explain" | "linklab">("explain");

  // SVG ref for Export Graph as SVG
  const graphSvgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Needs Work filter state
  const [showNeedsWork, setShowNeedsWork] = useState(false);

  // Inline rename subject state
  const [isRenamingSubject, setIsRenamingSubject] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  // Auth modal state
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Custom Graph Generator modal state
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [genTitle, setGenTitle] = useState("");
  const [genSyllabus, setGenSyllabus] = useState("");
  const [genFiles, setGenFiles] = useState<SyllabusFilePayload[]>([]);
  const [genNodeCount, setGenNodeCount] = useState<4 | 6 | 8>(4);
  const [generating, setGenerating] = useState(false);
  const [genStepIndex, setGenStepIndex] = useState(0);
  const [genError, setGenError] = useState<string | null>(null);

  // Add Node modal state
  const [showAddNodeModal, setShowAddNodeModal] = useState(false);
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [newNodePrompt, setNewNodePrompt] = useState("");
  const [newNodeHint, setNewNodeHint] = useState("");
  const [newNodePrereq, setNewNodePrereq] = useState("");
  const [newNodeXp, setNewNodeXp] = useState(75);
  const [addingNode, setAddingNode] = useState(false);
  const [addNodeError, setAddNodeError] = useState<string | null>(null);

  // Cheat Sheet modal state
  const [showCheatSheetModal, setShowCheatSheetModal] = useState(false);

  // Cloze Quiz modal state
  const [showClozeModal, setShowClozeModal] = useState(false);
  const [clozeNodeId, setClozeNodeId] = useState<string>("");
  const [clozeInputs, setClozeInputs] = useState<Record<number, string>>({});
  const [clozeChecked, setClozeChecked] = useState(false);

  // Interactive 3D Flip Flashcards modal state
  const [showFlashcardsModal, setShowFlashcardsModal] = useState(false);
  const [flashcardOrder, setFlashcardOrder] = useState<string[]>([]);
  const [flashcardFilter, setFlashcardFilter] = useState<
    "all" | "review" | "mastered"
  >("all");
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardRevealTerms, setFlashcardRevealTerms] = useState(false);
  const [flashcardMarks, setFlashcardMarks] = useState<
    Record<string, "got-it" | "review">
  >({});

  // Quick Viva modal state
  const [showVivaModal, setShowVivaModal] = useState(false);
  const [vivaScope, setVivaScope] = useState<string>("all");
  const [vivaNodeId, setVivaNodeId] = useState<string>("");
  const [vivaAnswer, setVivaAnswer] = useState("");
  const [vivaShowHint, setVivaShowHint] = useState(false);
  const [vivaGrading, setVivaGrading] = useState(false);
  const [vivaError, setVivaError] = useState<string | null>(null);
  const [vivaFeedback, setVivaFeedback] = useState<VivaFeedback | null>(null);
  const [vivaStats, setVivaStats] = useState({ passed: 0, total: 0 });

  // Explain tab state
  const [explanation, setExplanation] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [grading, setGrading] = useState(false);
  const [gradeStepIndex, setGradeStepIndex] = useState(0);
  const [resetting, setResetting] = useState(false);
  const [deletingSubject, setDeletingSubject] = useState(false);
  const [sharingSubject, setSharingSubject] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [shareCloneId, setShareCloneId] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestFeedback, setLatestFeedback] = useState<{
    score: number;
    passed: boolean;
    feedback: string;
    matchedTerms: string[];
    missingTerms: string[];
    misconception: string | null;
    unlockedCount: number;
  } | null>(null);

  // Voice-to-text state
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // LinkLab tab state
  const [fromNodeId, setFromNodeId] = useState<string>("");
  const [toNodeId, setToNodeId] = useState<string>("");
  const [userBridge, setUserBridge] = useState("");
  const [bridging, setBridging] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [bridgeFeedback, setBridgeFeedback] = useState<{
    score: number;
    feedback: string;
    fromTitle: string;
    toTitle: string;
  } | null>(null);
  const [savedBridges, setSavedBridges] = useState<SavedBridge[]>([]);

  // Study Streak & Daily XP Goal (computed client-side in useEffect)
  const [studyStreak, setStudyStreak] = useState(0);
  const [dailyXP, setDailyXP] = useState(0);
  const dailyGoal = 150;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shared = params.get("share");
    if (shared) setShareCloneId(shared);
  }, []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  // Rotate staged status messages while generating a graph
  useEffect(() => {
    if (!generating) {
      setGenStepIndex(0);
      return;
    }
    const interval = setInterval(() => {
      setGenStepIndex((prev) => (prev + 1) % GENERATE_STEPS.length);
    }, 3500);
    return () => clearInterval(interval);
  }, [generating]);

  // Rotate staged status messages while grading an explanation
  useEffect(() => {
    if (!grading) {
      setGradeStepIndex(0);
      return;
    }
    const interval = setInterval(() => {
      setGradeStepIndex((prev) => (prev + 1) % GRADE_STEPS.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [grading]);

  useEffect(() => {
    if (!user) {
      setStudyStreak(0);
      setDailyXP(0);
      return;
    }

    const activityDayKeys = new Set<string>();
    const todayKey = toDayKey(new Date());
    let dailyActivityCount = 0;

    subjects.forEach((subject) => {
      subject.nodes.forEach((node) => {
        node.attempts?.forEach((attempt) => {
          const key = toDayKey(attempt.createdAt);
          activityDayKeys.add(key);
          if (key === todayKey) dailyActivityCount += 1;
        });
      });
    });

    savedBridges.forEach((bridge) => {
      const key = toDayKey(bridge.createdAt);
      activityDayKeys.add(key);
      if (key === todayKey) dailyActivityCount += 1;
    });

    setStudyStreak(computeStreak(activityDayKeys));
    setDailyXP(Math.min(dailyGoal, dailyActivityCount * 25));
  }, [user, subjects, savedBridges]);

  function toggleListening() {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };

    const SpeechRecognition = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError(
        "Voice input isn't supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let finalTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + " ";
        }
      }
      if (finalTranscript) {
        setExplanation((prev) =>
          prev
            ? `${prev.trimEnd()} ${finalTranscript.trimStart()}`
            : finalTranscript.trimStart()
        );
      }
    };

    recognition.onerror = () => {
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    setError(null);
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }

  async function handleSyllabusFileChange(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (selectedFiles.length === 0) return;
    setGenError(null);

    const maxPdfBytes = 10 * 1024 * 1024; // 10 MB per PDF
    const maxFiles = 5;

    const newAttachments: SyllabusFilePayload[] = [];
    let appendedText = "";

    try {
      for (const file of selectedFiles) {
        const lowerName = file.name.toLowerCase();
        const isPdf =
          file.type === "application/pdf" || lowerName.endsWith(".pdf");
        const isImage =
          file.type.startsWith("image/") ||
          lowerName.endsWith(".png") ||
          lowerName.endsWith(".jpg") ||
          lowerName.endsWith(".jpeg") ||
          lowerName.endsWith(".webp");
        const isText =
          file.type.startsWith("text/") ||
          lowerName.endsWith(".txt") ||
          lowerName.endsWith(".md");

        if (!isPdf && !isImage && !isText) {
          setGenError(
            `"${file.name}" is unsupported. Use .pdf, images (.png, .jpg, .webp), .txt, or .md.`
          );
          continue;
        }

        if (isPdf && file.size > maxPdfBytes) {
          setGenError(
            `"${file.name}" is larger than 10 MB. Compress the PDF or paste the key topics instead.`
          );
          continue;
        }

        if (isText) {
          const text = await file.text();
          appendedText += (appendedText ? "\n\n" : "") + text;
        } else if (isImage) {
          // Compress client-side so even large phone photos stay tiny for Vercel
          const base64 = await compressImageFile(file, 1600, 0.8);
          newAttachments.push({
            name: file.name,
            mimeType: "image/jpeg",
            data: base64,
          });
        } else {
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = "";
          const chunkSize = 8192;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          const base64 = btoa(binary);
          newAttachments.push({
            name: file.name,
            mimeType: "application/pdf",
            data: base64,
          });
        }
      }

      if (appendedText) {
        setGenSyllabus((prev) =>
          (prev ? `${prev}\n\n${appendedText}` : appendedText).slice(0, 6000)
        );
      }

      if (newAttachments.length > 0) {
        setGenFiles((prev) => {
          const combined = [...prev];
          for (const item of newAttachments) {
            if (
              combined.length < maxFiles &&
              !combined.some(
                (existing) =>
                  existing.name === item.name && existing.data === item.data
              )
            ) {
              combined.push(item);
            }
          }
          if (prev.length + newAttachments.length > maxFiles) {
            setGenError(`You can attach up to ${maxFiles} files at once.`);
          }
          return combined;
        });
      }
    } catch {
      setGenError("Could not read one or more selected files.");
    } finally {
      e.target.value = "";
    }
  }

  async function fetchBridges() {
    try {
      const res = await fetch("/api/bridge");
      const data = await res.json();
      if (res.ok && Array.isArray(data.bridges)) {
        setSavedBridges(data.bridges);
      }
    } catch {
      // Keep existing state silently
    }
  }

  async function fetchSubjects(focusSubjectId?: string) {
    try {
      setLoading(true);
      const res = await fetch("/api/subjects");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load subjects");

      setUser(data.user ?? null);
      const loadedSubjects: Subject[] = data.subjects || [];
      setSubjects(loadedSubjects);

      if (focusSubjectId) {
        const target = loadedSubjects.find((s) => s.id === focusSubjectId);
        if (target) {
          setSelectedSubjectId(target.id);
          if (target.nodes?.length) {
            setSelectedNodeId(target.nodes[0].id);
          }
          return;
        }
      }

      if (
        loadedSubjects.length &&
        (!selectedSubjectId ||
          !loadedSubjects.some((s) => s.id === selectedSubjectId))
      ) {
        const firstSubject = loadedSubjects[0];
        setSelectedSubjectId(firstSubject.id);
        if (firstSubject.nodes?.length) {
          setSelectedNodeId(firstSubject.nodes[0].id);
          setFromNodeId(firstSubject.nodes[0].id);
          if (firstSubject.nodes.length > 1) {
            setToNodeId(firstSubject.nodes[1].id);
          }
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchSubjects();
    fetchBridges();
  }, []);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId);
  const currentNode = currentSubject?.nodes.find(
    (n) => n.id === selectedNodeId
  );

  const isOwnerOfCurrent = Boolean(
    user && currentSubject && currentSubject.ownerId === user.id
  );

  // All nodes across all subjects
  const allNodes = subjects.flatMap((subject) =>
    subject.nodes.map((node) => ({
      ...node,
      subjectId: subject.id,
      subjectTitle: subject.title,
    }))
  );

  // Needs Work / Review nodes (unlocked not yet passed, or mastered < 90)
  const needsWorkNodes = allNodes.filter(
    (n) =>
      n.status === "UNLOCKED" ||
      (n.status === "MASTERED" && n.bestScore < 90)
  );

  // Next unmastered (unlocked) node in current subject
  const nextUnmasteredNode =
    currentSubject?.nodes.find(
      (n) => n.status === "UNLOCKED" && n.id !== selectedNodeId
    ) ?? null;

  async function handleSaveRename() {
    if (!currentSubject || !isOwnerOfCurrent) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === currentSubject.title) {
      setIsRenamingSubject(false);
      return;
    }

    setSavingRename(true);
    setError(null);
    try {
      const res = await fetch(`/api/subjects/${currentSubject.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not rename subject.");
        return;
      }

      setSubjects((prev) =>
        prev.map((s) =>
          s.id === currentSubject.id ? { ...s, title: data.subject.title } : s
        )
      );
      setIsRenamingSubject(false);
    } catch {
      setError("Network error while renaming subject.");
    } finally {
      setSavingRename(false);
    }
  }

  function handleJumpToNode(subjectId: string, nodeId: string) {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }
    setSelectedSubjectId(subjectId);
    setSelectedNodeId(nodeId);
    setActiveTab("explain");
    setLatestFeedback(null);
    setExplanation("");
    setShowHint(false);
    setError(null);
    setIsRenamingSubject(false);
  }

  // Export current graph as SVG file
  function handleExportGraphSvg() {
    if (!graphSvgRef.current || !currentSubject) return;
    const serializer = new XMLSerializer();
    let source = serializer.serializeToString(graphSvgRef.current);
    if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
      source = source.replace(
        "<svg",
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${currentSubject.slug || "blankcanvas-graph"}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Cloze Quiz helpers
  const clozeEligibleNodes =
    currentSubject?.nodes.filter((n) => {
      const bestAttempt = n.attempts?.length
        ? [...n.attempts].sort((a, b) => b.score - a.score)[0]
        : null;
      const sourceText = bestAttempt?.explanation || n.hint || "";
      return buildClozeParts(sourceText, n.keyTerms || []).answers.length > 0;
    }) ?? [];

  function openClozeQuiz(nodeId?: string) {
    const targetId =
      nodeId && clozeEligibleNodes.some((n) => n.id === nodeId)
        ? nodeId
        : clozeEligibleNodes[0]?.id ?? "";
    setClozeNodeId(targetId);
    setClozeInputs({});
    setClozeChecked(false);
    setShowClozeModal(true);
  }

  const activeClozeNode = clozeEligibleNodes.find((n) => n.id === clozeNodeId);
  const activeClozeBestAttempt = activeClozeNode?.attempts?.length
    ? [...activeClozeNode.attempts].sort((a, b) => b.score - a.score)[0]
    : null;
  const activeClozeSource =
    activeClozeBestAttempt?.explanation || activeClozeNode?.hint || "";
  const activeClozeData = activeClozeNode
    ? buildClozeParts(activeClozeSource, activeClozeNode.keyTerms || [])
    : { parts: [], answers: [] };
  const clozeCorrectCount = activeClozeData.answers.reduce((acc, ans, idx) => {
    const userVal = (clozeInputs[idx] || "").trim().toLowerCase();
    return acc + (userVal === ans.trim().toLowerCase() ? 1 : 0);
  }, 0);

  // Flashcards helpers (3D flip, filters, progress bar, retry missed, shortcuts 1/2)
  function openFlashcards() {
    if (!currentSubject || currentSubject.nodes.length === 0) return;
    setFlashcardOrder(currentSubject.nodes.map((n) => n.id));
    setFlashcardFilter("all");
    setFlashcardIndex(0);
    setFlashcardFlipped(false);
    setFlashcardRevealTerms(false);
    setFlashcardMarks({});
    setShowFlashcardsModal(true);
  }

  function shuffleFlashcards() {
    const ids = [...flashcardOrder];
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setFlashcardOrder(ids);
    setFlashcardIndex(0);
    setFlashcardFlipped(false);
    setFlashcardRevealTerms(false);
  }

  const flashcardGotItCount = Object.values(flashcardMarks).filter(
    (m) => m === "got-it"
  ).length;
  const flashcardReviewCount = Object.values(flashcardMarks).filter(
    (m) => m === "review"
  ).length;
  const flashcardMarkedCount = flashcardGotItCount + flashcardReviewCount;
  const flashcardTotalCount = currentSubject?.nodes.length ?? 0;
  const flashcardProgressPct =
    flashcardTotalCount > 0
      ? Math.round((flashcardMarkedCount / flashcardTotalCount) * 100)
      : 0;

  const filteredFlashcardIds = flashcardOrder.filter((id) => {
    const node = currentSubject?.nodes.find((n) => n.id === id);
    if (!node) return false;
    if (flashcardFilter === "review") return flashcardMarks[id] === "review";
    if (flashcardFilter === "mastered") return node.status === "MASTERED";
    return true;
  });

  const safeFlashcardIndex =
    filteredFlashcardIds.length > 0
      ? Math.min(flashcardIndex, filteredFlashcardIds.length - 1)
      : 0;
  const currentFlashcardId = filteredFlashcardIds[safeFlashcardIndex];
  const currentFlashcard = currentSubject?.nodes.find(
    (n) => n.id === currentFlashcardId
  );
  const currentFlashcardBestAttempt = currentFlashcard?.attempts?.length
    ? [...currentFlashcard.attempts].sort((a, b) => b.score - a.score)[0]
    : null;

  function markCurrentFlashcard(mark: "got-it" | "review") {
    if (!currentFlashcard) return;
    setFlashcardMarks((prev) => ({ ...prev, [currentFlashcard.id]: mark }));
    setFlashcardFlipped(false);
    setFlashcardRevealTerms(false);
    setFlashcardIndex((prev) =>
      filteredFlashcardIds.length > 0
        ? (prev + 1) % filteredFlashcardIds.length
        : 0
    );
  }

  // Keyboard shortcuts for Flashcards modal (Space, ArrowLeft/Right, 1, 2, Esc)
  useEffect(() => {
    if (!showFlashcardsModal) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Space") {
        e.preventDefault();
        setFlashcardFlipped((prev) => !prev);
      } else if (e.key === "ArrowRight") {
        setFlashcardFlipped(false);
        setFlashcardRevealTerms(false);
        setFlashcardIndex((prev) =>
          filteredFlashcardIds.length > 0
            ? (prev + 1) % filteredFlashcardIds.length
            : 0
        );
      } else if (e.key === "ArrowLeft") {
        setFlashcardFlipped(false);
        setFlashcardRevealTerms(false);
        setFlashcardIndex((prev) =>
          filteredFlashcardIds.length > 0
            ? (prev - 1 + filteredFlashcardIds.length) %
              filteredFlashcardIds.length
            : 0
        );
      } else if (e.key === "1") {
        markCurrentFlashcard("review");
      } else if (e.key === "2") {
        markCurrentFlashcard("got-it");
      } else if (e.key === "Escape") {
        setShowFlashcardsModal(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  function getVivaPool(scope: string) {
    const base =
      scope === "all"
        ? allNodes
        : allNodes.filter((n) => n.subjectId === scope);
    const active = base.filter((n) => n.status !== "LOCKED");
    return active.length > 0 ? active : base;
  }

  function pickRandomVivaNode(scope: string, excludeId?: string) {
    const pool = getVivaPool(scope);
    if (pool.length === 0) return null;
    if (pool.length === 1) return pool[0];
    const filtered = excludeId ? pool.filter((n) => n.id !== excludeId) : pool;
    const list = filtered.length > 0 ? filtered : pool;
    return list[Math.floor(Math.random() * list.length)];
  }

  function openQuickViva() {
    const initialScope = "all";
    const picked = pickRandomVivaNode(initialScope);
    setVivaScope(initialScope);
    setVivaNodeId(picked?.id ?? "");
    setVivaAnswer("");
    setVivaShowHint(false);
    setVivaFeedback(null);
    setVivaError(null);
    setVivaStats({ passed: 0, total: 0 });
    setShowVivaModal(true);
  }

  function handleNextVivaQuestion(scopeOverride?: string) {
    const nextScope = scopeOverride ?? vivaScope;
    const picked = pickRandomVivaNode(nextScope, vivaNodeId);
    setVivaNodeId(picked?.id ?? "");
    setVivaAnswer("");
    setVivaShowHint(false);
    setVivaFeedback(null);
    setVivaError(null);
  }

  async function handleVivaGrade() {
    if (!user) {
      setShowVivaModal(false);
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }

    const vivaNode = allNodes.find((n) => n.id === vivaNodeId);
    if (!vivaNode || vivaAnswer.trim().length < 10) {
      setVivaError("Write at least a short sentence explaining the concept.");
      return;
    }

    try {
      setVivaError(null);
      setVivaGrading(true);
      const res = await fetch("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId: vivaNode.id,
          explanation: vivaAnswer.trim(),
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setShowVivaModal(false);
        setAuthMode("login");
        setShowPassword(false);
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Grading failed");

      const result = data.result;
      setVivaFeedback({
        score: result.score ?? 0,
        passed: Boolean(result.passed),
        feedback: result.feedback ?? "Good try!",
        matchedTerms: result.matchedTerms ?? [],
        missingTerms: result.missingTerms ?? [],
      });
      setVivaStats((prev) => ({
        passed: prev.passed + (result.passed ? 1 : 0),
        total: prev.total + 1,
      }));
      await fetchSubjects();
    } catch (err: unknown) {
      setVivaError(err instanceof Error ? err.message : "Grading failed");
    } finally {
      setVivaGrading(false);
    }
  }

  const currentVivaNode = allNodes.find((n) => n.id === vivaNodeId);

  async function handleGenerateGraph(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      setShowGenerateModal(false);
      setAuthMode("login");
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }

    setGenError(null);
    setGenerating(true);

    try {
      const res = await fetch("/api/subjects/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: genTitle.trim(),
          syllabus: genSyllabus.trim() || undefined,
          syllabusFiles: genFiles.length > 0 ? genFiles : undefined,
          nodeCount: genNodeCount,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setShowGenerateModal(false);
        setAuthMode("login");
        setShowPassword(false);
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to generate graph");

      setGenTitle("");
      setGenSyllabus("");
      setGenFiles([]);
      setGenNodeCount(4);
      setShowGenerateModal(false);
      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      setActiveTab("explain");

      await fetchSubjects(data.subjectId);
    } catch (err: unknown) {
      setGenError(
        err instanceof Error ? err.message : "Failed to generate graph"
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleAddNode(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !currentSubject) return;

    setAddNodeError(null);
    setAddingNode(true);

    try {
      const res = await fetch(`/api/subjects/${currentSubject.id}/nodes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newNodeTitle.trim(),
          shortPrompt: newNodePrompt.trim() || undefined,
          hint: newNodeHint.trim() || undefined,
          prerequisiteNodeId: newNodePrereq || undefined,
          xpReward: newNodeXp,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add node");

      setNewNodeTitle("");
      setNewNodePrompt("");
      setNewNodeHint("");
      setNewNodePrereq("");
      setNewNodeXp(75);
      setShowAddNodeModal(false);
      await fetchSubjects(currentSubject.id);
      if (data.node?.id) {
        setSelectedNodeId(data.node.id);
      }
    } catch (err: unknown) {
      setAddNodeError(
        err instanceof Error ? err.message : "Failed to add node"
      );
    } finally {
      setAddingNode(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authMode === "login"
          ? { email: authEmail.trim(), password: authPassword }
          : {
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");

      setUser(data.user);
      setShowAuthModal(false);
      setAuthName("");
      setAuthEmail("");
      setAuthPassword("");
      setShowPassword(false);
      setLatestFeedback(null);
      setBridgeFeedback(null);
      setError(null);
      setBridgeError(null);

      await fetchSubjects();
      await fetchBridges();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed"
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      setLatestFeedback(null);
      setBridgeFeedback(null);
      setSavedBridges([]);
      setExplanation("");
      setUserBridge("");
      setShowHint(false);
      setError(null);
      setBridgeError(null);
      setIsRenamingSubject(false);
      await fetchSubjects();
    } catch {
      setError("Failed to sign out.");
    }
  }

  const masteredCount =
    currentSubject?.nodes.filter((n) => n.status === "MASTERED").length ?? 0;
  const totalNodes = currentSubject?.nodes.length ?? 0;

  const overallMastered = allNodes.filter(
    (n) => n.status === "MASTERED"
  ).length;
  const overallTotalNodes = allNodes.length;
  const overallXP = allNodes
    .filter((n) => n.status === "MASTERED")
    .reduce((sum, n) => sum + n.xpReward, 0);
  const overallPercent =
    overallTotalNodes > 0
      ? Math.round((overallMastered / overallTotalNodes) * 100)
      : 0;

  // Mastered nodes for Cheat Sheet export
  const masteredNodesForSheet =
    currentSubject?.nodes.filter((n) => n.status === "MASTERED") ?? [];

  async function handleToggleShareAndCopy() {
    if (!user || !currentSubject || !isOwnerOfCurrent) return;
    try {
      setSharingSubject(true);
      setError(null);

      if (!currentSubject.isPublic) {
        const res = await fetch(`/api/subjects/${currentSubject.id}/share`, {
          method: "PATCH",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to share graph");
      }

      const shareUrl = `${window.location.origin}/?share=${currentSubject.id}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 2500);
      await fetchSubjects(currentSubject.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to share graph");
    } finally {
      setSharingSubject(false);
    }
  }

  async function handleCloneSharedGraph() {
    if (!shareCloneId) return;
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }

    try {
      setCloning(true);
      setError(null);
      const res = await fetch(`/api/subjects/${shareCloneId}/clone`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to clone graph");

      setShareCloneId(null);
      window.history.replaceState({}, "", "/");
      await fetchSubjects(data.subjectId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to clone graph");
    } finally {
      setCloning(false);
    }
  }

  async function handleResetProgress() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }
    if (!currentSubject) return;

    const confirmed = window.confirm(
      `Reset all your progress and attempts for ${currentSubject.title}?`
    );
    if (!confirmed) return;

    try {
      setResetting(true);
      setError(null);
      const res = await fetch("/api/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: currentSubject.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reset progress");

      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      await fetchSubjects();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reset progress");
    } finally {
      setResetting(false);
    }
  }

  async function handleDeleteSubject() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }
    if (!currentSubject || !isOwnerOfCurrent) return;

    const confirmed = window.confirm(
      `Permanently delete "${currentSubject.title}" and all its nodes?`
    );
    if (!confirmed) return;

    try {
      setDeletingSubject(true);
      setError(null);

      // Pick the next remaining subject immediately to avoid any empty-state flash
      const deletedId = currentSubject.id;
      const fallbackNext = subjects.find((s) => s.id !== deletedId);

      const res = await fetch(`/api/subjects/${deletedId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete graph");

      setLatestFeedback(null);
      setExplanation("");
      setShowHint(false);
      setIsRenamingSubject(false);

      if (fallbackNext) {
        setSelectedSubjectId(fallbackNext.id);
        setSelectedNodeId(fallbackNext.nodes[0]?.id ?? "");
      } else {
        setSelectedSubjectId("");
        setSelectedNodeId("");
      }

      await fetchSubjects(fallbackNext?.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete graph");
    } finally {
      setDeletingSubject(false);
    }
  }

  async function handleGrade() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }

    if (!currentNode || explanation.trim().length < 10) {
      setError("Write at least a short sentence explaining the concept.");
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
    }

    try {
      setError(null);
      setGrading(true);
      const res = await fetch("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId: currentNode.id,
          explanation: explanation.trim(),
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setAuthMode("login");
        setShowPassword(false);
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Grading failed");

      setLatestFeedback({
        ...data.result,
        unlockedCount: data.unlockedNodeIds?.length ?? 0,
      });

      await fetchSubjects();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Grading failed");
    } finally {
      setGrading(false);
    }
  }

  async function handleBridgeSubmit() {
    if (!user) {
      setAuthMode("login");
      setAuthError(null);
      setShowPassword(false);
      setShowAuthModal(true);
      return;
    }

    if (!fromNodeId || !toNodeId) {
      setBridgeError("Select two concepts to connect.");
      return;
    }
    if (fromNodeId === toNodeId) {
      setBridgeError("Pick two different concepts to build a bridge.");
      return;
    }
    if (userBridge.trim().length < 10) {
      setBridgeError(
        "Write at least a short sentence connecting the two concepts."
      );
      return;
    }

    const fromNode = allNodes.find((n) => n.id === fromNodeId);
    const toNode = allNodes.find((n) => n.id === toNodeId);

    try {
      setBridgeError(null);
      setBridging(true);
      const res = await fetch("/api/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromNodeId,
          toNodeId,
          userBridge: userBridge.trim(),
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setAuthMode("login");
        setShowPassword(false);
        setShowAuthModal(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to evaluate bridge");

      setBridgeFeedback({
        score: data.evalResult?.score ?? 0,
        feedback: data.evalResult?.feedback ?? "Nice connection!",
        fromTitle: fromNode?.title ?? "Concept A",
        toTitle: toNode?.title ?? "Concept B",
      });
      setUserBridge("");
      await fetchBridges();
    } catch (err: unknown) {
      setBridgeError(
        err instanceof Error ? err.message : "Bridge evaluation failed"
      );
    } finally {
      setBridging(false);
    }
  }

  if (loading && subjects.length === 0) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-[#0F294A]">
        <div className="flex items-center gap-3 text-sm font-medium">
          <RotateCcw className="w-4 h-4 animate-spin" />
          Loading your BlankCanvas graph...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F294A] flex items-center justify-center shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" className="w-7 h-7">
              <line x1="32" y1="20" x2="17" y2="44" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
              <line x1="32" y1="20" x2="47" y2="44" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
              <circle cx="32" cy="19" r="8" fill="#10b981" />
              <circle cx="17" cy="45" r="7" fill="#ffffff" />
              <circle cx="47" cy="45" r="7" fill="#ffffff" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[#0F294A] leading-tight">
              BlankCanvas
            </h1>
            <p className="text-xs text-slate-500">
              Explain it back in plain English to unlock the next concept
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openQuickViva}
            className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900 transition"
          >
            <Zap className="w-3.5 h-3.5" />
            Quick Viva
          </button>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                setAuthMode("login");
                setAuthError(null);
                setShowPassword(false);
                setShowAuthModal(true);
                return;
              }
              setGenError(null);
              setGenFiles([]);
              setShowGenerateModal(true);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[#0F294A]/25 bg-sky-50 hover:bg-sky-100 px-3 py-1.5 text-xs font-semibold text-[#0F294A] transition"
          >
            <Plus className="w-3.5 h-3.5" />
            New Graph
          </button>

          {user ? (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F294A] bg-sky-50 border border-sky-200 px-3 py-1.5 rounded-full">
                <UserIcon className="w-3.5 h-3.5" />
                {user.name}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 px-2.5 py-1.5 rounded-full border border-slate-200 hover:border-rose-200 hover:bg-rose-50 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthError(null);
                setShowPassword(false);
                setShowAuthModal(true);
              }}
              className="bg-[#0F294A] hover:bg-[#173b69] text-white text-xs font-semibold px-4 py-1.5 rounded-full transition"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Guest banner */}
      {!user && (
        <div className="bg-sky-50 border-b border-sky-200 px-6 py-2.5 text-center text-xs text-[#0F294A] print:hidden">
          You are viewing the graph in preview mode.{" "}
          <button
            type="button"
            onClick={() => {
              setAuthMode("register");
              setAuthError(null);
              setShowPassword(false);
              setShowAuthModal(true);
            }}
            className="font-semibold underline hover:text-[#173b69]"
          >
            Create a free account
          </button>{" "}
          to save your own progress, XP, and LinkLab bridges.
        </div>
      )}

      {/* Shared Graph Clone Banner */}
      {shareCloneId && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 flex flex-wrap items-center justify-center gap-3 text-xs text-emerald-900 print:hidden">
          <span>Someone shared a BlankCanvas study graph with you.</span>
          <button
            type="button"
            disabled={cloning}
            onClick={handleCloneSharedGraph}
            className="bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-semibold px-3 py-1 rounded-full transition"
          >
            {cloning
              ? "Cloning..."
              : user
              ? "Clone to My Account"
              : "Sign In to Clone"}
          </button>
          <button
            type="button"
            onClick={() => {
              setShareCloneId(null);
              window.history.replaceState({}, "", "/");
            }}
            className="text-slate-500 hover:text-slate-700 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 print:hidden">
        {/* Overall Mastery Dashboard Strip + Needs Work Filter */}
        {subjects.length > 0 && (
          <section className="lg:col-span-12 bg-gradient-to-r from-[#123B6D] via-[#1B4E8A] to-[#0F294A] text-white rounded-2xl border border-[#2A5E9E] shadow-lg px-6 py-5 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-sky-200">
                  Overall Progress
                </span>
                <span className="text-xs font-bold text-white">
                  {overallMastered}/{overallTotalNodes} mastered (
                  {overallPercent}%)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {user && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowNeedsWork((prev) => !prev)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold border transition ${
                        showNeedsWork
                          ? "bg-amber-400 text-slate-900 border-amber-300"
                          : "bg-amber-400/15 text-amber-200 border-amber-300/35 hover:bg-amber-400/25"
                      }`}
                    >
                      <Target className="w-3.5 h-3.5" />
                      Needs Work ({needsWorkNodes.length})
                    </button>
                    <span className="inline-flex items-center gap-1 bg-white/10 border border-white/20 rounded-full px-3 py-1 text-xs font-semibold text-amber-200">
                      <Flame className="w-3.5 h-3.5 text-amber-300" />
                      {studyStreak}-day streak
                    </span>
                    <span className="bg-sky-400/15 border border-sky-300/30 rounded-full px-3 py-1 text-xs font-semibold text-sky-100">
                      Today: {dailyXP}/{dailyGoal} XP
                    </span>
                  </>
                )}
                <span className="bg-emerald-400/20 border border-emerald-300/35 rounded-full px-3 py-1 text-xs font-semibold text-emerald-200">
                  {overallXP} XP
                </span>
              </div>
            </div>

            <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-500 rounded-full"
                style={{ width: `${overallPercent}%` }}
              />
            </div>

            {/* Subject Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {subjects.map((subject) => {
                const subMastered = subject.nodes.filter(
                  (n) => n.status === "MASTERED"
                ).length;
                const subTotal = subject.nodes.length;
                const isActive = subject.id === selectedSubjectId;

                return (
                  <button
                    key={subject.id}
                    type="button"
                    onClick={() => {
                      if (isListening) {
                        recognitionRef.current?.stop();
                        setIsListening(false);
                      }
                      setSelectedSubjectId(subject.id);
                      if (subject.nodes?.length) {
                        setSelectedNodeId(subject.nodes[0].id);
                      }
                      setLatestFeedback(null);
                      setExplanation("");
                      setShowHint(false);
                      setError(null);
                      setIsRenamingSubject(false);
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                      isActive
                        ? "bg-white text-[#0F294A] border-white shadow-sm"
                        : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                    }`}
                  >
                    <span>{subject.title}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? "bg-[#0F294A]/10 text-[#0F294A]"
                          : "bg-white/15 text-sky-100"
                      }`}
                    >
                      {subMastered}/{subTotal}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Needs Work Expanded List */}
            {showNeedsWork && (
              <div className="pt-3 mt-1 border-t border-white/15 flex flex-wrap items-center gap-2">
                {needsWorkNodes.length === 0 ? (
                  <span className="text-xs text-emerald-200 font-medium">
                    Every unlocked concept is already at 90+! Great work.
                  </span>
                ) : (
                  needsWorkNodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => handleJumpToNode(n.subjectId, n.id)}
                      className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-full px-3 py-1 text-xs font-medium transition"
                    >
                      <span className="font-semibold">{n.title}</span>
                      <span className="text-[10px] text-sky-200">
                        {n.subjectTitle} ·{" "}
                        {n.status === "MASTERED"
                          ? `${n.bestScore}/100`
                          : "Not passed"}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {/* Left: Vertical Interactive Prerequisite Graph */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 border-t-2 border-t-[#0F294A]/70 shadow-sm overflow-hidden flex flex-col">
          {/* Clean, non-clipping toolbar with inline rename */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#0F294A]/10 text-[#0F294A] flex items-center justify-center shrink-0">
                <BookOpen className="w-3.5 h-3.5" />
              </div>

              {isRenamingSubject && currentSubject ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveRename();
                      if (e.key === "Escape") setIsRenamingSubject(false);
                    }}
                    autoFocus
                    disabled={savingRename}
                    className="w-40 text-sm font-semibold text-[#0F294A] bg-white border border-[#0F294A]/40 rounded-md px-2 py-0.5 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                  <button
                    type="button"
                    disabled={savingRename}
                    onClick={handleSaveRename}
                    title="Save name"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={savingRename}
                    onClick={() => setIsRenamingSubject(false)}
                    title="Cancel"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-sm font-semibold text-[#0F294A] truncate max-w-[180px]">
                    {currentSubject?.title ?? "Subject Graph"}
                  </span>
                  {isOwnerOfCurrent && currentSubject && (
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDraft(currentSubject.title);
                        setIsRenamingSubject(true);
                      }}
                      title="Rename subject"
                      className="inline-flex items-center justify-center w-6 h-6 rounded-md text-slate-400 hover:text-[#0F294A] hover:bg-slate-200/70 transition shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Primary study tools (labeled) */}
              {currentSubject && clozeEligibleNodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => openClozeQuiz(selectedNodeId)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] bg-white hover:bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs transition"
                >
                  <Puzzle className="w-3.5 h-3.5 text-sky-600" />
                  Cloze
                </button>
              )}
              {currentSubject && currentSubject.nodes.length > 0 && (
                <button
                  type="button"
                  onClick={openFlashcards}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] bg-white hover:bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs transition"
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  Flashcards
                </button>
              )}
              {currentSubject && (
                <button
                  type="button"
                  onClick={() => setShowCheatSheetModal(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] bg-white hover:bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs transition"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  Sheet
                </button>
              )}

              {/* Divider before utility icon buttons */}
              <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

              {/* Compact utility icons (zero clipping / zero scrollbar) */}
              {currentSubject && currentSubject.nodes.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportGraphSvg}
                  title="Download graph as SVG"
                  className="inline-flex items-center justify-center w-8 h-8 text-[#0F294A] bg-white hover:bg-slate-100 rounded-lg border border-slate-200 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              )}
              {isOwnerOfCurrent && (
                <button
                  type="button"
                  onClick={() => {
                    setAddNodeError(null);
                    setShowAddNodeModal(true);
                  }}
                  title="Add a new node"
                  className="inline-flex items-center justify-center w-8 h-8 text-[#0F294A] bg-sky-50 hover:bg-sky-100 rounded-lg border border-sky-200 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
              {isOwnerOfCurrent && (
                <button
                  type="button"
                  disabled={sharingSubject}
                  onClick={handleToggleShareAndCopy}
                  title={copiedShareLink ? "Share link copied!" : "Copy share link"}
                  className="inline-flex items-center justify-center w-8 h-8 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition"
                >
                  {copiedShareLink ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              {user && currentSubject && (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleResetProgress}
                  title="Reset progress"
                  className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-rose-600 bg-white hover:bg-rose-50 rounded-lg border border-slate-200 hover:border-rose-200 transition"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${resetting ? "animate-spin" : ""}`} />
                </button>
              )}
              {isOwnerOfCurrent && currentSubject && (
                <button
                  type="button"
                  disabled={deletingSubject}
                  onClick={handleDeleteSubject}
                  title="Delete graph"
                  className="inline-flex items-center justify-center w-8 h-8 text-rose-600 hover:text-rose-700 bg-rose-50/70 hover:bg-rose-100 rounded-lg border border-rose-200 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Interactive SVG Canvas */}
          <div className="relative p-5 flex-1 min-h-[540px] flex items-center justify-center overflow-x-auto bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px]">
            {currentSubject ? (() => {
              const count = currentSubject.nodes.length;
              const vW = 232;
              const vH = 82;

              const coords: Record<string, { x: number; y: number }> = {};
              const viewW = 640;
              let viewH = 560;

              if (count === 4) {
                const preset = [
                  { x: 320, y: 80 },
                  { x: 170, y: 260 },
                  { x: 470, y: 260 },
                  { x: 320, y: 440 },
                ];
                currentSubject.nodes.forEach((n, i) => {
                  coords[n.id] = preset[i];
                });
                viewH = 540;
              } else if (count === 6) {
                const preset = [
                  { x: 320, y: 75 },
                  { x: 170, y: 225 },
                  { x: 470, y: 225 },
                  { x: 170, y: 385 },
                  { x: 470, y: 385 },
                  { x: 320, y: 535 },
                ];
                currentSubject.nodes.forEach((n, i) => {
                  coords[n.id] = preset[i];
                });
                viewH = 620;
              } else if (count === 8) {
                const preset = [
                  { x: 320, y: 70 },
                  { x: 170, y: 205 },
                  { x: 470, y: 205 },
                  { x: 120, y: 350 },
                  { x: 320, y: 350 },
                  { x: 520, y: 350 },
                  { x: 200, y: 495 },
                  { x: 440, y: 495 },
                ];
                currentSubject.nodes.forEach((n, i) => {
                  coords[n.id] = preset[i];
                });
                viewH = 580;
              } else {
                currentSubject.nodes.forEach((n, i) => {
                  const row = Math.floor(i / 2);
                  const isSingleLast = i === count - 1 && count % 2 === 1;
                  coords[n.id] = {
                    x: isSingleLast ? 320 : i % 2 === 0 ? 170 : 470,
                    y: 80 + row * 150,
                  };
                });
                viewH = Math.max(520, Math.ceil(count / 2) * 150 + 80);
              }

              return (
                <svg
                  ref={graphSvgRef}
                  viewBox={`0 0 ${viewW} ${viewH}`}
                  className="w-full max-w-[640px] h-full mx-auto"
                >
                  <defs>
                    <filter id="node-shadow" x="-10%" y="-10%" width="120%" height="130%">
                      <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0F294A" floodOpacity="0.08" />
                    </filter>
                    <filter id="node-shadow-selected" x="-12%" y="-12%" width="124%" height="135%">
                      <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#0F294A" floodOpacity="0.16" />
                    </filter>
                    <marker
                      id="arrow-active"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,0 L8,4 L0,8 Z" fill="#10b981" />
                    </marker>
                    <marker
                      id="arrow-locked"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0,0 L8,4 L0,8 Z" fill="#cbd5e1" />
                    </marker>
                  </defs>

                  {/* Vertical Directional Edges */}
                  {currentSubject.edges.map((edge) => {
                    const from = coords[edge.fromNodeId];
                    const to = coords[edge.toNodeId];
                    const fromNode = currentSubject.nodes.find(
                      (n) => n.id === edge.fromNodeId
                    );
                    if (!from || !to || !fromNode) return null;

                    const isActive = fromNode.status === "MASTERED";
                    return (
                      <line
                        key={edge.id}
                        x1={from.x}
                        y1={from.y + vH / 2}
                        x2={to.x}
                        y2={to.y - vH / 2 - 4}
                        stroke={isActive ? "#10b981" : "#cbd5e1"}
                        strokeWidth={isActive ? 2.5 : 2}
                        strokeDasharray={isActive ? "none" : "6 4"}
                        markerEnd={
                          isActive
                            ? "url(#arrow-active)"
                            : "url(#arrow-locked)"
                        }
                      />
                    );
                  })}

                  {/* Elevated Nodes */}
                  {currentSubject.nodes.map((node) => {
                    const pos = coords[node.id] || { x: node.x, y: node.y };
                    const isSelected = node.id === selectedNodeId;
                    const fill =
                      node.status === "MASTERED"
                        ? "#f0fdf4"
                        : node.status === "UNLOCKED"
                        ? "#ffffff"
                        : "#f1f5f9";
                    const stroke = isSelected
                      ? "#0F294A"
                      : node.status === "MASTERED"
                      ? "#10b981"
                      : node.status === "UNLOCKED"
                      ? "#94a3b8"
                      : "#cbd5e1";
                    const pillBg =
                      node.status === "MASTERED"
                        ? "#d1fae5"
                        : node.status === "UNLOCKED"
                        ? "#e0f2fe"
                        : "#e2e8f0";
                    const pillText =
                      node.status === "MASTERED"
                        ? "#047857"
                        : node.status === "UNLOCKED"
                        ? "#0F294A"
                        : "#64748b";
                    const dotColor =
                      node.status === "MASTERED"
                        ? "#10b981"
                        : node.status === "UNLOCKED"
                        ? "#0284c7"
                        : "#94a3b8";

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${pos.x - vW / 2}, ${pos.y - vH / 2})`}
                        onClick={() => handleJumpToNode(currentSubject.id, node.id)}
                        filter={
                          isSelected
                            ? "url(#node-shadow-selected)"
                            : node.status !== "LOCKED"
                            ? "url(#node-shadow)"
                            : undefined
                        }
                        className="cursor-pointer transition-opacity hover:opacity-95"
                      >
                        {isSelected && (
                          <rect
                            x="-4"
                            y="-4"
                            width={vW + 8}
                            height={vH + 8}
                            rx="16"
                            fill="none"
                            stroke="#38bdf8"
                            strokeOpacity="0.45"
                            strokeWidth="2.5"
                          />
                        )}
                        <rect
                          width={vW}
                          height={vH}
                          rx="13"
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={isSelected ? 2.5 : 1.75}
                        />
                        {/* Status Pill */}
                        <rect x="12" y="12" width="76" height="18" rx="9" fill={pillBg} />
                        <circle cx="21" cy="21" r="3.2" fill={dotColor} />
                        <text
                          x="29"
                          y="24.5"
                          className="text-[8.5px] font-bold uppercase tracking-wide"
                          fill={pillText}
                        >
                          {node.status}
                        </text>
                        {/* Title */}
                        <text
                          x="13"
                          y="49"
                          className="text-[12.5px] font-semibold"
                          fill="#0F172A"
                        >
                          {node.title.length > 26
                            ? node.title.slice(0, 26) + "…"
                            : node.title}
                        </text>
                        {/* XP footer */}
                        <text
                          x="13"
                          y="67"
                          className="text-[10px] font-medium"
                          fill="#64748b"
                        >
                          +{node.xpReward} XP
                        </text>
                      </g>
                    );
                  })}
                </svg>
              );
            })() : deletingSubject ? (
              <div className="h-full flex items-center gap-2 text-sm text-slate-500">
                <RotateCcw className="w-4 h-4 animate-spin" />
                Updating graphs...
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center gap-3 text-center px-6">
                <p className="text-sm font-medium text-slate-600">
                  No study graphs yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      setAuthMode("login");
                      setAuthError(null);
                      setShowPassword(false);
                      setShowAuthModal(true);
                      return;
                    }
                    setGenError(null);
                    setGenFiles([]);
                    setShowGenerateModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#0F294A] hover:bg-[#173b69] text-white text-xs font-semibold px-4 py-2 rounded-full transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Your First Graph
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right: Explain-It-Back & LinkLab Drawer */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 border-t-2 border-t-[#0F294A]/70 shadow-sm p-6 flex flex-col gap-5">
          {/* Tab Switcher */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab("explain")}
              className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold py-2 rounded-lg transition ${
                activeTab === "explain"
                  ? "bg-white text-[#0F294A] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Explain Node
            </button>
            <button
              type="button"
              onClick={() => {
                if (isListening) {
                  recognitionRef.current?.stop();
                  setIsListening(false);
                }
                setActiveTab("linklab");
              }}
              className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold py-2 rounded-lg transition ${
                activeTab === "linklab"
                  ? "bg-white text-[#0F294A] shadow-sm"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              LinkLab
            </button>
          </div>

          {activeTab === "explain" ? (
            currentNode ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full mb-2 ${
                        currentNode.status === "MASTERED"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : currentNode.status === "UNLOCKED"
                          ? "bg-sky-50 text-sky-700 border border-sky-200"
                          : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}
                    >
                      {currentNode.status === "MASTERED" ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : currentNode.status === "LOCKED" ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {currentNode.status}
                    </span>
                    <h2 className="text-xl font-semibold text-[#0F294A]">
                      {currentNode.title}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      {currentNode.shortPrompt}
                    </p>
                  </div>
                </div>

                {/* Status-aware mastery banner */}
                {currentNode.status === "MASTERED" && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-800">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <TrendingUp className="w-3.5 h-3.5" />
                      {currentNode.bestScore >= 100
                        ? "Perfect Score (100/100)"
                        : currentNode.bestScore >= 90
                        ? `High Mastery (${currentNode.bestScore}/100)`
                        : `Mastered (${currentNode.bestScore}/100)`}
                    </span>
                    <span className="text-[11px]">
                      {currentNode.bestScore >= 90
                        ? "Practice again anytime for revision"
                        : "Submit again to improve your best score"}
                    </span>
                  </div>
                )}

                {currentNode.status === "LOCKED" ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-sm text-slate-600 flex items-start gap-3">
                    <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-800 mb-1">
                        This concept is locked
                      </p>
                      <p>
                        Master the previous connected node(s) on the graph to
                        unlock this topic.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Hint toggle */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowHint((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F294A] hover:underline"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        {showHint ? "Hide hint" : "Need a quick hint?"}
                      </button>
                      {showHint && (
                        <div className="mt-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                          {currentNode.hint}
                        </div>
                      )}
                    </div>

                    {/* Explanation textarea */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Your plain-English explanation
                        </label>
                        <button
                          type="button"
                          onClick={toggleListening}
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border transition ${
                            isListening
                              ? "bg-rose-50 text-rose-700 border-rose-200 animate-pulse"
                              : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {isListening ? (
                            <>
                              <MicOff className="w-3.5 h-3.5" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5" />
                              Speak
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        value={explanation}
                        onChange={(e) => setExplanation(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                            e.preventDefault();
                            handleGrade();
                          }
                        }}
                        rows={5}
                        placeholder="Explain it like you're teaching a friend before an exam... (Ctrl+Enter to submit)"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                      />
                    </div>

                    {error && (
                      <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        {error}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={grading}
                      onClick={handleGrade}
                      className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition"
                    >
                      {grading ? (
                        <>
                          <RotateCcw className="w-4 h-4 animate-spin" />
                          {GRADE_STEPS[gradeStepIndex]}
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          {user
                            ? currentNode.status === "MASTERED"
                              ? currentNode.bestScore >= 90
                                ? "Practice Again"
                                : "Retry & Improve Score"
                              : "Grade My Explanation"
                            : "Sign In to Grade Explanation"}
                        </>
                      )}
                    </button>

                    {/* Next Unmastered Node Shortcut */}
                    {currentSubject && nextUnmasteredNode && (
                      <button
                        type="button"
                        onClick={() =>
                          handleJumpToNode(
                            currentSubject.id,
                            nextUnmasteredNode.id
                          )
                        }
                        className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#0F294A] bg-sky-50 hover:bg-sky-100 border border-sky-200 py-2.5 rounded-xl transition"
                      >
                        Next Unmastered: {nextUnmasteredNode.title}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Grading Feedback Card with Matched & Missing Term Pills */}
                    {latestFeedback && (
                      <div
                        className={`rounded-xl border p-4 space-y-3 ${
                          latestFeedback.passed
                            ? "bg-emerald-50 border-emerald-200"
                            : "bg-amber-50 border-amber-200"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-slate-900">
                            {latestFeedback.passed
                              ? "Passed! Node Mastered"
                              : "Almost there — try again"}
                          </span>
                          <span className="text-sm font-bold text-[#0F294A]">
                            {latestFeedback.score}/100
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {latestFeedback.feedback}
                        </p>

                        {latestFeedback.unlockedCount > 0 && (
                          <p className="text-xs font-semibold text-emerald-700">
                            Unlocked {latestFeedback.unlockedCount} new node(s) on
                            the graph!
                          </p>
                        )}

                        {latestFeedback.matchedTerms?.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-emerald-800 mb-1">
                              Matched terms:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {latestFeedback.matchedTerms.map((term) => (
                                <span
                                  key={term}
                                  className="text-[11px] bg-white border border-emerald-200 px-2 py-0.5 rounded-full text-emerald-700 font-medium"
                                >
                                  {term}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {latestFeedback.missingTerms?.length > 0 && (
                          <div>
                            <p className="text-[11px] font-semibold text-amber-800 mb-1">
                              Try mentioning:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {latestFeedback.missingTerms.map((term) => (
                                <span
                                  key={term}
                                  className="text-[11px] bg-white border border-amber-200 px-2 py-0.5 rounded-full text-amber-800"
                                >
                                  {term}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Attempt History */}
                    {user && currentNode.attempts?.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5" />
                            Your Attempts ({currentNode.attempts.length})
                          </h3>
                          <span className="text-[11px] font-semibold text-[#0F294A]">
                            Best: {currentNode.bestScore}/100
                          </span>
                        </div>
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {currentNode.attempts.map((attempt) => (
                            <div
                              key={attempt.id}
                              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span
                                  className={`font-semibold ${
                                    attempt.passed
                                      ? "text-emerald-700"
                                      : "text-amber-700"
                                  }`}
                                >
                                  {attempt.score}/100 ·{" "}
                                  {attempt.passed ? "Passed" : "Needs work"}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {new Date(
                                    attempt.createdAt
                                  ).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                {attempt.explanation}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500">
                Select a node on the left to start practicing.
              </p>
            )
          ) : (
            /* LinkLab Cross-Subject Bridge Challenge Panel */
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold text-[#0F294A]">
                  LinkLab Bridge Challenge
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Pick any two concepts—even across different subjects—and
                  connect them in one crisp sentence.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Concept A
                  </label>
                  <select
                    value={fromNodeId}
                    onChange={(e) => setFromNodeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  >
                    {subjects.map((subject) => (
                      <optgroup key={subject.id} label={subject.title}>
                        {subject.nodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Concept B
                  </label>
                  <select
                    value={toNodeId}
                    onChange={(e) => setToNodeId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  >
                    {subjects.map((subject) => (
                      <optgroup key={subject.id} label={subject.title}>
                        {subject.nodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  How do they connect?
                </label>
                <textarea
                  value={userBridge}
                  onChange={(e) => setUserBridge(e.target.value)}
                  rows={4}
                  placeholder="Write one sentence explaining how Concept A supports or relates to Concept B..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {bridgeError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {bridgeError}
                </div>
              )}

              <button
                type="button"
                disabled={bridging}
                onClick={handleBridgeSubmit}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {bridging ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    Evaluating Bridge...
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    {user
                      ? "Evaluate Connection"
                      : "Sign In to Evaluate Bridge"}
                  </>
                )}
              </button>

              {bridgeFeedback && (
                <div
                  className={`rounded-xl border p-4 space-y-2 ${
                    bridgeFeedback.score >= 70
                      ? "bg-emerald-50 border-emerald-200"
                      : "bg-amber-50 border-amber-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {bridgeFeedback.fromTitle} → {bridgeFeedback.toTitle}
                    </span>
                    <span className="text-sm font-bold text-[#0F294A]">
                      {bridgeFeedback.score}/100
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {bridgeFeedback.feedback}
                  </p>
                </div>
              )}

              {/* Saved LinkLab Bridge History */}
              {user && savedBridges.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    Your Saved Bridges ({savedBridges.length})
                  </h3>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {savedBridges.map((bridge) => (
                      <div
                        key={bridge.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#0F294A] truncate">
                            {bridge.fromTitle} → {bridge.toTitle}
                          </span>
                          <span
                            className={`font-bold shrink-0 ${
                              bridge.score >= 70
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            {bridge.score}/100
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 line-clamp-2">
                          {bridge.userBridge}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {bridge.fromSubject} · {bridge.toSubject}
                          </span>
                          <span>
                            {new Date(bridge.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Fill-in-the-Blank Cloze Quiz Modal */}
      {showClozeModal && currentSubject && activeClozeNode && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl p-6 relative space-y-4">
            <button
              type="button"
              onClick={() => setShowClozeModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 pr-8">
              <div className="w-9 h-9 rounded-lg bg-sky-50 text-[#0F294A] border border-sky-200 flex items-center justify-center">
                <Puzzle className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-[#0F294A] leading-tight">
                  Cloze Quiz
                </h2>
                <p className="text-xs text-slate-500">
                  Fill in the missing key terms for {currentSubject.title}
                </p>
              </div>
            </div>

            <select
              value={clozeNodeId}
              onChange={(e) => {
                setClozeNodeId(e.target.value);
                setClozeInputs({});
                setClozeChecked(false);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
            >
              {clozeEligibleNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
            </select>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-800 leading-8">
              {activeClozeData.parts.map((part, i) => {
                if (part.type === "text") {
                  return <span key={i}>{part.value}</span>;
                }
                const idx = part.index ?? 0;
                const val = clozeInputs[idx] || "";
                const isCorrect =
                  clozeChecked &&
                  val.trim().toLowerCase() === part.value.trim().toLowerCase();
                return (
                  <input
                    key={i}
                    type="text"
                    value={val}
                    onChange={(e) =>
                      setClozeInputs((prev) => ({
                        ...prev,
                        [idx]: e.target.value,
                      }))
                    }
                    placeholder="____"
                    className={`inline-block mx-1 w-28 px-2 py-0.5 rounded-lg border text-xs font-semibold focus:outline-none ${
                      clozeChecked
                        ? isCorrect
                          ? "bg-emerald-50 border-emerald-400 text-emerald-800"
                          : "bg-rose-50 border-rose-400 text-rose-800"
                        : "bg-white border-slate-300 text-[#0F294A] focus:border-[#0F294A]"
                    }`}
                  />
                );
              })}
            </div>

            {clozeChecked && (
              <div
                className={`rounded-xl border p-3 text-xs space-y-1 ${
                  clozeCorrectCount === activeClozeData.answers.length
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-amber-50 border-amber-200 text-amber-900"
                }`}
              >
                <p className="font-semibold">
                  Score: {clozeCorrectCount}/{activeClozeData.answers.length}{" "}
                  correct
                </p>
                {clozeCorrectCount < activeClozeData.answers.length && (
                  <p>
                    Answers:{" "}
                    {activeClozeData.answers.map((a, idx) => (
                      <span
                        key={idx}
                        className="inline-block bg-white border border-amber-200 rounded-full px-2 py-0.5 mr-1 mt-1 font-medium"
                      >
                        {a}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setClozeChecked(true)}
                className="flex-1 bg-[#0F294A] hover:bg-[#173b69] text-white font-medium text-sm py-2.5 rounded-xl transition"
              >
                Check Blanks
              </button>
              <button
                type="button"
                onClick={() => {
                  setClozeInputs({});
                  setClozeChecked(false);
                }}
                className="border border-slate-300 bg-white hover:bg-slate-50 text-[#0F294A] font-semibold text-sm px-4 py-2.5 rounded-xl transition"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgraded Interactive 3D Flip Flashcards Modal */}
      {showFlashcardsModal && currentSubject && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl p-6 relative space-y-4">
            <button
              type="button"
              onClick={() => setShowFlashcardsModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-sky-50 text-[#0F294A] border border-sky-200 flex items-center justify-center">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[#0F294A] leading-tight">
                    {currentSubject.title} Flashcards
                  </h2>
                  <p className="text-xs text-slate-500">
                    {filteredFlashcardIds.length > 0
                      ? `Card ${safeFlashcardIndex + 1} of ${filteredFlashcardIds.length} · Space to flip`
                      : "No cards match this filter"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={shuffleFlashcards}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] bg-slate-50 hover:bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-full transition"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Shuffle
              </button>
            </div>

            {/* Session Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="text-[#0F294A]">
                  Session progress: {flashcardMarkedCount}/{flashcardTotalCount}{" "}
                  ({flashcardProgressPct}%)
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-emerald-700">
                    Got it: {flashcardGotItCount}
                  </span>
                  <span className="text-amber-700">
                    Review: {flashcardReviewCount}
                  </span>
                </div>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0F294A] transition-all duration-300"
                  style={{ width: `${flashcardProgressPct}%` }}
                />
              </div>
            </div>

            {/* Deck Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all", label: `All (${flashcardTotalCount})` },
                  {
                    id: "review",
                    label: `Review again (${flashcardReviewCount})`,
                  },
                  {
                    id: "mastered",
                    label: `Mastered (${masteredCount})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFlashcardFilter(tab.id);
                    setFlashcardIndex(0);
                    setFlashcardFlipped(false);
                    setFlashcardRevealTerms(false);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition ${
                    flashcardFilter === tab.id
                      ? "bg-[#0F294A] text-white border-[#0F294A]"
                      : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              {flashcardReviewCount > 0 && flashcardFilter !== "review" && (
                <button
                  type="button"
                  onClick={() => {
                    setFlashcardFilter("review");
                    setFlashcardIndex(0);
                    setFlashcardFlipped(false);
                    setFlashcardRevealTerms(false);
                  }}
                  className="ml-auto text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1 rounded-full transition"
                >
                  Retry {flashcardReviewCount} missed
                </button>
              )}
            </div>

            {/* 3D Flippable Card */}
            {currentFlashcard ? (
              <>
                <div
                  className="w-full h-[260px]"
                  style={{ perspective: "1000px" }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setFlashcardFlipped((prev) => !prev)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setFlashcardFlipped((prev) => !prev);
                      }
                    }}
                    className="relative w-full h-full cursor-pointer transition-transform duration-500"
                    style={{
                      transformStyle: "preserve-3d",
                      transform: flashcardFlipped
                        ? "rotateY(180deg)"
                        : "rotateY(0deg)",
                    }}
                  >
                    {/* Front Face */}
                    <div
                      className="absolute inset-0 rounded-2xl border-2 border-slate-200 hover:border-[#0F294A]/40 bg-slate-50/90 p-6 flex flex-col justify-between"
                      style={{ backfaceVisibility: "hidden" }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Question Prompt
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                            currentFlashcard.status === "MASTERED"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-sky-50 text-[#0F294A] border-sky-200"
                          }`}
                        >
                          {currentFlashcard.status === "MASTERED"
                            ? "Mastered"
                            : "Study Card"}
                        </span>
                      </div>

                      <div className="my-auto py-2 space-y-2">
                        <h3 className="text-xl font-semibold text-[#0F294A]">
                          {currentFlashcard.title}
                        </h3>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {currentFlashcard.shortPrompt}
                        </p>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Click or press Space to flip</span>
                        <span>+{currentFlashcard.xpReward} XP</span>
                      </div>
                    </div>

                    {/* Back Face */}
                    <div
                      className="absolute inset-0 rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-6 flex flex-col justify-between overflow-y-auto"
                      style={{
                        backfaceVisibility: "hidden",
                        transform: "rotateY(180deg)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                          {currentFlashcardBestAttempt
                            ? "Your Best Explanation"
                            : "Hint / Summary"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowFlashcardsModal(false);
                            handleJumpToNode(
                              currentSubject.id,
                              currentFlashcard.id
                            );
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F294A] bg-white hover:bg-sky-50 border border-slate-200 px-2.5 py-0.5 rounded-full transition"
                        >
                          Practice node
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="my-auto py-2 space-y-3">
                        <h3 className="text-base font-semibold text-[#0F294A]">
                          {currentFlashcard.title}
                        </h3>
                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                          {currentFlashcardBestAttempt?.explanation ||
                            currentFlashcard.hint}
                        </p>
                        {currentFlashcard.keyTerms?.length > 0 && (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFlashcardRevealTerms((prev) => !prev);
                              }}
                              className="text-[11px] font-semibold text-[#0F294A] hover:underline"
                            >
                              {flashcardRevealTerms
                                ? "Hide key terms"
                                : `Reveal ${currentFlashcard.keyTerms.length} key terms`}
                            </button>
                            <div className="flex flex-wrap gap-1.5">
                              {currentFlashcard.keyTerms.map((term) => (
                                <span
                                  key={term}
                                  className={`text-[11px] bg-white border border-slate-200 px-2 py-0.5 rounded-full text-[#0F294A] font-medium transition ${
                                    flashcardRevealTerms
                                      ? ""
                                      : "blur-[4px] select-none"
                                  }`}
                                >
                                  {term}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Click to flip back</span>
                        <span>1: Review · 2: Got it</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Self-Assessment Buttons */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => markCurrentFlashcard("review")}
                    className={`py-2.5 rounded-xl text-xs font-semibold border transition ${
                      flashcardMarks[currentFlashcard.id] === "review"
                        ? "bg-amber-100 border-amber-400 text-amber-900"
                        : "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                    }`}
                  >
                    1 · Review again
                  </button>
                  <button
                    type="button"
                    onClick={() => markCurrentFlashcard("got-it")}
                    className={`py-2.5 rounded-xl text-xs font-semibold border transition ${
                      flashcardMarks[currentFlashcard.id] === "got-it"
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                    }`}
                  >
                    2 · Got it
                  </button>
                </div>

                {/* Prev / Next Navigation */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setFlashcardFlipped(false);
                      setFlashcardRevealTerms(false);
                      setFlashcardIndex((prev) =>
                        filteredFlashcardIds.length > 0
                          ? (prev - 1 + filteredFlashcardIds.length) %
                            filteredFlashcardIds.length
                          : 0
                      );
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] hover:bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 transition"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Prev
                  </button>
                  <span className="text-[11px] text-slate-400">
                    ← → arrows · Space · 1 / 2
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFlashcardFlipped(false);
                      setFlashcardRevealTerms(false);
                      setFlashcardIndex((prev) =>
                        filteredFlashcardIds.length > 0
                          ? (prev + 1) % filteredFlashcardIds.length
                          : 0
                      );
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] hover:bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 transition"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">
                No cards in this filter yet. Switch back to <strong>All</strong>{" "}
                to keep studying.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Viva Modal */}
      {showVivaModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg p-6 relative space-y-4">
            <button
              type="button"
              onClick={() => setShowVivaModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[#0F294A] leading-tight">
                    Quick Viva
                  </h2>
                  <p className="text-xs text-slate-500">
                    Rapid-fire explain-it-back practice
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold bg-slate-100 border border-slate-200 px-3 py-1 rounded-full text-[#0F294A]">
                Session: {vivaStats.passed}/{vivaStats.total} passed
              </span>
            </div>

            {/* Scope Dropdown (All Subjects + every individual subject) */}
            <select
              value={vivaScope}
              onChange={(e) => {
                const nextScope = e.target.value;
                setVivaScope(nextScope);
                handleNextVivaQuestion(nextScope);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
            >
              <option value="all">All Subjects</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.title}
                </option>
              ))}
            </select>

            {currentVivaNode ? (
              <>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {currentVivaNode.subjectTitle}
                    </span>
                    <span className="text-[11px] font-medium text-[#0F294A]">
                      +{currentVivaNode.xpReward} XP
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[#0F294A]">
                    {currentVivaNode.title}
                  </h3>
                  <p className="text-sm text-slate-700">
                    {currentVivaNode.shortPrompt}
                  </p>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setVivaShowHint((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F294A] hover:underline"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    {vivaShowHint ? "Hide hint" : "Show hint"}
                  </button>
                  {vivaShowHint && (
                    <div className="mt-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                      {currentVivaNode.hint}
                    </div>
                  )}
                </div>

                <textarea
                  value={vivaAnswer}
                  onChange={(e) => setVivaAnswer(e.target.value)}
                  rows={4}
                  placeholder="Answer in plain English, like you're explaining it in a viva..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />

                {vivaError && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {vivaError}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={vivaGrading}
                    onClick={handleVivaGrade}
                    className="flex-1 bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
                  >
                    {vivaGrading ? (
                      <>
                        <RotateCcw className="w-4 h-4 animate-spin" />
                        Grading...
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        {user ? "Check Answer" : "Sign In to Grade"}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNextVivaQuestion()}
                    className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-[#0F294A] font-semibold text-sm px-4 py-2.5 rounded-xl transition"
                  >
                    <Shuffle className="w-4 h-4" />
                    Next Question
                  </button>
                </div>

                {vivaFeedback && (
                  <div
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      vivaFeedback.passed
                        ? "bg-emerald-50 border-emerald-200"
                        : "bg-amber-50 border-amber-200"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">
                        {vivaFeedback.passed
                          ? "Passed!"
                          : "Almost there — keep practicing"}
                      </span>
                      <span className="text-sm font-bold text-[#0F294A]">
                        {vivaFeedback.score}/100
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {vivaFeedback.feedback}
                    </p>
                    {vivaFeedback.matchedTerms.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {vivaFeedback.matchedTerms.map((term) => (
                          <span
                            key={term}
                            className="text-[11px] bg-white border border-emerald-200 px-2 py-0.5 rounded-full text-emerald-700 font-medium"
                          >
                            {term}
                          </span>
                        ))}
                      </div>
                    )}
                    {vivaFeedback.missingTerms.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {vivaFeedback.missingTerms.map((term) => (
                          <span
                            key={term}
                            className="text-[11px] bg-white border border-amber-200 px-2 py-0.5 rounded-full text-amber-800"
                          >
                            {term}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500 py-6 text-center">
                No concepts available in this scope yet.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Printable Revision Cheat Sheet Modal */}
      {showCheatSheetModal && currentSubject && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:static print:bg-white print:p-0">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 relative print:shadow-none print:border-0 print:max-h-none">
            <button
              type="button"
              onClick={() => setShowCheatSheetModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg print:hidden"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pr-8">
              <div>
                <h2 className="text-xl font-semibold text-[#0F294A]">
                  {currentSubject.title} — Revision Cheat Sheet
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Compiled from your mastered plain-English explanations (
                  {masteredNodesForSheet.length}/{totalNodes} nodes)
                </p>
              </div>
              {masteredNodesForSheet.length > 0 && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 bg-[#0F294A] hover:bg-[#173b69] text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Save PDF
                </button>
              )}
            </div>

            {masteredNodesForSheet.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-600">
                Master at least one node in{" "}
                <strong>{currentSubject.title}</strong> to generate your
                personal revision sheet.
              </div>
            ) : (
              <div className="space-y-4">
                {masteredNodesForSheet.map((node) => {
                  const bestAttempt = [...(node.attempts || [])].sort(
                    (a, b) => b.score - a.score
                  )[0];

                  return (
                    <div
                      key={node.id}
                      className="rounded-xl border border-slate-200 p-4 space-y-1.5 bg-slate-50/50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#0F294A]">
                          {node.title}
                        </h3>
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          Best: {node.bestScore}/100
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {bestAttempt?.explanation || node.shortPrompt}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Node to Existing Custom Graph Modal */}
      {showAddNodeModal && currentSubject && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 relative">
            <button
              type="button"
              onClick={() => setShowAddNodeModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <div className="w-9 h-9 rounded-lg bg-[#0F294A] text-white flex items-center justify-center mb-3">
                <Plus className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-semibold text-[#0F294A]">
                Add Node to {currentSubject.title}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Append a missing concept without regenerating your whole graph.
              </p>
            </div>

            <form onSubmit={handleAddNode} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Concept Title
                </label>
                <input
                  type="text"
                  required
                  value={newNodeTitle}
                  onChange={(e) => setNewNodeTitle(e.target.value)}
                  placeholder="e.g. Congestion Control"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Prerequisite Node (optional)
                </label>
                <select
                  value={newNodePrereq}
                  onChange={(e) => setNewNodePrereq(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                >
                  <option value="">None (unlocked immediately)</option>
                  {currentSubject.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Question Prompt (optional)
                </label>
                <input
                  type="text"
                  value={newNodePrompt}
                  onChange={(e) => setNewNodePrompt(e.target.value)}
                  placeholder="Leave blank to auto-generate a plain-English prompt"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  XP Reward
                </label>
                <input
                  type="number"
                  min={25}
                  max={200}
                  step={25}
                  value={newNodeXp}
                  onChange={(e) => setNewNodeXp(Number(e.target.value) || 75)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {addNodeError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {addNodeError}
                </div>
              )}

              <button
                type="submit"
                disabled={addingNode}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {addingNode ? "Adding Node..." : "Add Node to Graph"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Custom Syllabus / Topic-to-Graph Generator Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 relative">
            <button
              type="button"
              onClick={() => {
                setShowGenerateModal(false);
                setGenFiles([]);
                setGenError(null);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <div className="w-9 h-9 rounded-lg bg-[#0F294A] text-white flex items-center justify-center mb-3">
                <Sparkles className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-semibold text-[#0F294A]">
                Generate a Custom Graph
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Enter any subject, paste notes, or upload up to 5 syllabus PDFs
                or images—images are compressed automatically.
              </p>
            </div>

            <form onSubmit={handleGenerateGraph} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Subject Title
                </label>
                <input
                  type="text"
                  required
                  value={genTitle}
                  onChange={(e) => setGenTitle(e.target.value)}
                  placeholder="e.g. Computer Networks"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Graph Size
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([4, 6, 8] as const).map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setGenNodeCount(count)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition ${
                        genNodeCount === count
                          ? "bg-[#0F294A] text-white border-[#0F294A]"
                          : "bg-slate-50 text-[#0F294A] border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {count} Nodes
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Syllabus / Topics (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F294A] bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2.5 py-1 rounded-full transition"
                  >
                    <Upload className="w-3 h-3" />
                    Upload PDF / Image / TXT
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,application/pdf,image/*,text/plain,text/markdown"
                    onChange={handleSyllabusFileChange}
                    className="hidden"
                  />
                </div>

                {genFiles.length > 0 && (
                  <div className="mb-2 space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {genFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 bg-sky-50 border border-sky-200 rounded-xl px-2.5 py-1.5 text-xs text-[#0F294A]"
                      >
                        <span className="inline-flex items-center gap-2 truncate font-medium">
                          {file.mimeType.startsWith("image/") ? (
                            <img
                              src={`data:${file.mimeType};base64,${file.data}`}
                              alt={file.name}
                              className="w-7 h-7 rounded-md object-cover border border-sky-200 shrink-0"
                            />
                          ) : (
                            <FileText className="w-4 h-4 shrink-0" />
                          )}
                          <span className="truncate">{file.name}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setGenFiles((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="text-slate-400 hover:text-rose-600 shrink-0"
                          aria-label={`Remove ${file.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <textarea
                  rows={4}
                  value={genSyllabus}
                  onChange={(e) => setGenSyllabus(e.target.value)}
                  placeholder="Paste bullet points, chapters, or upload syllabus PDFs/images above..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              {genError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {genError}
                </div>
              )}

              <button
                type="submit"
                disabled={generating}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {generating ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    {GENERATE_STEPS[genStepIndex]}
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Build {genNodeCount}-Node Graph
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Sign In / Register Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 relative">
            <button
              type="button"
              onClick={() => {
                setShowAuthModal(false);
                setShowPassword(false);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <div className="w-9 h-9 rounded-lg bg-[#0F294A] flex items-center justify-center shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" className="w-7 h-7">
                  <line x1="32" y1="20" x2="17" y2="44" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
                  <line x1="32" y1="20" x2="47" y2="44" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
                  <circle cx="32" cy="19" r="8" fill="#10b981" />
                  <circle cx="17" cy="45" r="7" fill="#ffffff" />
                  <circle cx="47" cy="45" r="7" fill="#ffffff" />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-[#0F294A]">
                {authMode === "login"
                  ? "Sign in to BlankCanvas"
                  : "Create your student account"}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {authMode === "login"
                  ? "Track your personal concept mastery, XP, and LinkLab history."
                  : "Your progress is kept private and isolated from other students."}
              </p>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === "register" && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Divya"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="student@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full rounded-xl border border-slate-300 pl-3.5 pr-10 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20 focus:border-[#0F294A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0F294A] transition"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {authError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-lg p-3 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full bg-[#0F294A] hover:bg-[#173b69] disabled:opacity-60 text-white font-medium text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
              >
                {authLoading ? (
                  <>
                    <RotateCcw className="w-4 h-4 animate-spin" />
                    Please wait...
                  </>
                ) : authMode === "login" ? (
                  "Sign In"
                ) : (
                  "Create Account"
                )}
              </button>
            </form>

            <div className="mt-4 pt-4 border-t border-slate-100 text-center text-xs text-slate-600">
              {authMode === "login" ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("register");
                      setAuthError(null);
                      setShowPassword(false);
                    }}
                    className="font-semibold text-[#0F294A] hover:underline"
                  >
                    Create one
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthError(null);
                      setShowPassword(false);
                    }}
                    className="font-semibold text-[#0F294A] hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}